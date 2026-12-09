import { gen3BlockNames, gen3PatchImage, gen3PatchLength, gen3StoredRanges, gen3UnpackPatch } from './gen3.ts'
import { patchImageName } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'
import { hexByte, isHexByte } from './text.ts'

/** The device name Gen 3 Tone Studio writes in, and requires of, its Live Sets and backups. */
export const gen3FileDevice = 'KATANA Gen3'
export const gen3FileRevision = '0000'

const patchKey = (block: string) => `PATCH%${block}`

export function capturedFromGen3(image: PatchImage) {
  return image.Gen3Patch !== undefined
}

/** A Gen 3 Tone Studio paramSet. Read-only blocks are left out; Tone Studio fills them with defaults. */
export function encodeGen3Patch(image: PatchImage): Record<string, string[]> {
  if (!image.Gen3Patch) throw new Error(`${patchImageName(image) || 'A patch'} was not captured from a Katana Gen 3.`)
  const device = gen3UnpackPatch(image.Gen3Patch)
  device.set(image.PatchName, 0)
  return Object.fromEntries(
    gen3StoredRanges.map(([from, to], block) => [
      patchKey(gen3BlockNames[block]),
      Array.from(device.subarray(from, to), hexByte),
    ]),
  )
}

export function decodeGen3Patch(paramSet: unknown, index: number): PatchImage {
  const params = paramSet && typeof paramSet === 'object' ? (paramSet as Record<string, unknown>) : {}
  const device = new Uint8Array(gen3PatchLength)
  gen3StoredRanges.forEach(([from, to], block) => {
    const bytes = params[patchKey(gen3BlockNames[block])]
    const size = to - from
    if (!Array.isArray(bytes) || bytes.length < size || !bytes.slice(0, size).every(isHexByte)) {
      throw new Error(`Patch ${index + 1} has missing or invalid ${gen3BlockNames[block]} data.`)
    }
    device.set(
      bytes.slice(0, size).map((byte) => Number.parseInt(byte, 16)),
      from,
    )
  })
  return gen3PatchImage(device)
}
