import { isDataByte } from './sysex.ts'

// Katana MkII patch regions in linear, seven-bit MIDI address order.
// Panel positions and LED status are transient and are excluded from stored tones.
export const patchImageLayout = [
  { key: 'PatchName', base: 0, size: 16 },
  { key: 'Patch_0', base: 16, size: 72 },
  { key: 'Eq(2)', base: 96, size: 24 },
  { key: 'Fx(1)', base: 128, size: 225 },
  { key: 'Fx(2)', base: 384, size: 225 },
  { key: 'Delay(1)', base: 640, size: 26 },
  { key: 'Delay(2)', base: 672, size: 26 },
  { key: 'Patch_1', base: 704, size: 91 },
  { key: 'Patch_2', base: 800, size: 36 },
  { key: 'KnobAsgn', base: 896, size: 34 },
  { key: 'ExpPedalAsgn', base: 1024, size: 34 },
  { key: 'ExpPedalAsgnMinMax', base: 1072, size: 78 },
  { key: 'GafcExp1Asgn', base: 1152, size: 34 },
  { key: 'GafcExp1AsgnMinMax', base: 1200, size: 78 },
  { key: 'GafcExp2Asgn', base: 1280, size: 34 },
  { key: 'GafcExp2AsgnMinMax', base: 1328, size: 78 },
  { key: 'FsAsgn', base: 1928, size: 2 },
  { key: 'Patch_Mk2V2', base: 1936, size: 10 },
  { key: 'Contour(1)', base: 1968, size: 2 },
  { key: 'Contour(2)', base: 1976, size: 2 },
  { key: 'Contour(3)', base: 1984, size: 2 },
] as const

// These regions were added to Tone Studio in v2.0.1. Older files can omit them.
export const gafcPatchLayout = [
  { key: 'GafcExp3Asgn', base: 1408, size: 34 },
  { key: 'GafcExp3AsgnMinMax', base: 1456, size: 78 },
  { key: 'GafcExExp1Asgn', base: 1536, size: 34 },
  { key: 'GafcExExp1AsgnMinMax', base: 1584, size: 78 },
  { key: 'GafcExExp2Asgn', base: 1664, size: 34 },
  { key: 'GafcExExp2AsgnMinMax', base: 1712, size: 78 },
  { key: 'GafcExExp3Asgn', base: 1792, size: 34 },
  { key: 'GafcExExp3AsgnMinMax', base: 1840, size: 78 },
  { key: 'CtrlAsgn', base: 1920, size: 8 },
] as const
export const soloDelayLayout = { key: 'SoloDelay', base: 1946, size: 12 } as const
export const gafcImageLayout = [...patchImageLayout, ...gafcPatchLayout] as const
export const fullImageLayout = [...gafcImageLayout, soloDelayLayout] as const

// Muramasa's own block: every Gen 3 patch block, packed, so Gen 3 tones keep all three colors.
const gen3PatchKey = 'Gen3Patch' as const
export const gen3PatchSize = 2643

export type PatchRegion = (typeof patchImageLayout)[number]['key']
type GafcPatchRegion = (typeof gafcPatchLayout)[number]['key']
export type PatchImage = Record<PatchRegion, number[]> &
  Partial<Record<GafcPatchRegion | 'SoloDelay' | typeof gen3PatchKey, number[]>>

export interface PatchImageRegion {
  readonly key: Exclude<keyof PatchImage, typeof gen3PatchKey>
  readonly base: number
  readonly size: number
}

function validBytes(bytes: number[] | undefined, size: number) {
  return Array.isArray(bytes) && bytes.length === size && Array.from(bytes).every(isDataByte)
}

export function isPatchImage(value: unknown): value is PatchImage {
  if (!value || typeof value !== 'object') return false
  const image = value as Partial<PatchImage>
  return (
    patchImageLayout.every(({ key, size }) => validBytes(image[key], size)) &&
    [...gafcPatchLayout, soloDelayLayout, { key: gen3PatchKey, size: gen3PatchSize } as const].every(
      ({ key, size }) => !Object.hasOwn(image, key) || validBytes(image[key], size),
    )
  )
}

// oxlint-disable-next-line no-control-regex
const controlCharacters = /[\x00-\x1f\x7f]/g

export function decodePatchName(bytes: Iterable<number>) {
  return String.fromCharCode(...bytes)
    .replace(controlCharacters, '')
    .trim()
}

export function asciiPatchName(text: string, replacement: string) {
  return text.replace(/[^\x20-\x7e]/g, replacement).slice(0, 16)
}

export function patchImageName(image: PatchImage) {
  return decodePatchName(image.PatchName)
}

export function patchNameBytes(name: string) {
  if (!/^[\x20-\x7e]{1,16}$/.test(name) || !name.trim()) {
    throw new Error('Use 1–16 printable ASCII characters for the patch name.')
  }
  return Array.from(name.padEnd(16), (character) => character.charCodeAt(0))
}

export function renamePatchImage(image: PatchImage, name: string): PatchImage {
  return { ...image, PatchName: patchNameBytes(name) }
}

/** Bytes in a patch image: the MkII patch address range every family is translated into. */
export const patchImageLength = 1992

const backupFormat = 'muramasa-katana-mkii-memories'

export function decodeMemoryBackup(text: string): PatchImage[] {
  const message = 'Choose a Muramasa memory backup containing all eight amp memories.'
  let backup: { format?: unknown; version?: unknown; memories?: unknown } | undefined
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error(message)
  }
  if (
    backup?.format !== backupFormat ||
    backup.version !== 1 ||
    !Array.isArray(backup.memories) ||
    backup.memories.length !== 8 ||
    !backup.memories.every(isPatchImage)
  ) {
    throw new Error(message)
  }
  return backup.memories
}
