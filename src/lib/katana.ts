import { errorMessage, hexByte } from './text.ts'
import {
  mk1DeviceOffset,
  mk1DeviceValue,
  mk1Image,
  mk1ImageChanges,
  mk1PatchChunks,
  mk1PatchEnd,
  mk1Runs,
} from './mk1.ts'
import {
  gen3ColorRange,
  gen3Colors,
  gen3Image,
  gen3ImageChanges,
  gen3PackPatch,
  gen3PatchAddress,
  gen3PatchLength,
  gen3ReadRanges,
  gen3StoredRanges,
  gen3StoresImageByte,
  gen3SupportsImageValue,
  gen3TemporaryOffset,
  gen3UnpackPatch,
  gen3Writes,
} from './gen3.ts'
import { logger } from './log.ts'
import {
  bossModelId,
  gen3ModelId,
  headerLength,
  identityRequest,
  katanaIdentity,
  messageAddress,
  pack7,
  parseData,
  requestData,
  setData,
  unpack7,
} from './sysex.ts'
import type { Address, ModelId } from './sysex.ts'
import { channels, hasSlot, katanaModel } from './katana-model.ts'
import type { KatanaModel } from './katana-model.ts'
import {
  algorithmParameters,
  basicMidiLength,
  bypassOffset,
  controlNeedsFullPatch,
  expressionRangeAssignment,
  liveBlocks,
  modelOffset,
  modelParameters,
  regions,
  supportsPatchField,
  systemFields,
  systemRegion,
} from './mkii.ts'
import { parameterBytes, parameterValue, patchAddress, systemAddress } from './parameter-codec.ts'
import type { BypassBlock, LiveBlock, Parameter, Patch, Region, SystemSection, SystemSettings } from './mkii.ts'
import { backupLayout, backupSettingSections, backupSettingTitles } from './amp-backup.ts'
import type { BackupRestore, BackupSystemImage } from './amp-backup.ts'
import {
  decodePatchName,
  gafcPatchLayout,
  isPatchImage,
  patchImageLayout,
  patchImageName,
  patchNameBytes,
  soloDelayLayout,
} from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

const editorMode = [0x7f, 0, 0, 1] as const
const protocolVersion = [0x7f, 0, 0, 0] as const
// The editor protocol level each Tone Studio accepts. Mk1 needs system program 4.
const editorProtocols = { mk1: 0x05, mkii: 0x08, gen3: 0x01 } as const
const mk1UnsupportedMessage = 'This patch uses an option the Katana Mk1 does not have.'
const gen3UnsupportedMessage = 'This patch uses an option the Katana Gen 3 does not have.'
const channelAddress = [0, 1, 0, 0] as const
const gen3ChannelAddress = [0, 0, 0, 0] as const
const gen3PatchSelect = [0x7f, 0, 1, 0] as const
const patchStatusStart = 848
const patchStatusEnd = 866
const parameterWriteIntervalMs = 25
const lateReplyWindowMs = 500
const patchWriteChunkSize = 128
// The amp answers a long read with 241-byte messages and skips addresses it doesn't map.
const replyChunkSize = 241
const patchImageEnd = 1992
const patchReadRanges = [
  [0, 964],
  [1024, 1992],
] as const
const replyGapMs = 250
// The amp echoes PATCH NUM about 12 ms after a switch, then pushes the patch over roughly 300 ms.
const recallEchoTimeoutMs = 400
// The amp ignores requests for a moment after its push ends; one sent 143 ms later was answered.
const recallSettleMs = 150
const patchLayoutWithGafc = [...patchImageLayout, ...gafcPatchLayout]
const artistPatchLayout = [...patchLayoutWithGafc, soloDelayLayout]
const midiPermissionMessage =
  'Allow MIDI with SysEx for this site, then try again. In Firefox, approve the site permission add-on if prompted.'

const portBusyMessage =
  'Could not open the Katana MIDI port. Close BOSS Tone Studio and other MIDI apps, then try again.'

// Windows class drivers expose a second port per USB device as "MIDIIN2 (KATANA)" / "MIDIOUT2 (KATANA)".
const secondaryPortName = /^MIDI(IN|OUT)\d+ \(/i

export interface MidiPortOption {
  id: string
  name: string
}

export interface PortRequest {
  /** `none`: no port is named for a Katana. `multiple`: more than one Katana is connected. */
  reason: 'none' | 'multiple'
  inputs: MidiPortOption[]
  outputs: MidiPortOption[]
}

export interface PortChoice {
  input: string
  output: string
}

export type ChoosePorts = (request: PortRequest) => Promise<PortChoice | undefined>

export class ConnectionCanceledError extends Error {
  constructor() {
    super('Connection canceled.')
  }
}

function connectedPorts<T extends MIDIPort>(ports: Iterable<T>) {
  return [...ports].filter((port) => port.state === 'connected')
}

function portOption(port: MIDIPort): MidiPortOption {
  return { id: port.id, name: port.name || port.id }
}

function editorPorts<T extends MIDIPort>(ports: T[]) {
  const named = ports.filter(
    (port) =>
      port.state === 'connected' && /katana/i.test(port.name ?? '') && !/ctrl|daw|control/i.test(port.name ?? ''),
  )
  const primary = named.filter((port) => !secondaryPortName.test(port.name ?? ''))
  return primary.length ? primary : named
}

export function usbUnavailableReason() {
  if (!window.isSecureContext) return 'USB editing requires HTTPS or localhost.'
  if (typeof navigator.requestMIDIAccess !== 'function') {
    return 'USB editing needs Web MIDI. Use desktop Chrome, Edge, or Firefox to connect your Katana.'
  }
}

type PatchReader = (offset: number, size: number) => Promise<Uint8Array>
interface PatchBuffer {
  bytes: Uint8Array
  received: Uint8Array
}

function emptyPatchBuffer(): PatchBuffer {
  const end = patchReadRanges.at(-1)![1]
  return { bytes: new Uint8Array(end), received: new Uint8Array(end) }
}

function inRange(message: Uint8Array, address: Address, size: number, modelId: ModelId) {
  const start = headerLength(modelId)
  const { address: received, size: length } = messageAddress(message, modelId)
  if (
    length <= 0 ||
    message[0] !== 0xf0 ||
    message[1] !== 0x41 ||
    message[start - 1] !== 0x12 ||
    received[0] !== address[0] ||
    received[1] !== address[1]
  )
    return false
  const offset = received[2] * 128 + received[3] - (address[2] * 128 + address[3])
  return offset >= 0 && offset + length <= size
}

class KatanaReplyTimeout extends Error {
  constructor() {
    super('The Katana did not reply. Check USB and close other amp editors.')
  }
}

// The edit was refused before anything was sent, so the amp still matches the snapshot.
export class EditRejectedError extends Error {}

const recallLog = logger('recall')
// Gen 3 support is built from Tone Studio's address map without amp testing. These lines let testers report what the amp does.
const gen3Log = logger('gen3')
const hexAddress = (address: ArrayLike<number>) => Array.from(address, hexByte).join(' ')

/** Command, address, size and the first data bytes of a SysEx message, for logs. */
function describeMessage(message: Uint8Array, modelId: ModelId) {
  const start = headerLength(modelId)
  if (message.length < start + 5 || message[0] !== 0xf0)
    return `${message.length} bytes: ${hexAddress(message.subarray(0, 16))}`
  const { address, size } = messageAddress(message, modelId)
  const command =
    message[start - 1] === 0x11 ? 'RQ1' : message[start - 1] === 0x12 ? 'DT1' : hexByte(message[start - 1])
  const data = message.subarray(start + 4, Math.min(message.length - 2, start + 12))
  return `${command} ${hexAddress(address)} size ${size} data ${hexAddress(data)}${size > 8 ? ' …' : ''}`
}

function logRecallTiming(
  slot: number,
  started: number,
  sent: number,
  confirmedAt: number | undefined,
  attempts: number,
) {
  const ms = (from: number, to = performance.now()) => `${Math.round(to - from)} ms`
  const via = attempts === 0 ? 'echo' : `${attempts} polls`
  const confirm = confirmedAt === undefined ? 'unconfirmed' : `confirmed ${ms(sent, confirmedAt)} by ${via}`
  const read = confirmedAt === undefined ? '' : `, read ${ms(confirmedAt)}`
  recallLog.debug(`${channels[slot]}: pre-check ${ms(started, sent)}, ${confirm}${read}, total ${ms(started)}`)
}

export interface Snapshot {
  slot: number
  channel: string
  name: string
  nameBytes: Uint8Array
  patch: Patch
}

type PatchChanged = (offset: number | undefined, data: Uint8Array) => void

function parameterEdits(fields: Parameter[], draft: Record<number, number>, previous: Uint8Array) {
  if (Object.keys(draft).some((offset) => !fields.some((field) => field.offset === Number(offset)))) {
    throw new EditRejectedError('The selected section does not support that control.')
  }
  // Follow the device map's write order so preset data is set before activating it.
  return fields
    .filter((field) => Object.hasOwn(draft, field.offset))
    .map((field) => {
      const value = draft[field.offset]
      try {
        return { field, value, bytes: parameterBytes(field, value) }
      } catch (error) {
        throw new EditRejectedError(errorMessage(error, 'Unsupported value.'), { cause: error })
      }
    })
    .filter(({ field, value }) => parameterValue(previous, field) !== value)
}

export class KatanaSession {
  private readonly access: MIDIAccess
  private readonly input: MIDIInput
  private readonly output: MIDIOutput
  private readonly disconnected: () => void
  private readonly patchChanged?: PatchChanged
  private device?: number
  private modelId: ModelId = bossModelId
  private connectedModel?: KatanaModel
  // The Gen 3 temporary patch as last read or reported, so amp edits can be mapped to the editor.
  private gen3Live = new Uint8Array(gen3PatchLength)
  private editorEnabled = false
  private closed = false
  private queue = Promise.resolve()
  private lastParameterWrite = -Infinity
  private quietUntil = 0
  private pending?: {
    receive: (message: Uint8Array) => boolean
    reject: (error: Error) => void
  }
  // Reads that timed out. Their replies can still arrive and must not look like changes made on the amp.
  private lateReplies: { address: Address; size: number; until: number; range?: boolean }[] = []

  get model() {
    return this.connectedModel!
  }

  private get gen3() {
    return this.connectedModel?.family === 'gen3'
  }

  private get channelAddress(): Address {
    return this.gen3 ? [...gen3ChannelAddress] : [...channelAddress]
  }

  private get patchLayout() {
    if (this.model.artistControls) return artistPatchLayout
    return this.model.gaFc ? patchLayoutWithGafc : patchImageLayout
  }

  private constructor(
    access: MIDIAccess,
    input: MIDIInput,
    output: MIDIOutput,
    disconnected: () => void,
    patchChanged?: PatchChanged,
    private readonly onSnapshotStart?: () => void,
  ) {
    this.access = access
    this.input = input
    this.output = output
    this.disconnected = disconnected
    this.patchChanged = patchChanged
    input.addEventListener('midimessage', this.onMessage)
    access.addEventListener('statechange', this.onStateChange)
  }

  static async connect(
    disconnected: () => void,
    patchChanged?: PatchChanged,
    onSnapshotStart?: () => void,
    choosePorts?: ChoosePorts,
  ) {
    const unavailable = usbUnavailableReason()
    if (unavailable) throw new Error(unavailable)

    const access = await navigator.requestMIDIAccess({ sysex: true }).catch((error: unknown) => {
      if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        throw new Error(midiPermissionMessage, { cause: error })
      }
      throw error
    })
    if (!access.sysexEnabled) throw new Error(midiPermissionMessage)
    const { input, output } = await KatanaSession.choosePorts(access, choosePorts)
    const session = new KatanaSession(access, input, output, disconnected, patchChanged, onSnapshotStart)

    try {
      await Promise.all([input.open(), output.open()]).catch((error: unknown) => {
        throw new Error(portBusyMessage, { cause: error })
      })
      const { device, family, modelCode } = await session.exchange(identityRequest, katanaIdentity)
      const model = katanaModel(modelCode, family)
      if (!model) throw new Error('This Katana model is unsupported.')
      if (model.family === 'gen3') session.modelId = gen3ModelId
      logger('usb').debug(`identity ${model.name} (code ${hexByte(modelCode)}, device ${hexByte(device)})`)
      session.device = device
      session.connectedModel = model
      session.output.send(session.dataSet(editorMode, [1]))
      session.editorEnabled = true
      const [version] = await session.read(protocolVersion, 1)
      const expected = editorProtocols[model.family]
      logger('usb').debug(`editor protocol ${hexByte(version)}`)
      if (version !== expected) {
        throw new Error(`${model.name} needs a system program with USB editor protocol (${hexByte(expected)}).`)
      }
      return session
    } catch (error) {
      session.close()
      throw error
    }
  }

  private static async choosePorts(access: MIDIAccess, choose?: ChoosePorts) {
    const inputs = editorPorts([...access.inputs.values()])
    const outputs = editorPorts([...access.outputs.values()])
    if (inputs.length === 1 && outputs.length === 1) return { input: inputs[0], output: outputs[0] }
    const reason = inputs.length && outputs.length ? 'multiple' : 'none'
    const allInputs = connectedPorts(access.inputs.values())
    const allOutputs = connectedPorts(access.outputs.values())
    if (!choose || !allInputs.length || !allOutputs.length) {
      throw new Error(
        reason === 'none'
          ? 'No Katana editor port found. Connect the powered amp over USB and close Tone Studio.'
          : 'Multiple Katana editor ports found. Connect one amp and try again.',
      )
    }
    const choice = await choose({
      reason,
      inputs: allInputs.map(portOption),
      outputs: allOutputs.map(portOption),
    })
    if (!choice) throw new ConnectionCanceledError()
    const input = connectedPorts(access.inputs.values()).find(({ id }) => id === choice.input)
    const output = connectedPorts(access.outputs.values()).find(({ id }) => id === choice.output)
    if (!input || !output) throw new Error('The chosen MIDI port disconnected. Select Connect USB to try again.')
    return { input, output }
  }

  private onMessage = (event: MIDIMessageEvent) => {
    const message = event.data
    if (!message || this.pending?.receive(message)) return
    if (this.gen3) {
      this.onGen3Message(message)
      return
    }
    if (this.device === undefined || !this.patchChanged) return
    if (this.isLateReply(message)) return
    const { address, size } = messageAddress(message, this.modelId)
    const offset = address[2] * 128 + address[3]
    const livePatch =
      address[0] === 0x60 &&
      address[1] === 0 &&
      (this.connectedModel?.family === 'mk1' || offset < patchStatusStart || offset >= patchStatusEnd)
    const currentChannel = channelAddress.every((byte, index) => address[index] === byte)
    if ((!livePatch && !currentChannel) || size <= 0) return
    const data = this.parse(message, address, size)
    if (!data) return
    if (currentChannel || this.connectedModel?.family !== 'mk1') {
      this.patchChanged(currentChannel ? undefined : offset, data)
      return
    }
    for (const change of mk1ImageChanges(offset, data)) this.patchChanged(change.offset, Uint8Array.from(change.data))
  }

  private onGen3Message(message: Uint8Array) {
    if (this.device === undefined) return
    if (this.isLateReply(message)) {
      gen3Log.debug(`late reply: ${describeMessage(message, this.modelId)}`)
      return
    }
    const { address, size } = messageAddress(message, this.modelId)
    const currentChannel = gen3ChannelAddress.every((byte, index) => address[index] === byte)
    const offset = gen3TemporaryOffset(address)
    const data = size > 0 ? this.parse(message, address, size) : undefined
    if (!data || (!currentChannel && offset === undefined)) {
      gen3Log.debug(`unhandled message: ${describeMessage(message, this.modelId)}`)
      return
    }
    gen3Log.debug(`amp reported ${size} bytes at ${hexAddress(address)}`)
    if (!this.patchChanged) return
    if (currentChannel) {
      this.patchChanged(undefined, data)
      return
    }
    for (const change of gen3ImageChanges(offset!, data, this.gen3Live)) {
      this.patchChanged(change.offset, Uint8Array.from(change.data))
    }
  }

  private isLateReply(message: Uint8Array) {
    const now = performance.now()
    this.lateReplies = this.lateReplies.filter(({ until }) => until > now)
    const index = this.lateReplies.findIndex(({ address, size, range }) =>
      range ? inRange(message, address, size, this.modelId) : this.parse(message, address, size),
    )
    if (index < 0) return false
    if (!this.lateReplies[index].range) this.lateReplies.splice(index, 1)
    return true
  }

  private onStateChange = () => {
    if (this.input.state === 'disconnected' || this.output.state === 'disconnected') {
      this.close()
      this.disconnected()
    }
  }

  private enqueue<T>(operation: () => Promise<T>) {
    const result = this.queue.then(async () => {
      const quietMs = this.quietUntil - performance.now()
      if (quietMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, quietMs))
      if (this.closed) throw new Error('The Katana disconnected.')
      return operation()
    })
    this.queue = result.then(
      () => {},
      () => {},
    )
    return result
  }

  private exchange<T>(
    message: number[],
    match: (response: Uint8Array) => T | undefined,
    timeoutMs = 1200,
    request?: { address: Address; size: number },
  ) {
    if (this.closed || this.pending) throw new Error('The MIDI connection is unavailable.')
    return new Promise<T>((resolve, reject) => {
      const fail = (error: Error) => {
        clearTimeout(timer)
        this.pending = undefined
        reject(error)
      }
      const timer = setTimeout(() => {
        if (request) this.lateReplies.push({ ...request, until: performance.now() + lateReplyWindowMs })
        fail(new KatanaReplyTimeout())
      }, timeoutMs)
      this.pending = {
        reject: fail,
        receive: (data) => {
          const response = match(data)
          if (response === undefined) return false
          clearTimeout(timer)
          this.pending = undefined
          resolve(response)
          return true
        },
      }
      try {
        this.output.send(message)
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Could not send MIDI.'))
      }
    })
  }

  private dataSet(address: Address, data: number[]) {
    return setData(this.device!, address, data, this.modelId)
  }

  private dataRequest(address: Address, size: number) {
    return requestData(this.device!, address, size, this.modelId)
  }

  private parse(message: Uint8Array, address: Address, size: number) {
    return parseData(message, this.device!, address, size, this.modelId)
  }

  /** A DT1 message's address and payload, if it is a valid one. */
  private parseAny(message: Uint8Array) {
    const { address, size } = messageAddress(message, this.modelId)
    const data = size > 0 ? this.parse(message, address, size) : undefined
    return data && { address, data }
  }

  private read(address: Address, size: number, timeoutMs?: number) {
    const reply = this.exchange(
      this.dataRequest(address, size),
      (message) => this.parse(message, address, size),
      timeoutMs,
      { address, size },
    )
    if (!this.gen3) return reply
    return reply.catch((error: unknown) => {
      if (error instanceof KatanaReplyTimeout)
        gen3Log.debug(`no single reply to read ${size} bytes at ${hexAddress(address)}`)
      throw error
    })
  }

  /** Reads a range into `bytes`, marking what arrived in `received`. Unanswered gaps stay unmarked. */
  private readRange(address: Address, bytes: Uint8Array, received: Uint8Array, timeoutMs = 1200) {
    if (this.closed || this.pending) throw new Error('The MIDI connection is unavailable.')
    const start = address[2] * 128 + address[3]
    const size = bytes.length
    return new Promise<void>((resolve, reject) => {
      let count = 0
      let next = 0
      let timer: ReturnType<typeof setTimeout>
      const settle = (error?: Error) => {
        clearTimeout(timer)
        this.pending = undefined
        if (count < size)
          this.lateReplies.push({ address, size, until: performance.now() + lateReplyWindowMs, range: true })
        if (error) reject(error)
        else resolve()
      }
      const wait = (ms: number) => {
        clearTimeout(timer)
        timer = setTimeout(() => settle(count ? undefined : new KatanaReplyTimeout()), ms)
      }
      wait(timeoutMs)
      this.pending = {
        reject: settle,
        receive: (message) => {
          if (!inRange(message, address, size, this.modelId)) return false
          const parsed = this.parseAny(message)
          if (!parsed) return false
          const { address: at, data } = parsed
          const offset = at[2] * 128 + at[3] - start
          const length = data.length
          // Smaller messages inside the range are edits made on the amp, not part of this reply.
          if (offset < next || (length !== replyChunkSize && offset + length !== size)) return false
          bytes.set(data, offset)
          received.fill(1, offset, offset + length)
          count += length
          next = offset + length
          if (count === size) settle()
          else wait(replyGapMs)
          return true
        },
      }
      try {
        this.output.send(this.dataRequest(address, size))
      } catch (error) {
        settle(error instanceof Error ? error : new Error('Could not send MIDI.'))
      }
    })
  }

  /** Prefetches the patch in a few long reads. Parts the amp skipped are read one by one. */
  private async patchReader(slot?: number, timeoutMs?: number, buffer = emptyPatchBuffer()): Promise<PatchReader> {
    if (this.model.family === 'mk1') return this.mk1PatchReader(slot, timeoutMs)
    if (this.gen3) return this.gen3Reader(0, patchImageEnd, slot, timeoutMs)
    const { bytes, received } = buffer
    const end = bytes.length
    for (const [from, to] of patchReadRanges) {
      if (received.subarray(from, to).every(Boolean)) continue
      await this.readRange(
        this.patchImageAddress(from, slot),
        bytes.subarray(from, to),
        received.subarray(from, to),
        timeoutMs,
      )
    }
    return (offset, size) =>
      offset + size <= end && received.subarray(offset, offset + size).every(Boolean)
        ? Promise.resolve(bytes.slice(offset, offset + size))
        : this.read(this.patchImageAddress(offset, slot), size)
  }

  /** Reads Mk1 patch data in the ranges its Tone Studio uses, then converts it to MkII layout. */
  private async mk1PatchReader(slot?: number, timeoutMs?: number): Promise<PatchReader> {
    const device = new Uint8Array(mk1PatchEnd)
    for (const [from, size] of mk1PatchChunks) {
      device.set(await this.read(this.patchImageAddress(from, slot), size, timeoutMs), from)
    }
    const image = mk1Image(device)
    return (offset, size) => Promise.resolve(image.slice(offset, offset + size))
  }

  /** Patch bytes in MkII layout, from the temporary patch or a stored one. */
  private async patchBytes(offset: number, size: number, slot?: number) {
    if (this.gen3) return (await this.gen3Reader(offset, offset + size, slot))(offset, size)
    if (this.model.family !== 'mk1') return this.read(this.patchImageAddress(offset, slot), size)
    const read = await this.mk1Reader(offset, size, slot)
    return read(offset, size)
  }

  /** Reads the Gen 3 blocks behind MkII offsets `[start, end)` for the patch's colors. */
  private async gen3Device(start: number, end: number, slot?: number, timeoutMs?: number) {
    const device = slot === undefined ? this.gen3Live : new Uint8Array(gen3PatchLength)
    const [from, to] = gen3ColorRange
    device.set(await this.read(gen3PatchAddress(from, slot), to - from, timeoutMs), from)
    for (const [first, last] of gen3ReadRanges(start, end, gen3Colors(device))) {
      if (first >= from && last <= to) continue
      device.set(await this.read(gen3PatchAddress(first, slot), last - first, timeoutMs), first)
    }
    return device
  }

  private async gen3Reader(start: number, end: number, slot?: number, timeoutMs?: number): Promise<PatchReader> {
    const image = gen3Image(await this.gen3Device(start, end, slot, timeoutMs))
    return (offset, size) => Promise.resolve(image.slice(offset, offset + size))
  }

  private async mk1Reader(offset: number, size: number, slot?: number): Promise<PatchReader> {
    const device = new Uint8Array(mk1PatchEnd)
    for (const run of mk1Runs(offset, offset + size)) {
      device.set(await this.read(this.patchImageAddress(run.device, slot), run.length), run.device)
    }
    const image = mk1Image(device)
    return (from, length) => Promise.resolve(image.slice(from, from + length))
  }

  /** Writes MkII-layout bytes, skipping those the Mk1 doesn't have. `guard` is the channel that must stay selected. */
  private async sendPatch(offset: number, bytes: number[], slot?: number, guard?: number) {
    if (this.gen3) {
      const writes = gen3Writes(offset, bytes, await this.gen3Device(offset, offset + bytes.length, slot))
      if (!writes) throw new EditRejectedError(gen3UnsupportedMessage)
      for (const write of writes) await this.sendParameter(gen3PatchAddress(write.offset, slot), write.bytes, guard)
      return
    }
    if (this.model.family !== 'mk1') return this.sendParameter(this.patchImageAddress(offset, slot), bytes, guard)
    for (const run of mk1Runs(offset, offset + bytes.length)) {
      const values = bytes
        .slice(run.image - offset, run.image - offset + run.length)
        .map((value, index) => mk1DeviceValue(run.image + index, value))
      if (values.some((value) => value === undefined)) throw new EditRejectedError(mk1UnsupportedMessage)
      await this.sendParameter(this.patchImageAddress(run.device, slot), values as number[], guard)
    }
  }

  /** Whether the connected amp stores this MkII patch byte. */
  private storesPatchByte(offset: number) {
    if (this.gen3) return gen3StoresImageByte(offset)
    return this.model.family !== 'mk1' || mk1DeviceOffset(offset) !== undefined
  }

  private livePatch: PatchReader = (offset, size) => this.patchBytes(offset, size)

  private async readChannel(timeoutMs?: number) {
    const bytes = await this.read(this.channelAddress, 2, timeoutMs)
    // Gen 3 reports the patch number in two 4-bit bytes.
    const slot = this.gen3 ? bytes[0] * 16 + bytes[1] : unpack7(bytes)
    if (!hasSlot(this.model, slot)) throw new Error('The amp reported an unknown channel.')
    return slot
  }

  private async requireChannel(slot: number) {
    if ((await this.readChannel()) !== slot) throw new Error('The amp changed channels. Read the patch again.')
  }

  private async readBlock(block: LiveBlock, read = this.livePatch) {
    const region: Region = regions[block]
    if (!supportsPatchField(this.model, block, bypassOffset)) return new Uint8Array(region.length)
    if (region.spans) {
      const spans = region.spans.filter(([offset]) => supportsPatchField(this.model, block, offset))
      return this.readRegion({ ...region, spans }, read)
    }
    const { base, length } = region
    const header = await read(base, length)
    const details = algorithmParameters(block, header)
    if (!details.length) return header

    const spans: { start: number; end: number }[] = []
    for (const { offset, width = 1 } of [...details].sort((first, second) => first.offset - second.offset)) {
      const end = offset + width
      if (end <= length) continue
      const last = spans.at(-1)
      if (last && offset <= last.end + 8) last.end = Math.max(last.end, end)
      else spans.push({ start: Math.max(length, offset), end })
    }
    if (!spans.length) return header
    const bytes = new Uint8Array(spans.at(-1)!.end)
    bytes.set(header)
    for (const { start, end } of spans) {
      bytes.set(await read(base + start, end - start), start)
    }
    return bytes
  }

  private async readRegion(region: Region, read: PatchReader) {
    const { base, length, spans = [[0, length]] } = region
    const bytes = new Uint8Array(length)
    for (const [offset, size] of spans) {
      bytes.set(await read(base + offset, size), offset)
    }
    return bytes
  }

  settings(): Promise<SystemSettings> {
    return this.enqueue(async () => ({
      globalEq: await this.readSystemRegion('globalEq'),
      lineOut: await this.readSystemRegion('lineOut'),
      powerAmpIn: await this.readSystemRegion('powerAmpIn'),
      usbAudio: await this.readSystemRegion('usbAudio'),
      midi: await this.readSystemRegion('midi'),
      gafc: await this.readSystemRegion('gafc'),
      powerControl: await this.readSystemRegion('powerControl'),
    }))
  }

  private readSystemRegion(section: SystemSection) {
    const region = systemRegion(section, this.model)
    if (!systemFields(section, this.model).length) return Promise.resolve(new Uint8Array())
    const basicMidi = section === 'midi' && this.model.family === 'mkii' && !this.model.gaFc
    const length = basicMidi ? basicMidiLength : region.length
    return this.readRegion({ ...region, length }, this.system)
  }

  private system: PatchReader = (offset, size) => this.read(this.systemAddress(offset), size)

  private systemAddress(offset: number): Address {
    const [, high, middle, low] = systemAddress(offset)
    return this.gen3 ? [0x10, high, middle, low] : [0, high, middle, low]
  }

  private async sendParameter(address: Address, bytes: number[], slot?: number) {
    const wait = this.lastParameterWrite + parameterWriteIntervalMs - performance.now()
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, Math.ceil(wait)))
    if (this.closed) throw new Error('The Katana disconnected.')
    if (slot !== undefined) await this.requireChannel(slot)
    this.output.send(this.dataSet(address, bytes))
    this.lastParameterWrite = performance.now()
  }

  private async writePatchParameter(offset: number, field: Parameter, bytes: number[], value: number, slot: number) {
    await this.sendPatch(offset, bytes, undefined, slot)
    const reply = await this.patchBytes(offset, bytes.length)
    if (parameterValue(reply, { ...field, offset: 0 }) !== value) {
      throw new Error('The amp returned a different value.')
    }
  }

  private async writeParameter(address: Address, field: Parameter, bytes: number[], value: number, slot?: number) {
    await this.sendParameter(address, bytes, slot)
    const reply = await this.read(address, bytes.length)
    if (parameterValue(reply, { ...field, offset: 0 }) !== value) {
      throw new Error('The amp returned a different value.')
    }
  }

  applySettings(section: SystemSection, draft: Record<number, number>, expected: Uint8Array) {
    return this.enqueue(() => this.writeSettings(section, draft, expected))
  }

  private async writeSettings(section: SystemSection, draft: Record<number, number>, expected: Uint8Array) {
    const region = systemRegion(section, this.model)
    const fields = systemFields(section, this.model)
    const edits = parameterEdits(fields, draft, expected)
    // Read all requested fields before changing any, including the current selection and bypass state.
    const current = await this.readSystemRegion(section)
    if (fields.some((field) => parameterValue(current, field) !== parameterValue(expected, field))) {
      throw new Error('The amp settings changed. Read settings again.')
    }
    for (const { field, value, bytes } of edits) {
      await this.writeParameter(this.systemAddress(region.base + field.offset), field, bytes, value)
    }
    const verified = await this.readSystemRegion(section)
    if (edits.some(({ field, value }) => parameterValue(verified, field) !== value)) {
      throw new Error('The amp settings changed during verification.')
    }
    return verified
  }

  channelNames() {
    return this.enqueue(() => this.readChannelNames())
  }

  private async readChannelNames() {
    const names = Array<string>(channels.length).fill('')
    names[0] = channels[0]
    for (const slot of this.model.memorySlots) {
      const address = this.patchImageAddress(0, slot)
      names[slot] = decodePatchName(await this.read(address, 16)) || channels[slot]
      if (this.gen3) gen3Log.debug(`${channels[slot]} name at ${hexAddress(address)}: "${names[slot]}"`)
    }
    return names
  }

  captureMemories(onRead: (slot: number) => void) {
    return this.enqueue(() => this.readStoredTones(this.model.memorySlots, onRead))
  }

  captureAmpBackup(onRead: (count: number) => void) {
    return this.enqueue(async () => {
      const system: BackupSystemImage = {}
      for (const { key, base, size } of backupLayout(this.model)) {
        if ((key === 'GafcSetting' || key === 'Gen3Gafc') && !this.model.gaFc) continue
        if ((key === 'SysPwrAdj' || key === 'Gen3PowerAdjust') && !this.model.artistControls) continue
        const length = key === 'Midi' && !this.model.gaFc ? basicMidiLength : size
        system[key] = Array.from(await this.read(this.systemAddress(base), length))
      }
      const slots = [0, ...this.model.memorySlots]
      const tones = await this.readStoredTones(slots, onRead)
      const patches = Array<PatchImage | null>(channels.length).fill(null)
      slots.forEach((slot, index) => {
        patches[slot] = tones[index]
      })
      return { patches, system, model: this.model }
    })
  }

  private async readStoredTones(slots: readonly number[], onRead: (count: number) => void) {
    const patches: PatchImage[] = []
    for (const slot of slots) {
      patches.push(await this.readPatchImage(slot))
      onRead(patches.length)
    }
    return patches
  }

  async restoreMemories(memories: PatchImage[], expectedNames: string[], onWrite: (slot: number) => void) {
    const slots = this.model.memorySlots
    if (memories.length !== slots.length) {
      throw new Error(`The backup must contain all ${slots.length} memories for this Katana.`)
    }
    return this.restoreAmpBackup(
      {
        patches: Array.from(memories, (image, index) => ({ slot: slots[index], image })),
      },
      expectedNames,
      onWrite,
    )
  }

  restoreAmpBackup(
    backup: BackupRestore,
    expectedNames: string[],
    onWrite: (slot: number) => void,
    onSettings?: (section: SystemSection) => void,
  ) {
    return this.enqueue(async () => {
      // Settings sit at different offsets on each family, so only same-family settings restore.
      const settings = !backup.family || backup.family === this.model.family ? backup.settings : undefined
      const patches = Array.from(backup.patches)
      if (
        !patches.every((patch) => patch && hasSlot(this.model, patch.slot) && isPatchImage(patch.image)) ||
        new Set(patches.map(({ slot }) => slot)).size !== patches.length
      ) {
        throw new Error('The backup contains invalid or repeated MkII destinations.')
      }
      if (patches.length) {
        const currentNames = await this.readChannelNames()
        if (patches.some(({ slot }) => currentNames[slot] !== expectedNames[slot])) {
          throw new Error('An amp memory has changed since confirmation. Refresh the channel names and confirm again.')
        }
      }
      const sections = []
      for (const section of backupSettingSections) {
        const values = settings?.[section]
        if (!values) continue
        const region = systemRegion(section, this.model)
        const current = await this.readSystemRegion(section)
        parameterEdits(region.fields, values, current)
        const supported = Object.fromEntries(
          systemFields(section, this.model)
            .filter(({ offset }) => Object.hasOwn(values, offset))
            .map(({ offset }) => [offset, values[offset]]),
        )
        if (Object.keys(supported).length) sections.push({ section, current, values: supported })
      }
      for (const [index, { slot, image }] of patches.entries()) {
        try {
          await this.writeStoredPatch(slot, image, expectedNames[slot])
        } catch (error) {
          const reason = errorMessage(error, 'The amp write failed.')
          const finished =
            index === 0
              ? 'No earlier slots were written.'
              : index === 1
                ? 'One earlier slot was verified.'
                : `${index} earlier slots were verified.`
          throw new Error(`Restore stopped at ${channels[slot]}. ${finished} ${reason}`, { cause: error })
        }
        onWrite(slot)
      }
      for (const [index, { section, current, values }] of sections.entries()) {
        try {
          await this.writeSettings(section, values, current)
        } catch (error) {
          const reason = errorMessage(error, 'The settings write failed.')
          throw new Error(
            `Restore stopped at ${backupSettingTitles[section]}. Verified memory slots: ${patches.length}. Verified settings sections: ${index}. Inspect the amp before retrying. ${reason}`,
            { cause: error },
          )
        }
        onSettings?.(section)
      }
    })
  }

  capturePatch(slot?: number) {
    return this.enqueue(async () => {
      if (slot !== undefined && !this.model.memorySlots.includes(slot)) {
        throw new Error('Select a stored channel on this Katana.')
      }
      if (slot !== undefined) return this.readPatchImage(slot)
      return this.readCurrentPatch()
    })
  }

  private async readCurrentPatch(expectedSlot?: number) {
    const active = await this.readChannel()
    if (expectedSlot !== undefined && active !== expectedSlot) {
      throw new Error('The amp changed channels. Open Write to amp again from the sound you want to save.')
    }
    const first = await this.readPatchImage()
    const current = await this.readPatchImage()
    await this.requireChannel(active)
    if (this.patchLayout.some(({ key }) => first[key]!.some((byte, index) => byte !== current[key]![index]))) {
      throw new Error('The current patch changed during capture. Leave the amp controls steady and try again.')
    }
    return current
  }

  async writeCurrentPatch(sourceSlot: number, slot: number, name: string, expectedName: string) {
    if (!this.model.memorySlots.includes(slot)) throw new Error('Select a stored channel on this Katana.')
    const PatchName = patchNameBytes(name)
    return this.enqueue(async () => {
      const image = await this.readCurrentPatch(sourceSlot)
      return this.writeStoredPatch(slot, { ...image, PatchName }, expectedName)
    })
  }

  async writeMemory(slot: number, image: PatchImage, expectedName: string) {
    if (!this.model.memorySlots.includes(slot)) throw new Error('Select a stored channel on this Katana.')
    return this.enqueue(() => this.writeStoredPatch(slot, image, expectedName))
  }

  async renameMemory(slot: number, name: string, expectedName: string) {
    if (!this.model.memorySlots.includes(slot)) throw new Error('Select a stored channel on this Katana.')
    const bytes = patchNameBytes(name)
    return this.enqueue(async () => {
      const address = this.patchImageAddress(0, slot)
      const current = await this.read(address, bytes.length)
      if ((decodePatchName(current) || channels[slot]) !== expectedName) {
        throw new Error('The destination changed on the amp. Reload its name before renaming.')
      }
      if (current.every((byte, index) => byte === bytes[index])) return name
      await this.sendParameter(address, bytes)
      const verified = await this.read(address, bytes.length)
      if (verified.some((byte, index) => byte !== bytes[index])) {
        throw new Error('The amp returned a different patch name.')
      }
      return decodePatchName(verified)
    })
  }

  previewPatch(image: PatchImage, expectedSlot: number) {
    return this.enqueue(async () => {
      if (!isPatchImage(image)) throw new Error('Choose a valid MkII patch.')
      await this.requireChannel(expectedSlot)
      const current = await this.readPatchImage()
      try {
        await this.writePatchImage(image, current, undefined, () => this.requireChannel(expectedSlot))
        return await this.readSnapshot()
      } catch (error) {
        throw new Error('The preview did not finish. Refresh the current patch to see which changes took effect.', {
          cause: error,
        })
      }
    })
  }

  private async writeStoredPatch(slot: number, image: PatchImage, expectedName: string) {
    if (!hasSlot(this.model, slot) || !isPatchImage(image)) {
      throw new Error('Select a valid MkII patch and a destination on this Katana.')
    }
    const current = await this.readPatchImage(slot)
    const name = slot === 0 ? channels[slot] : patchImageName(current) || channels[slot]
    if (name !== expectedName) {
      throw new Error('The destination changed on the amp. Reload its name before writing.')
    }
    try {
      return await this.writePatchImage(image, current, slot)
    } catch (error) {
      if (error instanceof EditRejectedError) throw error
      throw new Error('The amp write may be incomplete. Capture and inspect the destination before writing again.', {
        cause: error,
      })
    }
  }

  private patchImageAddress(base: number, slot?: number): Address {
    if (this.gen3) return gen3PatchAddress(base, slot)
    const temporary = patchAddress(base)
    return slot === undefined ? temporary : [0x10, slot, temporary[2], temporary[3]]
  }

  private async writePatchImage(image: PatchImage, current: PatchImage, slot?: number, guard?: () => Promise<void>) {
    if (this.gen3 && image.Gen3Patch) return this.writeGen3Patch(image.Gen3Patch, image.PatchName, slot, guard)
    const [name, ...regions] = this.patchLayout
    // Keep the target's existing values for regions omitted by older files.
    const changes = [...regions, name].map((region) => ({
      ...region,
      bytes: [...(image[region.key] ?? current[region.key]!)],
    }))
    const differs = (base: number, bytes: ArrayLike<number>, expected: ArrayLike<number>) =>
      Array.from(bytes).some((byte, index) => byte !== expected[index] && this.storesPatchByte(base + index))
    if (
      this.model.family === 'mk1' &&
      changes.some(({ base, bytes }) =>
        bytes.some(
          (byte, index) => this.storesPatchByte(base + index) && mk1DeviceValue(base + index, byte) === undefined,
        ),
      )
    )
      throw new EditRejectedError(mk1UnsupportedMessage)
    if (
      this.gen3 &&
      changes.some(({ base, bytes }) => bytes.some((byte, index) => !gen3SupportsImageValue(base + index, byte)))
    )
      throw new EditRejectedError(gen3UnsupportedMessage)
    // Write the name last so a partial write cannot appear under the new name.
    for (const { key, base, size, bytes: desired } of changes) {
      for (let start = 0; start < size; start += patchWriteChunkSize) {
        const bytes = desired.slice(start, start + patchWriteChunkSize)
        if (!differs(base + start, bytes, current[key]!.slice(start))) continue
        if (guard) await guard()
        await this.sendPatch(base + start, bytes, slot)
        const readback = await this.patchBytes(base + start, bytes.length, slot)
        if (differs(base + start, readback, bytes)) throw new Error('The patch returned different data.')
      }
    }
    if (guard) await guard()
    const verified = await this.readPatchImage(slot)
    if (changes.some(({ key, base, bytes }) => differs(base, verified[key]!, bytes))) {
      throw new Error('The patch changed during readback.')
    }
    if (guard) await guard()
    return verified
  }

  private async readPatchImage(slot?: number) {
    if (this.gen3) return this.readGen3PatchImage(slot)
    const read = await this.patchReader(slot)
    const image = {} as PatchImage
    for (const { key, base, size } of this.patchLayout) {
      image[key] = Array.from(await read(base, size))
    }
    return image
  }

  /** Every stored Gen 3 block, so a captured tone keeps all three colors. */
  private async readGen3Device(slot?: number) {
    const device = slot === undefined ? this.gen3Live : new Uint8Array(gen3PatchLength)
    for (const [from, to] of gen3StoredRanges) {
      device.set(await this.read(gen3PatchAddress(from, slot), to - from), from)
    }
    return device
  }

  private async readGen3PatchImage(slot?: number) {
    const device = await this.readGen3Device(slot)
    const translated = gen3Image(device)
    const image = { Gen3Patch: gen3PackPatch(device) } as PatchImage
    for (const { key, base, size } of this.patchLayout) image[key] = Array.from(translated.subarray(base, base + size))
    return image
  }

  /** Writes a tone captured from a Gen 3 block by block. Its name comes from the MkII name so renames apply. */
  private async writeGen3Patch(packed: number[], name: number[], slot?: number, guard?: () => Promise<void>) {
    const desired = gen3UnpackPatch(packed)
    desired.set(name, 0)
    const current = await this.readGen3Device(slot)
    // Write the name last so a partial write cannot appear under the new name.
    const [nameRange, ...ranges] = gen3StoredRanges
    for (const [from, to] of [...ranges, nameRange]) {
      for (let start = from; start < to; start += patchWriteChunkSize) {
        const end = Math.min(to, start + patchWriteChunkSize)
        const bytes = Array.from(desired.subarray(start, end))
        if (bytes.every((byte, index) => byte === current[start + index])) continue
        if (guard) await guard()
        await this.sendParameter(gen3PatchAddress(start, slot), bytes)
        const readback = await this.read(gen3PatchAddress(start, slot), bytes.length)
        if (readback.some((byte, index) => byte !== bytes[index])) throw new Error('The patch returned different data.')
      }
    }
    if (guard) await guard()
    const verified = await this.readGen3PatchImage(slot)
    const expected = gen3PackPatch(desired)
    if (verified.Gen3Patch!.some((byte, index) => byte !== expected[index])) {
      throw new Error('The patch changed during readback.')
    }
    if (guard) await guard()
    return verified
  }

  snapshot() {
    return this.enqueue(() => this.readSnapshot())
  }

  refreshBlocks(expected: Snapshot, blocks: readonly LiveBlock[]) {
    return this.enqueue(async () => {
      const slot = await this.readChannel()
      if (slot !== expected.slot) return this.readSnapshot(slot)
      const patch = { ...expected.patch }
      for (const block of blocks) patch[block] = await this.readBlock(block)
      const currentSlot = await this.readChannel()
      const modelChanged = blocks.some((block) => {
        const offset = modelOffset(block)
        return offset !== undefined && patch[block][offset] !== expected.patch[block][offset]
      })
      return currentSlot === slot && !modelChanged ? { ...expected, patch } : this.readSnapshot(currentSlot)
    })
  }

  private async readSnapshot(
    confirmedSlot?: number,
    nameTimeoutMs?: number,
    streamed?: PatchBuffer,
  ): Promise<Snapshot> {
    const slot = confirmedSlot ?? (await this.readChannel())
    // A pushed patch already started when the amp echoed the switch.
    if (!streamed) this.onSnapshotStart?.()
    const read = await this.patchReader(undefined, nameTimeoutMs, streamed)
    const nameBytes = await read(0, 16)
    const name = decodePatchName(nameBytes)
    const patch = {} as Patch
    for (const block of liveBlocks) patch[block] = await this.readBlock(block, read)
    // After a push the echo already confirmed the slot, and the amp ignores reads for a moment.
    // A later channel change arrives as its own echo.
    if (streamed) this.quietUntil = performance.now() + recallSettleMs
    else await this.requireChannel(slot)
    return { slot, name: name || channels[slot], nameBytes, channel: channels[slot], patch }
  }

  /** `knownSlot` is the slot the caller last read from the amp; when it differs from `slot`, the pre-switch read is skipped. */
  recall(slot: number, knownSlot?: number) {
    return this.enqueue(() => this.recallChannel(slot, knownSlot))
  }

  private async recallChannel(slot: number, knownSlot?: number) {
    if (!hasSlot(this.model, slot)) throw new RangeError('Unknown Katana slot.')
    const started = performance.now()
    // Rewriting the active slot reloads it and drops unsaved edits, so only skip the check when the caller knows better.
    if (knownSlot === undefined || knownSlot === slot) {
      if ((await this.readChannel()) === slot) return this.readSnapshot(slot)
    }

    // Tone Studio's channel menu writes the fixed slot to PATCH NUM on every model, including the gaps on the 50.
    const stream = this.collectRecallStream(slot)
    this.output.send(
      this.gen3 ? this.dataSet(gen3PatchSelect, [0, slot]) : this.dataSet(this.channelAddress, pack7(slot, 2)),
    )
    const sent = performance.now()
    let { confirmedAt, patch } = await stream
    if (confirmedAt !== undefined) {
      try {
        const snapshot = await this.readSnapshot(slot, undefined, this.model.family === 'mkii' ? patch : undefined)
        logRecallTiming(slot, started, sent, confirmedAt, 0)
        return snapshot
      } catch (error) {
        if (!(error instanceof KatanaReplyTimeout)) throw error
      }
    }

    // Without the amp's echo, poll the channel. The amp ignores reads until it finishes pushing the patch.
    const retryUntil = sent + 1800
    let attempts = 0
    for (; attempts < 8 && performance.now() < retryUntil; attempts++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 50))
      try {
        if ((await this.readChannel(150)) !== slot) continue
        // The first name request can be lost during the recall stream. Retry it promptly,
        // then use the normal timeout on subsequent attempts.
        const nameTimeoutMs = confirmedAt === undefined ? 250 : undefined
        confirmedAt ??= performance.now()
        const snapshot = await this.readSnapshot(slot, nameTimeoutMs)
        logRecallTiming(slot, started, sent, confirmedAt, attempts + 1)
        return snapshot
      } catch (error) {
        if (!(error instanceof KatanaReplyTimeout)) throw error
      }
    }
    logRecallTiming(slot, started, sent, confirmedAt, attempts)
    if (confirmedAt !== undefined)
      throw new Error('The Katana switched channels, but the patch could not be read. Select Refresh patch.')
    throw new Error('The Katana did not confirm the channel change. Select Refresh patch and try again.')
  }

  /** Collects the PATCH NUM echo and the patch the amp pushes after a switch, as Tone Studio applies them. */
  private collectRecallStream(slot: number) {
    if (this.closed || this.pending) throw new Error('The MIDI connection is unavailable.')
    const patch = emptyPatchBuffer()
    const complete = () => patchReadRanges.every(([from, to]) => patch.received.subarray(from, to).every(Boolean))
    return new Promise<{ confirmedAt?: number; patch: PatchBuffer }>((resolve) => {
      let confirmedAt: number | undefined
      let timer: ReturnType<typeof setTimeout>
      const settle = () => {
        clearTimeout(timer)
        this.pending = undefined
        resolve({ confirmedAt, patch })
      }
      const wait = (ms: number) => {
        clearTimeout(timer)
        timer = setTimeout(settle, ms)
      }
      wait(recallEchoTimeoutMs)
      this.pending = {
        reject: settle,
        receive: (message) => {
          const echo = this.parse(message, this.channelAddress, 2)
          if (echo) {
            if ((this.gen3 ? echo[0] * 16 + echo[1] : unpack7(echo)) !== slot) return false
            if (confirmedAt === undefined) this.onSnapshotStart?.()
            confirmedAt ??= performance.now()
            wait(replyGapMs)
            return true
          }
          if (confirmedAt === undefined) return false
          if (this.gen3) {
            // The snapshot reads the Gen 3 patch afterwards, so its push only needs to finish.
            const { address, size } = messageAddress(message, this.modelId)
            if (gen3TemporaryOffset(address) === undefined) return false
            gen3Log.debug(`recall push: ${size} bytes at ${hexAddress(address)}`)
            wait(replyGapMs)
            return true
          }
          const range = patchReadRanges.find(([from, to]) =>
            inRange(message, this.patchImageAddress(from), to - from, this.modelId),
          )
          if (!range) return false
          const [from, to] = range
          const parsed = this.parseAny(message)
          if (!parsed) return false
          const { address: at, data } = parsed
          const offset = at[2] * 128 + at[3]
          const length = data.length
          // Smaller messages inside the range are edits made on the amp, not part of the push.
          if ((length !== replyChunkSize && offset + length !== to) || offset < from) return false
          patch.bytes.set(data, offset)
          patch.received.fill(1, offset, offset + length)
          if (complete()) settle()
          else wait(replyGapMs)
          return true
        },
      }
    })
  }

  setBlockEnabled(block: BypassBlock, enabled: boolean, expected: Snapshot) {
    return this.enqueue(() => this.writeBlockEnabled(block, enabled, expected))
  }

  private async writeBlockEnabled(block: BypassBlock, enabled: boolean, expected: Snapshot): Promise<Snapshot> {
    if (!supportsPatchField(this.model, block, bypassOffset)) {
      throw new EditRejectedError(
        block === 'loop' ? 'This Katana does not have an effects loop.' : 'Solo Delay requires a Katana-Artist MkII.',
      )
    }
    const {
      base,
      fields: [field],
    } = regions[block]
    const value = Number(enabled)
    const bytes = parameterBytes(field, value)
    await this.requireChannel(expected.slot)
    const [current] = await this.patchBytes(base + bypassOffset, 1)
    if (current !== expected.patch[block][bypassOffset]) {
      throw new Error('The block changed on the amp. Read the patch again.')
    }
    await this.writePatchParameter(base + bypassOffset, field, bytes, value, expected.slot)
    await this.requireChannel(expected.slot)
    const updated = expected.patch[block].slice()
    updated[bypassOffset] = value
    return { ...expected, patch: { ...expected.patch, [block]: updated } }
  }

  apply(block: LiveBlock, draft: Record<number, number>, expected: Snapshot) {
    return this.enqueue(() => this.writePatch(block, draft, expected))
  }

  applyControl(block: LiveBlock, offset: number, value: number, expected: Snapshot) {
    return this.enqueue(() =>
      this.writePatch(block, { [offset]: value }, expected, controlNeedsFullPatch(block, offset)),
    )
  }

  private async writePatch(block: LiveBlock, draft: Record<number, number>, expected: Snapshot, fullReadback = true) {
    const base = regions[block].base
    const previous = expected.patch[block]
    const fields = modelParameters(this.model, block, previous)
    const edits = parameterEdits(fields, draft, previous)

    const typeOffset = modelOffset(block)
    if (typeOffset !== undefined && edits.length > 1 && edits.some(({ field }) => field.offset === typeOffset)) {
      throw new EditRejectedError('Apply the effect type before changing its parameters.')
    }
    if (
      block === 'assignments' &&
      edits.some(({ field }) => {
        const selector = expressionRangeAssignment(field.offset)
        return selector !== undefined && edits.some(({ field: other }) => other.offset === selector)
      })
    )
      throw new EditRejectedError('Apply the pedal parameter before adjusting its heel and toe values.')

    if (!edits.length && !fullReadback) return expected

    let sent = 0
    try {
      for (const { field, value, bytes } of edits) {
        await this.requireChannel(expected.slot)
        const current = await this.readBlock(block)
        const assignment = block === 'assignments' ? expressionRangeAssignment(field.offset) : undefined
        if (
          (typeOffset !== undefined && current[typeOffset] !== previous[typeOffset]) ||
          (assignment !== undefined && current[assignment] !== previous[assignment]) ||
          parameterValue(current, field) !== parameterValue(previous, field)
        ) {
          throw new Error('The patch changed on the amp. Read the patch again.')
        }
        sent++
        await this.writePatchParameter(base + field.offset, field, bytes, value, expected.slot)
      }
      if (!fullReadback) {
        const updated = await this.readBlock(block)
        await this.requireChannel(expected.slot)
        if (
          (typeOffset !== undefined && updated[typeOffset] !== previous[typeOffset]) ||
          edits.some(({ field, value }) => parameterValue(updated, field) !== value)
        ) {
          throw new Error('The amp settings changed during verification.')
        }
        return { ...expected, patch: { ...expected.patch, [block]: updated } }
      }
      const verified = await this.readSnapshot()
      if (
        verified.slot !== expected.slot ||
        edits.some(({ field, value }) => parameterValue(verified.patch[block], field) !== value)
      ) {
        throw new Error('The amp settings changed during verification.')
      }
      return verified
    } catch (error) {
      if (sent === 0) throw error
      const message = errorMessage(error, 'The amp did not confirm the edit.')
      throw new Error(`${message} Read the current patch to see which changes took effect.`, { cause: error })
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.access.removeEventListener('statechange', this.onStateChange)
    this.input.removeEventListener('midimessage', this.onMessage)
    this.pending?.reject(new Error('The Katana disconnected.'))
    try {
      if (this.editorEnabled && this.output.state === 'connected') {
        this.output.send(this.dataSet(editorMode, [0]))
      }
    } catch {
      // The output can disappear between the state check and send. Closing must still finish.
    } finally {
      void this.input.close().catch(() => {})
      void this.output.close().catch(() => {})
    }
  }
}
