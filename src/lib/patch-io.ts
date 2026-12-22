import type { KatanaModel } from './katana-model.ts'
import { familyProtocols } from './family-protocol.ts'
import {
  gen3ApplyImage,
  gen3ColorRange,
  gen3Colors,
  gen3Image,
  gen3ImageChanges,
  gen3PackPatch,
  gen3PatchAddress,
  gen3PatchImage,
  gen3PatchLength,
  gen3ReadRanges,
  gen3StoredRanges,
  gen3TemporaryOffset,
  gen3UnpackPatch,
  gen3Writes,
} from './gen3.ts'
import {
  mk1DeviceOffset,
  mk1DeviceValue,
  mk1Image,
  mk1ImageChanges,
  mk1PatchChunks,
  mk1PatchEnd,
  mk1Runs,
} from './mk1.ts'
import { gafcPatchLayout, patchImageLayout, patchImageLength, soloDelayLayout } from './patch-image.ts'
import type { PatchImage, PatchImageRegion } from './patch-image.ts'
import type { Address } from './sysex.ts'

const patchStatusStart = 848
const patchStatusEnd = 866
const patchWriteChunkSize = 128
// MkII recalculates these Patch_1 bytes from the chain order in Patch_2 after each stored write.
const chainDerivedStart = 768
const chainDerivedEnd = 788
export const patchReadRanges = [
  [0, 964],
  [1024, patchImageLength],
] as const
const patchLayoutWithGafc = [...patchImageLayout, ...gafcPatchLayout]
const artistPatchLayout = [...patchLayoutWithGafc, soloDelayLayout]

/** The value was refused before anything was sent, so the amp still matches the last readback. */
export class EditRejectedError extends Error {}

export type PatchReader = (offset: number, size: number) => Promise<Uint8Array>

export interface PatchBuffer {
  bytes: Uint8Array
  received: Uint8Array
}

export function emptyPatchBuffer(): PatchBuffer {
  const end = patchReadRanges.at(-1)![1]
  return { bytes: new Uint8Array(end), received: new Uint8Array(end) }
}

/** The session's MIDI exchanges a patch is moved with. */
export interface PatchPort {
  read(address: Address, size: number, timeoutMs?: number): Promise<Uint8Array>
  /** Reads into `bytes`, marking what arrived in `received`. */
  readRange(address: Address, bytes: Uint8Array, received: Uint8Array, timeoutMs?: number): Promise<void>
  /** `guard` is the channel that must stay selected. */
  send(address: Address, bytes: number[], guard?: number): Promise<void>
}

/** Moves patches between an amp family's own layout and the MkII layout. Without `slot`, the temporary patch is used. */
export interface PatchIO {
  readonly layout: readonly PatchImageRegion[]
  /** Reads the whole patch once and serves parts of it. */
  reader(slot?: number, timeoutMs?: number, buffer?: PatchBuffer): Promise<PatchReader>
  read(offset: number, size: number, slot?: number): Promise<Uint8Array>
  /** Writes MkII-layout bytes, skipping those the amp doesn't have. */
  write(offset: number, bytes: number[], slot?: number, guard?: number): Promise<void>
  readImage(slot?: number): Promise<PatchImage>
  /** Writes what differs from `current` and verifies it. `guard` runs around every write. */
  writeImage(image: PatchImage, current: PatchImage, slot?: number, guard?: () => Promise<void>): Promise<PatchImage>
  /** The amp's own patch offset for an address in the temporary patch, if it is one. */
  temporaryOffset(address: Address): number | undefined
  /** MkII bytes for data the amp reported at one of its own offsets. */
  reportedChanges(offset: number, data: Uint8Array): { offset: number; data: ArrayLike<number> }[]
}

function modelLayout(model: KatanaModel): readonly PatchImageRegion[] {
  if (model.artistControls) return artistPatchLayout
  return model.gaFc ? patchLayoutWithGafc : patchImageLayout
}

class MkiiPatchIO implements PatchIO {
  readonly layout: readonly PatchImageRegion[]
  protected readonly port: PatchPort
  protected readonly address: (offset: number, slot?: number) => Address

  constructor(model: KatanaModel, port: PatchPort) {
    this.layout = modelLayout(model)
    this.port = port
    this.address = familyProtocols[model.family].patchAddress
  }

  /** Prefetches the patch in a few long reads. Parts the amp skipped are read one by one. */
  async reader(slot?: number, timeoutMs?: number, buffer = emptyPatchBuffer()): Promise<PatchReader> {
    const { bytes, received } = buffer
    for (const [from, to] of patchReadRanges) {
      if (received.subarray(from, to).every(Boolean)) continue
      await this.port.readRange(
        this.address(from, slot),
        bytes.subarray(from, to),
        received.subarray(from, to),
        timeoutMs,
      )
    }
    return (offset, size) =>
      offset + size <= bytes.length && received.subarray(offset, offset + size).every(Boolean)
        ? Promise.resolve(bytes.slice(offset, offset + size))
        : this.port.read(this.address(offset, slot), size)
  }

  read(offset: number, size: number, slot?: number) {
    return this.port.read(this.address(offset, slot), size)
  }

  write(offset: number, bytes: number[], slot?: number, guard?: number) {
    return this.port.send(this.address(offset, slot), bytes, guard)
  }

  async readImage(slot?: number) {
    const read = await this.reader(slot)
    const image = {} as PatchImage
    for (const { key, base, size } of this.layout) image[key] = Array.from(await read(base, size))
    return image
  }

  async writeImage(image: PatchImage, current: PatchImage, slot?: number, guard?: () => Promise<void>) {
    const [name, ...regions] = this.layout
    // Keep the target's existing values for regions omitted by older files.
    const changes = [...regions, name].map((region) => ({
      ...region,
      bytes: [...(image[region.key] ?? current[region.key]!)],
    }))
    for (const { base, bytes } of changes) this.requireSupported(base, bytes)
    const differs = (base: number, bytes: ArrayLike<number>, expected: ArrayLike<number>) =>
      Array.from(bytes).some((byte, index) => byte !== expected[index] && this.storesByte(base + index))
    const mismatches = (base: number, bytes: ArrayLike<number>, expected: ArrayLike<number>) =>
      Array.from(bytes).some((byte, index) => byte !== expected[index] && this.keepsByte(base + index))
    // Write the name last so a partial write cannot appear under the new name.
    for (const { key, base, size, bytes: desired } of changes) {
      for (let start = 0; start < size; start += patchWriteChunkSize) {
        const bytes = desired.slice(start, start + patchWriteChunkSize)
        if (!differs(base + start, bytes, current[key]!.slice(start))) continue
        await guard?.()
        await this.write(base + start, bytes, slot)
        const readback = await this.read(base + start, bytes.length, slot)
        if (mismatches(base + start, readback, bytes)) throw new Error('The patch returned different data.')
      }
    }
    await guard?.()
    const verified = await this.readImage(slot)
    if (changes.some(({ key, base, bytes }) => mismatches(base, verified[key]!, bytes))) {
      throw new Error('The patch changed during readback.')
    }
    await guard?.()
    return verified
  }

  temporaryOffset(address: Address): number | undefined {
    const offset = address[2] * 128 + address[3]
    const status = offset >= patchStatusStart && offset < patchStatusEnd
    return address[0] === 0x60 && address[1] === 0 && !status ? offset : undefined
  }

  reportedChanges(offset: number, data: Uint8Array): { offset: number; data: ArrayLike<number> }[] {
    return [{ offset, data }]
  }

  protected storesByte(_offset: number) {
    return true
  }

  /** Whether the amp returns the byte as written, so a different readback means the write failed. */
  protected keepsByte(offset: number) {
    return offset < chainDerivedStart || offset >= chainDerivedEnd
  }

  protected requireSupported(_offset: number, _bytes: number[]) {}
}

class Mk1PatchIO extends MkiiPatchIO {
  /** Reads the ranges Mk1 Tone Studio uses, then converts them to MkII layout. */
  override async reader(slot?: number, timeoutMs?: number): Promise<PatchReader> {
    const device = new Uint8Array(mk1PatchEnd)
    for (const [from, size] of mk1PatchChunks) {
      device.set(await this.port.read(this.address(from, slot), size, timeoutMs), from)
    }
    const image = mk1Image(device)
    return (offset, size) => Promise.resolve(image.slice(offset, offset + size))
  }

  override async read(offset: number, size: number, slot?: number) {
    const device = new Uint8Array(mk1PatchEnd)
    for (const run of mk1Runs(offset, offset + size)) {
      device.set(await this.port.read(this.address(run.device, slot), run.length), run.device)
    }
    return mk1Image(device).slice(offset, offset + size)
  }

  override async write(offset: number, bytes: number[], slot?: number, guard?: number) {
    this.requireSupported(offset, bytes)
    for (const run of mk1Runs(offset, offset + bytes.length)) {
      const values = bytes
        .slice(run.image - offset, run.image - offset + run.length)
        .map((value, index) => mk1DeviceValue(run.image + index, value)!)
      await this.port.send(this.address(run.device, slot), values, guard)
    }
  }

  override temporaryOffset(address: Address) {
    return address[0] === 0x60 && address[1] === 0 ? address[2] * 128 + address[3] : undefined
  }

  override reportedChanges(offset: number, data: Uint8Array) {
    return mk1ImageChanges(offset, data)
  }

  protected override storesByte(offset: number) {
    return mk1DeviceOffset(offset) !== undefined
  }

  protected override keepsByte(offset: number) {
    return this.storesByte(offset)
  }

  protected override requireSupported(offset: number, bytes: number[]) {
    if (
      bytes.some((byte, index) => this.storesByte(offset + index) && mk1DeviceValue(offset + index, byte) === undefined)
    )
      throw new EditRejectedError('This patch uses an option the Katana Mk1 does not have.')
  }
}

class Gen3PatchIO implements PatchIO {
  readonly layout: readonly PatchImageRegion[]
  private readonly port: PatchPort
  // The temporary patch as last read or reported, so amp edits can be mapped to the editor.
  private live = new Uint8Array(gen3PatchLength)

  constructor(model: KatanaModel, port: PatchPort) {
    this.layout = modelLayout(model)
    this.port = port
  }

  async reader(slot?: number, timeoutMs?: number): Promise<PatchReader> {
    const image = gen3Image(await this.readBlocks(0, patchImageLength, slot, timeoutMs))
    return (offset, size) => Promise.resolve(image.slice(offset, offset + size))
  }

  async read(offset: number, size: number, slot?: number) {
    return gen3Image(await this.readBlocks(offset, offset + size, slot)).slice(offset, offset + size)
  }

  async write(offset: number, bytes: number[], slot?: number, guard?: number) {
    const writes = this.requireStorable(
      gen3Writes(offset, bytes, await this.readBlocks(offset, offset + bytes.length, slot)),
    )
    for (const write of writes) await this.port.send(gen3PatchAddress(write.offset, slot), write.bytes, guard)
  }

  async readImage(slot?: number) {
    return gen3PatchImage(await this.readDevice(slot))
  }

  /** Writes block by block. The name comes from the MkII name so renames apply. */
  async writeImage(image: PatchImage, _current: PatchImage, slot?: number, guard?: () => Promise<void>) {
    const current = (await this.readDevice(slot)).slice()
    const desired = this.requireStorable(
      image.Gen3Patch ? gen3UnpackPatch(image.Gen3Patch) : gen3ApplyImage(current, image, this.layout),
    )
    desired.set(image.PatchName, 0)
    // Write the name last so a partial write cannot appear under the new name.
    const [nameRange, ...ranges] = gen3StoredRanges
    for (const [from, to] of [...ranges, nameRange]) {
      for (let start = from; start < to; start += patchWriteChunkSize) {
        const end = Math.min(to, start + patchWriteChunkSize)
        const bytes = Array.from(desired.subarray(start, end))
        if (bytes.every((byte, index) => byte === current[start + index])) continue
        await guard?.()
        await this.port.send(gen3PatchAddress(start, slot), bytes)
        const readback = await this.port.read(gen3PatchAddress(start, slot), bytes.length)
        if (readback.some((byte, index) => byte !== bytes[index])) throw new Error('The patch returned different data.')
      }
    }
    await guard?.()
    const verified = await this.readImage(slot)
    const expected = gen3PackPatch(desired)
    if (verified.Gen3Patch!.some((byte, index) => byte !== expected[index])) {
      throw new Error('The patch changed during readback.')
    }
    await guard?.()
    return verified
  }

  temporaryOffset(address: Address) {
    return gen3TemporaryOffset(address)
  }

  reportedChanges(offset: number, data: Uint8Array) {
    return gen3ImageChanges(offset, data, this.live)
  }

  /** Reads the blocks behind MkII offsets `[start, end)` for the patch's colors. */
  private async readBlocks(start: number, end: number, slot?: number, timeoutMs?: number) {
    const device = this.target(slot)
    const [from, to] = gen3ColorRange
    device.set(await this.port.read(gen3PatchAddress(from, slot), to - from, timeoutMs), from)
    for (const [first, last] of gen3ReadRanges(start, end, gen3Colors(device))) {
      if (first >= from && last <= to) continue
      device.set(await this.port.read(gen3PatchAddress(first, slot), last - first, timeoutMs), first)
    }
    return device
  }

  /** Every stored block, so a captured tone keeps all three colors. */
  private async readDevice(slot?: number) {
    const device = this.target(slot)
    for (const [from, to] of gen3StoredRanges) {
      device.set(await this.port.read(gen3PatchAddress(from, slot), to - from), from)
    }
    return device
  }

  private target(slot?: number) {
    return slot === undefined ? this.live : new Uint8Array(gen3PatchLength)
  }

  private requireStorable<T>(value: T | undefined) {
    if (value === undefined) throw new EditRejectedError('This patch uses an option the Katana Gen 3 does not have.')
    return value
  }
}

const familyIO = { mk1: Mk1PatchIO, mkii: MkiiPatchIO, gen3: Gen3PatchIO }

export function patchIO(model: KatanaModel, port: PatchPort): PatchIO {
  return new familyIO[model.family](model, port)
}
