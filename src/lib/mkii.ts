import type { Address } from './sysex.ts'
import { pack7, unpack7 } from './sysex.ts'
import type { BlockId } from './tones.ts'
import { MAX_DELAY, MIN_DELAY } from './tempo.ts'

export type ChainNode = BlockId | 'ns' | 'eq' | 'pedal' | 'loop'
export type BypassBlock = Exclude<ChainNode, 'amp'>
export type LiveBlock = ChainNode | 'routing' | 'cabinet' | 'colors'

export const bypassOffset = 0

interface Option {
  value: number
  label: string
  group?: string
}

export interface Parameter {
  label: string
  offset: number
  min: number
  max: number
  width?: number
  bias?: number
  unit?: string
  options?: Option[]
}

const dial = (label: string, offset: number, max = 100): Parameter => ({ label, offset, min: 0, max })
const menu = (label: string, offset: number, options: Option[]): Parameter => ({
  label, offset, min: 0, max: Math.max(...options.map(({ value }) => value)), options,
})
const options = (labels: string[]): Option[] => labels.flatMap((label, value) => label ? [{ label, value }] : [])
const enabled = menu('Effect', bypassOffset, options(['Bypassed', 'On']))
const ampVoices: Option[] = [
  { label: 'Acoustic', value: 1 }, { label: 'Clean', value: 8 }, { label: 'Crunch', value: 11 },
  { label: 'Lead', value: 24 }, { label: 'Brown', value: 23 },
  { label: 'Acoustic variation', value: 28 }, { label: 'Clean variation', value: 29 },
  { label: 'Crunch variation', value: 30 }, { label: 'Lead variation', value: 31 },
  { label: 'Brown variation', value: 32 },
]
const sneakyAmps = options([
  'Natural Clean', '', 'Combo Crunch', 'Stack Crunch', 'HiGain Stack', 'Power Drive',
  'Extreme Lead', 'Core Metal', '', 'Clean Twin', 'Pro Crunch', '', 'Deluxe Crunch',
  'VO Drive', 'VO Lead', 'Match Drive', 'BG Lead', 'BG Drive', 'MS1959 I', 'MS1959 I+II',
  'R-Fier Vintage', 'R-Fier Modern', 'T-Amp Lead', '', '', 'Custom',
])
const boostTypes = options([
  'Mid Boost', 'Clean Boost', 'Treble Boost', 'Crunch OD', 'Natural OD', 'Warm OD', 'Fat DS', '',
  'Metal DS', 'Octave Fuzz', 'Blues Drive', 'Overdrive', 'T-Scream', 'Turbo OD', 'Distortion', 'Rat',
  'Guv DS', 'DST+', 'Metal Zone', '60s Fuzz', 'Muff Fuzz', 'HM-2', 'Metal Core', 'Centa OD',
])
const modTypes = options([
  'Touch Wah', 'Auto Wah', 'Pedal Wah', 'Compressor', 'Limiter', '', 'Graphic EQ', 'Parametric EQ', '',
  'Guitar Sim', 'Slow Gear', '', 'Wave Synth', '', 'Octave', 'Pitch Shifter', 'Harmonist', '',
  'Acoustic Processor', 'Phaser', 'Flanger', 'Tremolo', 'Rotary', 'Uni-V', '', 'Slicer', 'Vibrato',
  'Ring Mod', 'Humanizer', 'Chorus', '', 'Acoustic Guitar Sim', '', '', '', 'Phaser 90E',
  'Flanger 117E', 'Wah 95E', 'DC-30', 'Heavy Octave', 'Pedal Bend',
])
const delayTypes = options([
  'Digital', 'Pan', 'Stereo', '', '', '', 'Reverse', 'Analog', 'Tape Echo', 'Modulate', 'SDE-3000',
])
const reverbTypes = options(['Ambience', 'Room', 'Hall 1', 'Hall 2', 'Plate', 'Spring', 'Modulate'])
export const effectColors = ['Green', 'Red', 'Orange'] as const
export const effectColorLayout = {
  boost: { assignment: 0, selector: 21, models: boostTypes },
  mod: { assignment: 3, selector: 22, models: modTypes },
  fx: { assignment: 6, selector: 23, models: modTypes },
  delay1: { assignment: 9, selector: 24, models: delayTypes },
  reverb: { assignment: 12, selector: 25, models: reverbTypes.filter(({ value }) => value !== 0 && value !== 2) },
  delay2: { assignment: 15, selector: 25, models: delayTypes },
} as const
export type ColorBlock = keyof typeof effectColorLayout
export const effectColorBlocks = Object.keys(effectColorLayout) as ColorBlock[]
export const layerOffset = 18
export const layerOptions = options(['Delay 2', 'Delay 2 + Reverb', 'Reverb'])

export function hasEffectColors(block: LiveBlock): block is ColorBlock {
  return Object.hasOwn(effectColorLayout, block)
}

const colorFields = [
  ...effectColorBlocks.flatMap((block) => {
    const { assignment, models } = effectColorLayout[block]
    return effectColors.map((label, index) => menu(`${label} model`, assignment + index, models))
  }),
  ...effectColors.map((label, index) => menu(`${label} layer`, layerOffset + index, layerOptions)),
  ...Array.from(new Set(effectColorBlocks.map((block) => effectColorLayout[block].selector)),
    (offset) => menu('Effect color', offset, options([...effectColors]))),
]
const effectFields = [enabled, menu('Effect type', 1, modTypes)]
export const delayTimeOffset = 2
const delayFields = [
  enabled, menu('Effect type', 1, delayTypes),
  { label: 'Delay time', offset: delayTimeOffset, min: MIN_DELAY, max: MAX_DELAY, width: 2, unit: 'ms' },
  dial('Feedback', 4), dial('Effect level', 6, 120), dial('Direct mix', 7),
]
const signedDial = (label: string, offset: number): Parameter => ({ label, offset, min: -50, max: 50, bias: 50 })
const switchOptions = options(['Off', 'On'])

export interface Region {
  base: number
  length: number
  fields: Parameter[]
  spans?: ReadonlyArray<readonly [offset: number, length: number]>
}

export const cabinetOffsets = { contourSwitch: 0, contourPreset: 1, resonance: 45 } as const
export const contourBases = [1178, 1186, 1194] as const
const contourFields = contourBases.flatMap((offset) => [
  menu('Contour type', offset, options(['Type 1', 'Type 2', 'Type 3', 'Type 4'])),
  signedDial('Frequency shift', offset + 1),
])

// The offsets below are linear within the MkII patch buffer. MIDI uses base 128 on the wire.
export const regions = {
  amp: { base: 0x21, length: 8, fields: [
    menu('Amp type', 0, [
      ...ampVoices.map((option) => ({ ...option, group: 'Stock' })),
      ...sneakyAmps.map((option) => ({ ...option, group: 'Sneaky Amps' })),
    ]), dial('Gain', 1, 120), dial('Volume', 7),
    dial('Bass', 3), dial('Middle', 4), dial('Treble', 5), dial('Presence', 6),
  ] },
  boost: { base: 0x10, length: 9, fields: [
    enabled, menu('Effect type', 1, boostTypes), dial('Drive', 2, 120), signedDial('Bottom', 3),
    signedDial('Tone', 4), menu('Booster solo', 5, options(['Off', 'On'])),
    dial('Solo level', 6), dial('Effect level', 7), dial('Direct mix', 8),
  ] },
  mod: { base: 128, length: 2, fields: effectFields },
  fx: { base: 384, length: 2, fields: effectFields },
  delay1: { base: 640, length: 8, fields: delayFields },
  delay2: { base: 672, length: 8, fields: delayFields },
  reverb: { base: 704, length: 10, fields: [
    enabled, menu('Effect type', 1, reverbTypes),
    { label: 'Reverb time', offset: 2, min: 1, max: 100, bias: -1, unit: '× 0.1 s' },
    { label: 'Pre-delay', offset: 3, min: 0, max: 500, width: 2, unit: 'ms' },
    dial('Density', 7, 10), dial('Effect level', 8), dial('Direct mix', 9),
  ] },
  ns: { base: 742, length: 3, fields: [
    { ...enabled, label: 'Noise suppressor' }, dial('Threshold', 1), dial('Release', 2),
  ] },
  eq: { base: 0x40, length: 1, fields: [enabled] },
  pedal: { base: 720, length: 1, fields: [enabled] },
  loop: { base: 738, length: 1, fields: [enabled] },
  routing: { base: 800, length: 4, fields: [
    menu('Chain pattern', 0, options(['Chain 1', 'Chain 2-1', 'Chain 3-1', 'Chain 4-1', 'Chain 2-2', 'Chain 3-2', 'Chain 4-2'])),
    menu('Send/return position', 1, options(['After amp', 'After reverb'])),
    menu('EQ 1 position', 2, options(['Before amp', 'After amp'])),
    menu('Pedal FX position', 3, options(['Input', 'After amp'])),
  ] },
  colors: { base: 804, length: 26, fields: colorFields },
  cabinet: { base: 790, length: 1196, spans: [[0, 2], [45, 1], ...contourBases.map((offset) => [offset, 2] as const)], fields: [
    ...contourFields,
    menu('Cabinet resonance', cabinetOffsets.resonance, options(['Vintage', 'Modern', 'Deep'])),
    menu('Contour preset', cabinetOffsets.contourPreset, options(['Contour 1', 'Contour 2', 'Contour 3'])),
    menu('Contour', cabinetOffsets.contourSwitch, switchOptions),
  ] },
} satisfies Record<LiveBlock, Region>

export const liveBlocks = Object.keys(regions) as LiveBlock[]
export type Patch = Record<LiveBlock, Uint8Array>

export const systemOffsets = {
  eqSwitch: 0x10, eqPreset: 0x2e, airFeel: 0x29, customSwitch: 0x90, customPreset: 0x91,
} as const
export const eqPresetBases = [0x30, 0x50, 0x70] as const
export const micPresetBases = [0x92, 0x98] as const
const centerFrequencies = [
  '20 Hz', '25 Hz', '31.5 Hz', '40 Hz', '50 Hz', '63 Hz', '80 Hz', '100 Hz', '125 Hz',
  '160 Hz', '200 Hz', '250 Hz', '315 Hz', '400 Hz', '500 Hz', '630 Hz', '800 Hz',
  '1 kHz', '1.25 kHz', '1.6 kHz', '2 kHz', '2.5 kHz', '3.15 kHz', '4 kHz',
  '5 kHz', '6.3 kHz', '8 kHz', '10 kHz',
]
const db = (label: string, offset: number, limit: number): Parameter => ({
  label, offset, min: -limit, max: limit, bias: limit, unit: 'dB',
})

function eqFields(base: number): Parameter[] {
  const q = options(['0.5', '1', '2', '4', '8', '16'])
  const frequencies = options(centerFrequencies)
  const bands = ['31 Hz', '62 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz', 'Level']
  return [
    menu('EQ type', base, options(['Parametric EQ', 'Graphic EQ'])),
    menu('EQ position', base + 1, options(['Input', 'Output', 'Line out', 'Speaker out'])),
    menu('Low cut', base + 2, options(['Flat', ...centerFrequencies.slice(0, 17)])),
    db('Low gain', base + 3, 20),
    menu('Low-mid frequency', base + 4, frequencies),
    menu('Low-mid Q', base + 5, q),
    db('Low-mid gain', base + 6, 20),
    menu('High-mid frequency', base + 7, frequencies),
    menu('High-mid Q', base + 8, q),
    db('High-mid gain', base + 9, 20),
    db('High gain', base + 10, 20),
    menu('High cut', base + 11, options([...centerFrequencies.slice(15), '12.5 kHz', 'Flat'])),
    db('Level', base + 12, 20),
    ...bands.map((label, index) => db(label, base + 13 + index, 24)),
  ]
}

export const systemRegions = {
  globalEq: { base: 0, length: 136, spans: [[0x10, 1], [0x2e, 1], ...eqPresetBases.map((offset) => [offset, 24] as const)], fields: [
    ...eqPresetBases.flatMap(eqFields),
    menu('Global EQ preset', systemOffsets.eqPreset, options(['Green', 'Red', 'Orange'])),
    menu('Global EQ', systemOffsets.eqSwitch, switchOptions),
  ] },
  lineOut: { base: 0, length: 155, spans: [[0x29, 1], [0x90, 2], ...micPresetBases.map((offset) => [offset, 3] as const)], fields: [
    ...micPresetBases.flatMap((offset): Parameter[] => [
      menu('Mic type', offset, options(['DYN57', 'DYN421', 'CND451', 'CND87', 'RBN121'])),
      { ...dial('Mic distance', offset + 1, 20), unit: 'cm' },
      { ...dial('Mic position', offset + 2, 10), unit: 'cm' },
    ]),
    menu('Air Feel', systemOffsets.airFeel, options(['Rec', 'Live', 'Blend'])),
    menu('Custom memory', systemOffsets.customPreset, options(['M1', 'M2'])),
    menu('Custom mic', systemOffsets.customSwitch, switchOptions),
  ] },
} satisfies Record<string, Region>

export type SystemSection = keyof typeof systemRegions
export type SystemSettings = Record<SystemSection, Uint8Array>

const modulationFields: Readonly<Record<number, Parameter[]>> = {
  0: [dial('Sensitivity', 4), dial('Frequency', 5), dial('Peak', 6), dial('Direct mix', 7)],
  3: [dial('Sustain', 23), dial('Attack', 24), signedDial('Tone', 25), dial('Level', 26)],
  4: [dial('Attack', 28), dial('Threshold', 29), dial('Release', 31), dial('Level', 32)],
  14: [dial('Effect level', 72), dial('Direct mix', 73)],
  19: [dial('Rate', 132), dial('Depth', 133), dial('Manual', 134), dial('Resonance', 135),
    dial('Effect level', 137), dial('Direct mix', 138)],
  20: [dial('Rate', 139), dial('Depth', 140), dial('Manual', 141), dial('Resonance', 142),
    dial('Effect level', 145), dial('Direct mix', 146)],
  21: [dial('Wave shape', 147), dial('Rate', 148), dial('Depth', 149), dial('Level', 150)],
  26: [dial('Rate', 166), dial('Depth', 167), dial('Level', 170)],
  29: [dial('Low rate', 184), dial('Low depth', 185), dial('Low level', 187), dial('High rate', 188),
    dial('High depth', 189), dial('High level', 191), dial('Direct mix', 192)],
}

export function algorithmParameters(block: LiveBlock, bytes: Uint8Array): Parameter[] {
  return block === 'mod' || block === 'fx' ? modulationFields[bytes[1]] ?? [] : []
}

export function parameters(block: LiveBlock, bytes: Uint8Array): Parameter[] {
  return [...regions[block].fields, ...algorithmParameters(block, bytes)]
}

export function patchAddress(offset: number): Address {
  const [, , page, byte] = systemAddress(offset)
  return [0x60, 0, page, byte]
}

export function systemAddress(offset: number): Address {
  return [0, 0, Math.floor(offset / 128), offset % 128]
}

export function parameterValue(bytes: Uint8Array, field: Parameter) {
  return unpack7(bytes.subarray(field.offset, field.offset + (field.width ?? 1))) - (field.bias ?? 0)
}

export function parameterBytes(field: Parameter, value: number) {
  if (!Number.isInteger(value) || value < field.min || value > field.max
    || (field.options && !field.options.some((option) => option.value === value))) {
    throw new RangeError(`Unsupported ${field.label.toLowerCase()} value.`)
  }
  return pack7(value + (field.bias ?? 0), field.width ?? 1)
}

const patterns: BlockId[][] = [
  ['boost', 'amp', 'mod', 'fx', 'delay1'],
  ['boost', 'mod', 'amp', 'fx', 'delay1'],
  ['boost', 'mod', 'fx', 'amp', 'delay1'],
  ['boost', 'mod', 'fx', 'delay1', 'amp'],
  ['mod', 'boost', 'amp', 'fx', 'delay1'],
  ['mod', 'boost', 'fx', 'amp', 'delay1'],
  ['mod', 'boost', 'fx', 'delay1', 'amp'],
]

export function signalChain(routing: ArrayLike<number>): ChainNode[] {
  const pattern = patterns[routing[0]]
  if (!pattern) return []
  const nodes: ChainNode[] = ['ns']
  if (routing[3] === 0) nodes.push('pedal')
  for (const node of pattern) {
    if (node !== 'amp') {
      nodes.push(node)
      continue
    }
    if (routing[2] === 0) nodes.push('eq')
    nodes.push('amp')
    if (routing[2] === 1) nodes.push('eq')
    if (routing[3] === 1) nodes.push('pedal')
    if (routing[1] === 0) nodes.push('loop')
  }
  nodes.push('delay2', 'reverb')
  if (routing[1] === 1) nodes.push('loop')
  return nodes
}

export function modelOffset(block: LiveBlock) {
  if (block === 'amp') return 0
  if (hasEffectColors(block)) return 1
}

export function moveChainBlock(routing: ArrayLike<number>, from: ChainNode, to: ChainNode) {
  const current = patterns[routing[0]]
  if (!current || from === to) return undefined
  const source = current.findIndex((id) => id === from)
  const destination = current.findIndex((id) => id === to)
  if (source < 0 || destination < 0) return undefined
  const requested = current.filter((id) => id !== from)
  requested.splice(destination, 0, current[source])
  const pattern = patterns.findIndex((order) => order.every((id, index) => requested[index] === id))
  return pattern < 0 ? undefined : pattern
}

export function canMoveChainBlock(routing: ArrayLike<number>, node: ChainNode): node is BlockId {
  const pattern = patterns[routing[0]]
  return !!pattern && pattern.some((target) => moveChainBlock(routing, node, target) !== undefined)
}
