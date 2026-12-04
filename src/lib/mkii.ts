import type { Address } from './sysex.ts'
import { pack7, unpack7 } from './sysex.ts'
import type { BlockId } from './tones.ts'

export type LiveBlock = BlockId | 'ns' | 'routing'

interface Option {
  value: number
  label: string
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
const enabled = menu('Effect', 0, options(['Bypassed', 'On']))
const ampVoices: Option[] = [
  { label: 'Acoustic', value: 1 }, { label: 'Clean', value: 8 }, { label: 'Crunch', value: 11 },
  { label: 'Lead', value: 24 }, { label: 'Brown', value: 23 },
  { label: 'Acoustic variation', value: 28 }, { label: 'Clean variation', value: 29 },
  { label: 'Crunch variation', value: 30 }, { label: 'Lead variation', value: 31 },
  { label: 'Brown variation', value: 32 },
]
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
const effectFields = [enabled, menu('Effect type', 1, modTypes)]
const delayFields = [
  enabled, menu('Effect type', 1, delayTypes), dial('Feedback', 4), dial('Effect level', 6, 120), dial('Direct mix', 7),
]
const digitalTime: Parameter = { label: 'Delay time', offset: 2, min: 1, max: 2000, width: 2, unit: 'ms' }
const signedDial = (label: string, offset: number): Parameter => ({ label, offset, min: -50, max: 50, bias: 50 })

// The offsets below are linear within the MkII patch buffer. MIDI uses base 128 on the wire.
export const regions = {
  amp: { base: 0x21, length: 8, fields: [
    menu('Amp type', 0, ampVoices), dial('Gain', 1, 120), dial('Volume', 7),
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
    enabled, menu('Effect type', 1, options(['Ambience', 'Room', 'Hall 1', 'Hall 2', 'Plate', 'Spring', 'Modulate'])),
    { label: 'Reverb time', offset: 2, min: 1, max: 100, bias: -1, unit: '× 0.1 s' },
    { label: 'Pre-delay', offset: 3, min: 0, max: 500, width: 2, unit: 'ms' },
    dial('Density', 7, 10), dial('Effect level', 8), dial('Direct mix', 9),
  ] },
  ns: { base: 742, length: 3, fields: [
    menu('Noise suppressor', 0, options(['Bypassed', 'On'])), dial('Threshold', 1), dial('Release', 2),
  ] },
  routing: { base: 800, length: 4, fields: [
    menu('Chain pattern', 0, options(['Chain 1', 'Chain 2-1', 'Chain 3-1', 'Chain 4-1', 'Chain 2-2', 'Chain 3-2', 'Chain 4-2'])),
    menu('Send/return position', 1, options(['After amp', 'After reverb'])),
    menu('EQ 1 position', 2, options(['Before amp', 'After amp'])),
    menu('Pedal FX position', 3, options(['Input', 'After amp'])),
  ] },
} satisfies Record<LiveBlock, { base: number; length: number; fields: Parameter[] }>

export const liveBlocks = Object.keys(regions) as LiveBlock[]
export type Patch = Record<LiveBlock, Uint8Array>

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
  if (block === 'delay1' || block === 'delay2') {
    return bytes[1] === 0 ? [...delayFields.slice(0, 2), digitalTime, ...delayFields.slice(2)] : delayFields
  }
  return [...regions[block].fields, ...algorithmParameters(block, bytes)]
}

export function patchAddress(offset: number): Address {
  return [0x60, 0, Math.floor(offset / 128), offset % 128]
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

export type ChainNode = BlockId | 'ns' | 'eq' | 'pedal' | 'loop'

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
  if (block === 'routing' || block === 'ns') return undefined
  return block === 'amp' ? 0 : 1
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
