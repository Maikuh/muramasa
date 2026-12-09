// Original Katana (Mk1) support. The editor works in MkII patch layout, so this module
// translates between MkII patch offsets and Mk1 temporary-patch offsets (60 00 xx xx).
import type { LiveBlock, Parameter } from './mkii.ts'
import { mkiiDefaultBytes } from './original-katana-layout.ts'
import { patchImageLayout } from './patch-image.ts'

// [MkII offset, Mk1 offset, length], matched by the parameter IDs both Tone Studios use.
// MkII offsets missing here have no Mk1 parameter.
// prettier-ignore
const runs: readonly (readonly [number, number, number])[] = [
  [0, 0, 16], [16, 48, 9], [33, 81, 2], [36, 84, 6], [43, 91, 2], [64, 176, 1], [65, 2180, 1],
  [66, 177, 11], [77, 2181, 11], [128, 192, 2], [130, 204, 7], [137, 212, 7], [144, 220, 6],
  [150, 227, 5], [155, 233, 6], [161, 240, 11], [172, 252, 11], [183, 270, 5], [188, 276, 3],
  [191, 288, 8], [199, 305, 3], [202, 309, 15], [217, 325, 35], [252, 365, 7], [259, 373, 8],
  [267, 382, 4], [272, 387, 3], [275, 391, 4], [281, 398, 1], [284, 401, 2], [286, 404, 3],
  [289, 415, 5], [294, 421, 2], [298, 425, 1], [299, 427, 4], [303, 432, 8], [311, 441, 10],
  [321, 2064, 3], [325, 2068, 1], [326, 2109, 6], [332, 2152, 14], [346, 2199, 3], [384, 460, 2],
  [386, 472, 7], [393, 480, 7], [400, 488, 6], [406, 495, 5], [411, 501, 6], [417, 508, 11],
  [428, 520, 11], [439, 538, 5], [444, 544, 3], [447, 556, 8], [455, 573, 3], [458, 577, 15],
  [473, 593, 35], [508, 633, 7], [515, 641, 8], [523, 650, 4], [528, 655, 3], [531, 659, 4],
  [537, 666, 1], [540, 669, 2], [542, 672, 3], [545, 683, 5], [550, 689, 2], [554, 693, 1],
  [555, 695, 4], [559, 700, 8], [567, 709, 10], [577, 2079, 3], [581, 2083, 1], [582, 2115, 6],
  [588, 2166, 14], [602, 2202, 3], [640, 736, 9], [659, 755, 2], [661, 2121, 5], [672, 2126, 9],
  [691, 2145, 7], [704, 784, 10], [738, 853, 4], [742, 867, 3], [753, 920, 1], [800, 2304, 1],
  [801, 2327, 2], [804, 2305, 6], [810, 2314, 3], [813, 2311, 3], [816, 2317, 3], [819, 2329, 6],
  [825, 2320, 2], [827, 2323, 1], [828, 2322, 1], [829, 2324, 1], [830, 2335, 3], [896, 2352, 33],
  [1024, 2432, 32], [1056, 2538, 1], [1072, 2464, 74], [1146, 2539, 2], [1152, 2560, 32],
  [1184, 2666, 1], [1200, 2592, 74], [1274, 2667, 2], [1280, 2688, 32], [1312, 2794, 1],
  [1328, 2720, 74], [1402, 2795, 2],
]

// Mk1 has three chain patterns. They match MkII patterns 1, 2-1 and 4-1.
const chainOffset = 800
const valueTables: ReadonlyMap<number, readonly number[]> = new Map([[chainOffset, [0, 1, 3]]])

const deviceOffsets = new Map<number, number>()
const imageOffsets = new Map<number, number>()
for (const [image, device, length] of runs) {
  for (let index = 0; index < length; index++) {
    deviceOffsets.set(image + index, device + index)
    imageOffsets.set(device + index, image + index)
  }
}

/** Ranges Mk1 Tone Studio reads and writes as single messages. They cover every mapped offset. */
export const mk1PatchChunks: readonly (readonly [number, number])[] = [
  [0, 64],
  [80, 48],
  [128, 64],
  [192, 64],
  [256, 65],
  [321, 63],
  [384, 64],
  [448, 64],
  [512, 64],
  [577, 63],
  [641, 63],
  [704, 64],
  [768, 64],
  [832, 64],
  [896, 64],
  [2064, 118],
  [2176, 29],
  [2304, 81],
  [2432, 109],
  [2560, 109],
  [2688, 109],
]
export const mk1PatchEnd = 2797

export function mk1DeviceOffset(imageOffset: number) {
  return deviceOffsets.get(imageOffset)
}

export function mk1ImageOffset(deviceOffset: number) {
  return imageOffsets.get(deviceOffset)
}

/** The MkII value for a byte the Mk1 stored at the MkII offset. */
export function mk1ImageValue(imageOffset: number, raw: number) {
  return valueTables.get(imageOffset)?.[raw] ?? raw
}

/** The byte the Mk1 stores for a MkII value, or `undefined` when the Mk1 has no equivalent. */
export function mk1DeviceValue(imageOffset: number, value: number) {
  const table = valueTables.get(imageOffset)
  if (!table) return value
  const raw = table.indexOf(value)
  return raw < 0 ? undefined : raw
}

const imageLength = 1992
// Bytes the Mk1 lacks keep MkII defaults, so captured tones still load on a MkII.
const defaultImage = new Uint8Array(imageLength)
for (const { key, base } of patchImageLayout) defaultImage.set(mkiiDefaultBytes(key), base)

/** A MkII patch image from Mk1 patch bytes read at device offset 0. */
export function mk1Image(device: Uint8Array) {
  const image = defaultImage.slice()
  for (const [deviceOffset, imageOffset] of imageOffsets) {
    if (deviceOffset < device.length) image[imageOffset] = mk1ImageValue(imageOffset, device[deviceOffset])
  }
  return image
}

/** MkII bytes for data the Mk1 reported at `deviceOffset`, grouped into contiguous image runs. */
export function mk1ImageChanges(deviceOffset: number, data: Uint8Array) {
  const changes: { offset: number; data: number[] }[] = []
  data.forEach((raw, index) => {
    const image = imageOffsets.get(deviceOffset + index)
    if (image === undefined) return
    const last = changes.at(-1)
    const value = mk1ImageValue(image, raw)
    if (last && last.offset + last.data.length === image) last.data.push(value)
    else changes.push({ offset: image, data: [value] })
  })
  return changes
}

/** MkII offsets in `[start, end)` grouped into runs that are contiguous on the Mk1. */
export function mk1Runs(start: number, end: number) {
  const pieces: { image: number; device: number; length: number }[] = []
  for (let image = start; image < end; image++) {
    const device = deviceOffsets.get(image)
    if (device === undefined) continue
    const last = pieces.at(-1)
    if (last && last.image + last.length === image && last.device + last.length === device) last.length++
    else pieces.push({ image, device, length: 1 })
  }
  return pieces
}

const options = (entries: [number, string][]) => entries.map(([value, label]) => ({ value, label }))

const ampTypes = [
  ...options([
    [1, 'Acoustic'],
    [8, 'Clean'],
    [11, 'Crunch'],
    [24, 'Lead'],
    [23, 'Brown'],
  ]).map((option) => ({ ...option, group: 'Stock' })),
  ...options([
    [0, 'Natural Clean'],
    [2, 'Combo Crunch'],
    [3, 'Stack Crunch'],
    [4, 'HiGain Stack'],
    [5, 'Power Drive'],
    [6, 'Extreme Lead'],
    [7, 'Core Metal'],
    [9, 'Clean Twin'],
    [10, 'Pro Crunch'],
    [12, 'Deluxe Crunch'],
    [13, 'VO Drive'],
    [14, 'VO Lead'],
    [15, 'Match Drive'],
    [16, 'BG Lead'],
    [17, 'BG Drive'],
    [18, 'MS1959 I'],
    [19, 'MS1959 I+II'],
    [20, 'R-Fier Vintage'],
    [21, 'R-Fier Modern'],
    [22, 'T-Amp Lead'],
    [26, 'BGNR UB Metal'],
    [27, 'ORNG Rock Reverb'],
    [25, 'Custom'],
  ]).map((option) => ({ ...option, group: 'Sneaky Amps' })),
]

// Value limits from Mk1 Tone Studio's parameter definitions.
const reverbTypes = [1, 3, 4, 5, 6]
const colorModelLimits: Readonly<Record<number, number>> = { 0: 20, 3: 31, 6: 31, 9: 9, 15: 9 }

function restrict(field: Parameter, allowed: (value: number) => boolean, labels: Record<number, string> = {}) {
  const kept = field.options!.filter(({ value }) => allowed(value))
  return {
    ...field,
    max: Math.max(...kept.map(({ value }) => value)),
    options: kept.map((option) => (labels[option.value] ? { ...option, label: labels[option.value] } : option)),
  }
}

/** The MkII field as the Mk1 offers it: the same encoding with fewer choices. */
export function mk1Field(block: LiveBlock, field: Parameter): Parameter {
  if (!field.options) return field
  const { offset } = field
  if (block === 'amp' && offset === 0) return { ...field, max: 27, options: ampTypes }
  if (block === 'boost' && offset === 1) return restrict(field, (value) => value <= 20)
  // Pedal Bend is MkII only.
  if ((block === 'mod' || block === 'fx') && offset === 1) return restrict(field, (value) => value !== 40)
  if (block === 'reverb' && offset === 1) return restrict(field, (value) => reverbTypes.includes(value), { 3: 'Hall' })
  if (block === 'routing' && offset === 0)
    return restrict(field, (value) => valueTables.get(chainOffset)!.includes(value))
  if (block === 'colors') {
    const limit = colorModelLimits[offset - (offset % 3)]
    if (offset >= 12 && offset < 15) return restrict(field, (value) => reverbTypes.includes(value), { 3: 'Hall' })
    if (limit !== undefined) return restrict(field, (value) => value <= limit && value !== 40)
  }
  return field
}
