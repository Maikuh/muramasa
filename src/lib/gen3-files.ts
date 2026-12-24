import { gen3BlockNames, gen3PatchImage, gen3PatchLength, gen3StoredRanges, gen3UnpackPatch } from './gen3.ts'
import { patchImageName } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'
import { hexByte, parseHexBytes } from './text.ts'

/** The device name Gen 3 Tone Studio writes in, and requires of, its Live Sets and backups. */
export const gen3FileDevice = 'KATANA Gen3'
export const gen3FileRevision = '0000'
/** Tone Studio writes one model name for every Gen 3. Muramasa keeps the exact model under this key. */
export const exactModelKey = 'muramasaModel'

const patchKey = (block: string) => `PATCH%${block}`

export type TslFormat = 'mkii' | 'gen3'

/** Gen 3 files keep every color, so tones that were all captured from a Gen 3 export in that format. */
export function preferredTslFormat(patches: readonly { image: PatchImage }[]): TslFormat {
  return patches.length && patches.every(({ image }) => image.Gen3Patch) ? 'gen3' : 'mkii'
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
    const size = to - from
    const bytes = parseHexBytes(params[patchKey(gen3BlockNames[block])], size)
    if (bytes?.length !== size) {
      throw new Error(`Patch ${index + 1} has missing or invalid ${gen3BlockNames[block]} data.`)
    }
    device.set(bytes, from)
  })
  return gen3PatchImage(device)
}
