// Katana Gen 3 support. The editor works in MkII patch layout, so this module translates between
// MkII patch offsets and Gen 3 patch offsets. Gen 3 keeps a parameter block per effect color, so
// most effect offsets follow the colors selected in the patch.
import { expressionInputs, expressionRanges } from './assignments.ts'
import { oneOf, restrictField, valueOptions } from './fields.ts'
import type { LiveBlock, Parameter } from './mkii.ts'
import { mkiiDefaultBytes } from './original-katana-layout.ts'
import { gafcPatchLayout, gen3PatchSize, patchImageLayout, patchImageLength, soloDelayLayout } from './patch-image.ts'
import type { PatchImage, PatchImageRegion } from './patch-image.ts'
import type { Address } from './sysex.ts'

// Gen 3 patch blocks start every 256 bytes (0x200 in address form).
const blockSize = 256
export const gen3PatchLength = 80 * blockSize
const colorOffset = 2 * blockSize
const ampOffset = 3 * blockSize
const contourKnobOffset = 32 * blockSize

/** COLOR bytes: booster, mod, fx, delay, reverb. Delay 2 follows the reverb color. */
export type Gen3Colors = readonly number[]

// [MkII offset, Gen 3 offset, length, color selector]. With a selector, the Gen 3 offset is for
// the first color and moves one block per color. Offsets missing here have no Gen 3 parameter.
// prettier-ignore
const runs: readonly (readonly [number, number, number, number?])[] = [
  [0, 0, 16], [16, 1024, 1], [17, 1280, 8, 0], [34, 768, 1], [36, 770, 4], [40, 769, 1], [64, 9729, 2],
  [66, 10240, 11], [77, 10752, 11], [96, 9985, 2], [98, 10496, 11], [109, 11008, 11], [128, 1025, 1],
  [129, 2048, 1, 1], [130, 3584, 76, 1], [206, 3660, 1, 1], [208, 3664, 4, 1], [212, 3668, 1, 1], [214, 3672, 5, 1],
  [219, 3677, 1, 1], [221, 3681, 2, 1], [223, 3683, 1, 1], [225, 3687, 46, 1], [272, 3733, 7, 1], [281, 3740, 1, 1],
  [284, 3741, 12, 1], [298, 3753, 26, 1], [325, 3779, 15, 1], [340, 3794, 1, 1], [342, 3798, 11, 1], [384, 1026, 1],
  [385, 2816, 1, 2], [386, 4352, 76, 2], [462, 4428, 1, 2], [464, 4432, 4, 2], [468, 4436, 1, 2], [470, 4440, 5, 2],
  [475, 4445, 1, 2], [477, 4449, 2, 2], [479, 4451, 1, 2], [481, 4455, 46, 2], [528, 4501, 7, 2], [537, 4508, 1, 2],
  [540, 4509, 12, 2], [554, 4521, 26, 2], [581, 4547, 15, 2], [596, 4562, 1, 2], [598, 4566, 11, 2], [640, 1027, 1],
  [641, 5120, 1, 3], [642, 5121, 1, 3], [644, 5125, 5, 3], [659, 5130, 7, 3], [672, 1028, 1], [673, 5888, 1, 4],
  [674, 5889, 1, 4], [676, 5893, 5, 4], [691, 5898, 7, 4], [704, 1029, 1], [705, 6656, 1, 4], [706, 6658, 1, 4],
  [707, 6659, 1, 4], [709, 6663, 5, 4], [715, 6668, 1, 4], [720, 9217, 2], [722, 9472, 15], [738, 11520, 1],
  [739, 11522, 3], [742, 11264, 3], [753, 258, 1], [788, 7424, 2], [793, 9984, 1], [800, 256, 1], [801, 11521, 1],
  [802, 9728, 1], [803, 9216, 1], [804, 1280, 1], [805, 1536, 1], [806, 1792, 1], [807, 2048, 1], [808, 2304, 1],
  [809, 2560, 1], [810, 2816, 1], [811, 3072, 1], [812, 3328, 1], [813, 5120, 1], [814, 5376, 1], [815, 5632, 1],
  [816, 6656, 1], [817, 6912, 1], [818, 7168, 1], [819, 5888, 1], [820, 6144, 1], [821, 6400, 1], [822, 6657, 1],
  [823, 6913, 1], [824, 7169, 1], [825, 512, 5], [835, 257, 1], [1936, 7680, 10], [1946, 7936, 2], [1948, 7938, 1],
  [1950, 7942, 8], [1968, 8448, 2], [1976, 8704, 2], [1984, 8960, 2],
]

// MkII stores these 14-bit values in two 7-bit bytes; Gen 3 uses four 4-bit bytes.
const wideOffsets = new Set([206, 212, 219, 223, 340, 462, 468, 475, 479, 596, 642, 674, 707, 1948])

// Patch assignments. MkII offsets are within the assignments region at 830.
const assignmentBase = 830
// [MkII offset, Gen 3 block] for one-byte functions; the GA-FC switch blocks hold three each.
const assignmentFunctions = [
  [0, 47],
  [1, 54],
  [2, 62],
  [1090, 70],
  [1091, 55],
  [1092, 63],
  [1093, 71],
] as const
const assignmentSwitches = [
  [3, 52 * blockSize, 2],
  [1094, 52 * blockSize + 2, 1],
  [1095, 53 * blockSize, 3],
  [1098, 51 * blockSize, 2],
] as const
const panelKnobs = { image: 66, block: 46 }
// Expression pedal, GA-FC EXP 1–3, then Expand EXP 1–3: [parameter, heel, toe] blocks.
const expressionBlocks = [
  [48, 49, 50],
  [56, 58, 60],
  [64, 66, 68],
  [72, 74, 76],
  [57, 59, 61],
  [65, 67, 69],
  [73, 75, 77],
] as const
// Where each effect's heel or toe value sits in its Gen 3 block. Wide values take four bytes.
const expressionLimitOffsets = expressionRanges.map((_, effect) => {
  if (effect < 3) return [0, 1, 5][effect]
  if (effect <= 25) return 9 + effect - 3
  if (effect === 26) return 35
  if (effect <= 30) return 39 + effect - 27
  return [43, 47, 48][effect - 31]
})

// Gen 3 orders each effect's assignable parameters differently. Indexed by Gen 3 value: MkII value.
// Matched by parameter name from each Tone Studio's assignment lists.
// prettier-ignore
const assignmentParameters: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 5, 6, 7, 3, 4], [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 5],
  [0, 1, 2, 3, 4, 6, 5, 7], [0, 1, 2, 3, 4, 6, 5, 7], [0, 1, 2, 3], [0, 1, 2, 3, 4], [0, 1, 2, 3], [0, 1, 2, 3],
  [0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5],
  [0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 3, 1, 2, 4], [0, 1, 2, 3, 4], [0, 1, 2, 6, 3, 4, 5],
  [0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2], [0, 1, 6, 7, 2, 8, 3, 9, 10, 4, 5], [0, 1, 7, 5, 6, 2, 9, 8, 3, 4],
  [0, 1, 2, 4, 5, 3], [0, 1], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3],
  [0, 1, 2, 3, 4],
]
// Gen 3 lists Pedal FX third; MkII lists it last.
const pedalFunctions = [0, 1, 9, 2, 3, 4, 6, 5, 7, 8]

const assignmentRuns: (readonly [number, number, number])[] = [
  ...assignmentFunctions.map(([image, block]) => [assignmentBase + image, block * blockSize, 1] as const),
  ...assignmentSwitches.map(([image, device, length]) => [assignmentBase + image, device, length] as const),
  [assignmentBase + panelKnobs.image, panelKnobs.block * blockSize, assignmentParameters.length],
]
const assignmentTables = new Map<number, readonly number[]>([
  ...assignmentFunctions.map(([image]) => [assignmentBase + image, pedalFunctions] as const),
  ...assignmentParameters.map((table, effect) => [assignmentBase + panelKnobs.image + effect, table] as const),
])
expressionInputs.forEach((input, index) => {
  const [parameters, heel, toe] = expressionBlocks[index]
  assignmentRuns.push([assignmentBase + input.parameter, parameters * blockSize, assignmentParameters.length])
  assignmentParameters.forEach((table, effect) =>
    assignmentTables.set(assignmentBase + input.parameter + effect, table),
  )
  expressionRanges.forEach((range, effect) => {
    const image = assignmentBase + input.limits + range.min
    for (const [at, block] of [
      [image, heel],
      [image + range.width, toe],
    ]) {
      assignmentRuns.push([at, block * blockSize + expressionLimitOffsets[effect], 1])
      if (range.width === 2) wideOffsets.add(at)
    }
  })
})

// Gen 3 type numbers, indexed by Gen 3 value, as the matching MkII type numbers.
const boostTypes = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]
const effectTypes = [
  0, 1, 2, 3, 4, 6, 7, 9, 10, 12, 14, 15, 16, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29, 31, 35, 36, 37, 38, 39, 40,
]
const delayTypes = [0, 1, 2, 7, 8, 6, 9, 10]
const reverbTypes = [4, 1, 2, 5, 6]
const ampTypes = [1, 8, 11, 24, 23]
const ampVariations = [28, 29, 30, 31, 32]
const typeTables: ReadonlyMap<number, readonly number[]> = new Map([
  ...[17, 804, 805, 806].map((offset) => [offset, boostTypes] as const),
  ...[129, 385, 807, 808, 809, 810, 811, 812].map((offset) => [offset, effectTypes] as const),
  ...[641, 673, 813, 814, 815, 819, 820, 821].map((offset) => [offset, delayTypes] as const),
  ...[705, 816, 817, 818].map((offset) => [offset, reverbTypes] as const),
  ...assignmentTables,
])

// Values with no MkII counterpart. They sit in MkII amp bytes the MkII leaves unused.
export const gen3AmpOffsets = { type: 0, resonance: 2, powerAmpVariation: 9 } as const
const ampTypeImage = 33
const ampGainImage = 34
const maxAmpGain = 100
const contourSwitchImage = 790
const contourSelectImage = 791
const colorSelectorImage = 825
const composite = new Map<number, number[]>([
  [ampTypeImage, [ampOffset + 7, ampOffset + 9]],
  [0x21 + gen3AmpOffsets.resonance, [ampOffset + 8]],
  [0x21 + gen3AmpOffsets.powerAmpVariation, [ampOffset + 6]],
  [contourSwitchImage, [contourKnobOffset]],
  [contourSelectImage, [contourKnobOffset]],
])

interface Link {
  image: number
  device: number
  selector?: number
}
const links = new Map<number, Link>()
for (const [image, device, length, selector] of [...runs, ...assignmentRuns]) {
  for (let index = 0; index < length; index++) {
    links.set(image + index, { image: image + index, device: device + index, selector })
  }
}

function deviceOffset(link: Link, colors: Gen3Colors) {
  return link.selector === undefined ? link.device : link.device + (colors[link.selector] ?? 0) * blockSize
}

// Bytes each stored Gen 3 block holds, by block. The two read-only knob blocks after them are left out.
// prettier-ignore
const storedBlockSizes = [
  16, 3, 5, 10, 6, 8, 8, 8, 1, 1, 1, 1, 1, 1, 225, 225, 225, 225, 225, 225, 17, 17, 17, 17, 17, 17, 13, 13, 13, 2, 10,
  14, 1, 2, 2, 2, 3, 15, 3, 3, 11, 11, 11, 11, 3, 5, 34, 1, 34, 49, 49, 2, 3, 3, 1, 1, 34, 34, 49, 49, 49, 49, 1, 1,
  34, 34, 49, 49, 49, 49, 1, 1, 34, 34, 49, 49, 49, 49,
]
/** Gen 3 ranges a stored tone keeps, one per block, in address order. */
export const gen3StoredRanges = storedBlockSizes.map(
  (size, block) => [block * blockSize, block * blockSize + size] as const,
)
if (storedBlockSizes.reduce((total, size) => total + size, 0) !== gen3PatchSize) {
  throw new Error('Gen 3 stored block sizes do not match the patch image size.')
}

const numbered = (name: string, count: number) => Array.from({ length: count }, (_, index) => `${name}(${index + 1})`)
const gafcPedalBlocks = (pedal: number) =>
  ['FUNC', 'DETAIL', 'MIN', 'MAX'].flatMap((part) => numbered(`ASSIGN_GAFCEXPPDL${pedal}_${part}`, 2))
/** Tone Studio's names for the stored blocks, in address order. */
export const gen3BlockNames = [
  'COM',
  'OTHER',
  'COLOR',
  'AMP',
  'SW',
  ...numbered('BOOSTER', 3),
  ...numbered('FX', 6),
  ...numbered('FX_DETAIL', 6),
  ...numbered('DELAY', 6),
  ...numbered('REVERB', 3),
  'SOLO_COM',
  'SOLO_EQ',
  'SOLO_DELAY',
  'CONTOUR_COM',
  ...numbered('CONTOUR', 3),
  'PEDALFX_COM',
  'PEDALFX',
  ...numbered('EQ_EACH', 2),
  ...numbered('EQ_PEQ', 2),
  ...numbered('EQ_GE10', 2),
  'NS',
  'SENDRETURN',
  'ASSIGN_KNOBS',
  'ASSIGN_EXPPDL_FUNC',
  'ASSIGN_EXPPDL_DETAIL',
  'ASSIGN_EXPPDL_MIN',
  'ASSIGN_EXPPDL_MAX',
  'ASSIGN_FS',
  ...numbered('ASSIGN_GAFCFS', 2),
  ...[1, 2, 3].flatMap(gafcPedalBlocks),
]
if (gen3BlockNames.length !== storedBlockSizes.length)
  throw new Error('Gen 3 block names do not match the block sizes.')

/** The stored blocks of a Gen 3 patch, packed for a patch image. */
export function gen3PackPatch(device: Uint8Array) {
  return gen3StoredRanges.flatMap(([from, to]) => Array.from(device.subarray(from, to)))
}

/** Gen 3 patch bytes from a packed patch image block. */
export function gen3UnpackPatch(packed: readonly number[]) {
  const device = new Uint8Array(gen3PatchLength)
  let at = 0
  for (const [from, to] of gen3StoredRanges) {
    device.set(packed.slice(at, at + to - from), from)
    at += to - from
  }
  return device
}

const toneLayout = [...patchImageLayout, ...gafcPatchLayout, soloDelayLayout]

/** A patch image from Gen 3 patch bytes, keeping every Gen 3 block alongside the MkII translation. */
export function gen3PatchImage(device: Uint8Array): PatchImage {
  const translated = gen3Image(device)
  const image = { Gen3Patch: gen3PackPatch(device) } as PatchImage
  for (const { key, base, size } of toneLayout) image[key] = Array.from(translated.subarray(base, base + size))
  return image
}

export function gen3Colors(device: Uint8Array): Gen3Colors {
  return Array.from(device.subarray(colorOffset, colorOffset + 5))
}

/** Whether the Gen 3 stores this MkII patch byte. */
export function gen3StoresImageByte(image: number) {
  return links.has(image) || composite.has(image) || wideOffsets.has(image - 1)
}

/** Gen 3 offsets holding the MkII bytes in `[start, end)` for these colors. */
function deviceOffsets(start: number, end: number, colors: Gen3Colors) {
  const offsets = new Set<number>()
  for (let image = start; image < end; image++) {
    for (const offset of composite.get(image) ?? []) offsets.add(offset)
    const link = links.get(image)
    if (!link) continue
    const device = deviceOffset(link, colors)
    for (let index = 0; index < (wideOffsets.has(image) ? 4 : 1); index++) offsets.add(device + index)
  }
  return offsets
}

/**
 * Gen 3 ranges to read for the MkII bytes in `[start, end)`, one range per touched block.
 * COLOR is always first because the other offsets depend on it.
 */
export function gen3ReadRanges(start: number, end: number, colors: Gen3Colors) {
  const byBlock = new Map<number, [number, number]>()
  for (const offset of deviceOffsets(start, end, colors)) {
    const block = Math.floor(offset / blockSize)
    const range = byBlock.get(block)
    if (range) byBlock.set(block, [Math.min(range[0], offset), Math.max(range[1], offset + 1)])
    else byBlock.set(block, [offset, offset + 1])
  }
  return [...byBlock.values()].sort(([first], [second]) => first - second)
}

export const gen3ColorRange = [colorOffset, colorOffset + 5] as const

function nibbles(value: number) {
  return [(value >> 12) & 15, (value >> 8) & 15, (value >> 4) & 15, value & 15]
}

function fromNibbles(bytes: ArrayLike<number>) {
  return ((bytes[0] & 15) << 12) | ((bytes[1] & 15) << 8) | ((bytes[2] & 15) << 4) | (bytes[3] & 15)
}

// Bytes the Gen 3 lacks keep MkII defaults, so captured tones still load on a MkII.
const defaultImage = new Uint8Array(patchImageLength)
for (const { key, base } of patchImageLayout) defaultImage.set(mkiiDefaultBytes(key), base)

/** A MkII patch image from Gen 3 patch bytes at Gen 3 offset 0. Only bytes read are meaningful. */
export function gen3Image(device: Uint8Array) {
  const colors = gen3Colors(device)
  const image = defaultImage.slice()
  for (const link of links.values()) {
    const offset = deviceOffset(link, colors)
    if (wideOffsets.has(link.image)) {
      const value = fromNibbles(device.subarray(offset, offset + 4))
      image.set([value >> 7, value & 127], link.image)
    } else {
      const raw = device[offset]
      image[link.image] = typeTables.get(link.image)?.[raw] ?? raw
    }
  }
  const type = device[ampOffset + 7]
  image[ampTypeImage] = (device[ampOffset + 9] ? ampVariations : ampTypes)[type] ?? type
  image[0x21 + gen3AmpOffsets.resonance] = device[ampOffset + 8]
  image[0x21 + gen3AmpOffsets.powerAmpVariation] = device[ampOffset + 6]
  const knob = device[contourKnobOffset]
  image[contourSwitchImage] = Number(knob > 0)
  image[contourSelectImage] = Math.max(knob - 1, 0)
  return image
}

/**
 * Gen 3 writes for MkII bytes at `start`, given current Gen 3 bytes for the touched offsets.
 * Returns `undefined` when a value has no Gen 3 equivalent.
 */
export function gen3Writes(start: number, bytes: readonly number[], device: Uint8Array) {
  const colors = gen3Colors(device)
  const writes: { offset: number; bytes: number[] }[] = []
  const put = (offset: number, values: number[]) => {
    const last = writes.at(-1)
    if (last && last.offset + last.bytes.length === offset) last.bytes.push(...values)
    else writes.push({ offset, bytes: values })
  }
  for (let index = 0; index < bytes.length; index++) {
    const image = start + index
    const value = bytes[index]
    if (image === ampTypeImage) {
      const plain = ampTypes.indexOf(value)
      const variation = ampVariations.indexOf(value)
      if (plain < 0 && variation < 0) return undefined
      put(ampOffset + 7, [Math.max(plain, variation)])
      put(ampOffset + 9, [Number(variation >= 0)])
      continue
    }
    if (image === contourSwitchImage && index + 1 < bytes.length) {
      put(contourKnobOffset, [value ? bytes[index + 1] + 1 : 0])
      index++
      continue
    }
    if (image === contourSwitchImage || image === contourSelectImage) {
      const knob = device[contourKnobOffset]
      if (image === contourSwitchImage) put(contourKnobOffset, [value ? knob || 1 : 0])
      // The Gen 3 has no stored preset while Contour is off.
      else if (knob) put(contourKnobOffset, [value + 1])
      else if (value) return undefined
      continue
    }
    if (image === ampGainImage) {
      put(ampOffset, [Math.min(value, maxAmpGain)])
      continue
    }
    const extra = composite.get(image)
    if (extra) {
      put(extra[0], [value])
      continue
    }
    const link = links.get(image)
    if (!link) continue
    const offset = deviceOffset(link, colors)
    if (wideOffsets.has(image)) {
      put(offset, nibbles(value * 128 + (bytes[index + 1] ?? 0)))
      index++
      continue
    }
    const table = typeTables.get(image)
    const raw = table ? table.indexOf(value) : value
    if (raw < 0) return undefined
    put(offset, [raw])
  }
  return writes
}

/**
 * `current` with a MkII tone's regions applied, or `undefined` when a value has no Gen 3 equivalent.
 * Regions the tone omits keep their current bytes.
 */
export function gen3ApplyImage(current: Uint8Array, image: PatchImage, layout: readonly PatchImageRegion[]) {
  const device = current.slice()
  const apply = (base: number, bytes: readonly number[]) => {
    const writes = gen3Writes(base, bytes, device)
    for (const { offset, bytes: values } of writes ?? []) device.set(values, offset)
    return !!writes
  }
  const { base: routingBase } = patchImageLayout.find(({ key }) => key === 'Patch_2')!
  // Effect offsets follow the color selectors, so those must be in place before anything else is translated.
  if (
    !apply(
      colorSelectorImage,
      image.Patch_2.slice(colorSelectorImage - routingBase, colorSelectorImage - routingBase + 5),
    )
  )
    return undefined
  // The color table and the active effect share a type byte. The active effect goes last because it is what plays.
  const regions = [...layout].sort((a, b) => Number(b.key === 'Patch_2') - Number(a.key === 'Patch_2'))
  return regions.every(({ key, base }) => !image[key] || apply(base, image[key])) ? device : undefined
}

// Gen 3 offset → MkII offsets it holds, per color selection. Amp-side messages arrive often, so this is cached.
const imageOffsetsByColors = new Map<string, Map<number, number[]>>()

function imageOffsetsFor(colors: Gen3Colors) {
  const key = colors.join()
  let index = imageOffsetsByColors.get(key)
  if (index) return index
  index = new Map()
  for (let image = 0; image < patchImageLength; image++) {
    if (!gen3StoresImageByte(image)) continue
    for (const device of deviceOffsets(image, image + 1, colors)) {
      const images = index.get(device)
      if (images) images.push(image)
      else index.set(device, [image])
    }
  }
  imageOffsetsByColors.set(key, index)
  return index
}

/** MkII bytes for data the Gen 3 reported at `offset`, grouped into contiguous image runs. */
export function gen3ImageChanges(offset: number, data: Uint8Array, device: Uint8Array) {
  device.set(data.subarray(0, Math.max(0, device.length - offset)), offset)
  const image = gen3Image(device)
  const index = imageOffsetsFor(gen3Colors(device))
  const touched = new Set<number>()
  for (let at = offset; at < offset + data.length; at++) for (const mapped of index.get(at) ?? []) touched.add(mapped)
  const changes: { offset: number; data: number[] }[] = []
  for (const at of [...touched].sort((a, b) => a - b)) {
    const last = changes.at(-1)
    if (last && last.offset + last.data.length === at) last.data.push(image[at])
    else changes.push({ offset: at, data: [image[at]] })
  }
  return changes
}

/** Gen 3 address of a patch offset. Channel `slot` is stored as PATCH(slot + 1). */
export function gen3PatchAddress(offset: number, slot?: number): Address {
  const linear = 0x20 * 128 ** 3 + (slot === undefined ? 0 : (slot + 1) * 16 * 128 ** 2) + offset
  return [
    Math.floor(linear / 128 ** 3),
    Math.floor(linear / 128 ** 2) % 128,
    Math.floor(linear / 128) % 128,
    linear % 128,
  ]
}

/** Gen 3 patch offset of an address in the temporary patch, if it is one. */
export function gen3TemporaryOffset(address: Address) {
  if (address[0] !== 0x20 || address[1] >= 16) return undefined
  return address[1] * 128 ** 2 + address[2] * 128 + address[3]
}

const gen3AmpTypes = valueOptions([
  [1, 'Acoustic'],
  [8, 'Clean'],
  [11, 'Crunch'],
  [24, 'Lead'],
  [23, 'Brown'],
  [28, 'Acoustic variation'],
  [29, 'Clean variation'],
  [30, 'Crunch variation'],
  [31, 'Lead variation'],
  [32, 'Brown variation'],
])

/** Gen 3 fields with no MkII counterpart. */
export const gen3AmpFields: Parameter[] = [
  { label: 'Resonance', offset: gen3AmpOffsets.resonance, min: 0, max: 100 },
  {
    label: 'Power amp variation',
    offset: gen3AmpOffsets.powerAmpVariation,
    min: 0,
    max: 1,
    options: valueOptions([
      [0, 'Off'],
      [1, 'On'],
    ]),
  },
]

const colorTypeTables: Readonly<Record<number, readonly number[]>> = {
  0: boostTypes,
  3: effectTypes,
  6: effectTypes,
  9: delayTypes,
  12: reverbTypes,
  15: delayTypes,
}

/** The MkII field as the Gen 3 offers it. */
export function gen3Field(block: LiveBlock, field: Parameter): Parameter {
  const { offset } = field
  if (block === 'amp' && offset === 1) return { ...field, max: maxAmpGain }
  if (!field.options) return field
  if (block === 'amp' && offset === 0) return { ...field, max: 32, options: gen3AmpTypes }
  if (block === 'boost' && offset === 1) return restrictField(field, oneOf(boostTypes))
  if ((block === 'mod' || block === 'fx') && offset === 1) return restrictField(field, oneOf(effectTypes))
  if ((block === 'delay1' || block === 'delay2') && offset === 1) return restrictField(field, oneOf(delayTypes))
  if (block === 'reverb' && offset === 1) return restrictField(field, oneOf(reverbTypes), { 2: 'Hall' })
  if (block === 'colors') {
    const table = colorTypeTables[offset - (offset % 3)]
    if (offset < 18 && table) return restrictField(field, oneOf(table), table === reverbTypes ? { 2: 'Hall' } : {})
  }
  return field
}
