import { expressionInputs, expressionRanges, panelKnobTargets } from './assignments.ts'
import { hasSlot } from './katana-model.ts'
import { gen3AmpFields, gen3Field, gen3StoresImageByte } from './gen3.ts'
import { mk1DeviceOffset, mk1Field } from './mk1.ts'
import type { KatanaModel } from './katana-model.ts'
import { soloDelayLayout } from './patch-image.ts'
import type { BlockId } from './blocks.ts'
import { MAX_DELAY, MIN_DELAY } from './tempo.ts'

export type ChainNode = BlockId | 'ns' | 'eq' | 'eq2' | 'pedal' | 'loop'
export type BypassBlock = Exclude<ChainNode, 'amp'> | 'solo' | 'soloDelay'
export type LiveBlock = ChainNode | 'routing' | 'cabinet' | 'colors' | 'solo' | 'soloDelay' | 'assignments'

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
  step?: number
  unit?: string
  options?: Option[]
}

const dial = (label: string, offset: number, max = 100): Parameter => ({ label, offset, min: 0, max })
const menu = (label: string, offset: number, options: Option[]): Parameter => ({
  label,
  offset,
  min: 0,
  max: Math.max(...options.map(({ value }) => value)),
  options,
})
const options = (labels: string[]): Option[] => labels.flatMap((label, value) => (label ? [{ label, value }] : []))
const enabled = menu('Effect', bypassOffset, options(['Bypassed', 'On']))
const ampVoices: Option[] = [
  { label: 'Acoustic', value: 1 },
  { label: 'Clean', value: 8 },
  { label: 'Crunch', value: 11 },
  { label: 'Lead', value: 24 },
  { label: 'Brown', value: 23 },
  { label: 'Acoustic variation', value: 28 },
  { label: 'Clean variation', value: 29 },
  { label: 'Crunch variation', value: 30 },
  { label: 'Lead variation', value: 31 },
  { label: 'Brown variation', value: 32 },
]
const sneakyAmps = options([
  'Natural Clean',
  '',
  'Combo Crunch',
  'Stack Crunch',
  'HiGain Stack',
  'Power Drive',
  'Extreme Lead',
  'Core Metal',
  '',
  'Clean Twin',
  'Pro Crunch',
  '',
  'Deluxe Crunch',
  'VO Drive',
  'VO Lead',
  'Match Drive',
  'BG Lead',
  'BG Drive',
  'MS1959 I',
  'MS1959 I+II',
  'R-Fier Vintage',
  'R-Fier Modern',
  'T-Amp Lead',
  '',
  '',
  'Custom',
])
const boostTypes = options([
  'Mid Boost',
  'Clean Boost',
  'Treble Boost',
  'Crunch OD',
  'Natural OD',
  'Warm OD',
  'Fat DS',
  '',
  'Metal DS',
  'Octave Fuzz',
  'Blues Drive',
  'Overdrive',
  'T-Scream',
  'Turbo OD',
  'Distortion',
  'Rat',
  'Guv DS',
  'DST+',
  'Metal Zone',
  '60s Fuzz',
  'Muff Fuzz',
  'HM-2',
  'Metal Core',
  'Centa OD',
])
const modTypes = options([
  'Touch Wah',
  'Auto Wah',
  'Pedal Wah',
  'Compressor',
  'Limiter',
  '',
  'Graphic EQ',
  'Parametric EQ',
  '',
  'Guitar Sim',
  'Slow Gear',
  '',
  'Wave Synth',
  '',
  'Octave',
  'Pitch Shifter',
  'Harmonist',
  '',
  'Acoustic Processor',
  'Phaser',
  'Flanger',
  'Tremolo',
  'Rotary',
  'Uni-V',
  '',
  'Slicer',
  'Vibrato',
  'Ring Mod',
  'Humanizer',
  'Chorus',
  '',
  'Acoustic Guitar Sim',
  '',
  '',
  '',
  'Phaser 90E',
  'Flanger 117E',
  'Wah 95E',
  'DC-30',
  'Heavy Octave',
  'Pedal Bend',
])
const delayTypes = options([
  'Digital',
  'Pan',
  'Stereo',
  '',
  '',
  '',
  'Reverse',
  'Analog',
  'Tape Echo',
  'Modulate',
  'SDE-3000',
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
const effectColorBlocks = Object.keys(effectColorLayout) as ColorBlock[]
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
  ...Array.from(new Set(effectColorBlocks.map((block) => effectColorLayout[block].selector)), (offset) =>
    menu('Effect color', offset, options([...effectColors])),
  ),
]
const effectFields = [enabled, menu('Effect type', 1, modTypes)]
export const delayTimeOffset = 2
const delayFields = [
  enabled,
  menu('Effect type', 1, delayTypes),
  { label: 'Delay time', offset: delayTimeOffset, min: MIN_DELAY, max: MAX_DELAY, width: 2, unit: 'ms' },
  dial('Feedback', 4),
  dial('Effect level', 6, 120),
  dial('Direct mix', 7),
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

const centerFrequencies = [
  '20 Hz',
  '25 Hz',
  '31.5 Hz',
  '40 Hz',
  '50 Hz',
  '63 Hz',
  '80 Hz',
  '100 Hz',
  '125 Hz',
  '160 Hz',
  '200 Hz',
  '250 Hz',
  '315 Hz',
  '400 Hz',
  '500 Hz',
  '630 Hz',
  '800 Hz',
  '1 kHz',
  '1.25 kHz',
  '1.6 kHz',
  '2 kHz',
  '2.5 kHz',
  '3.15 kHz',
  '4 kHz',
  '5 kHz',
  '6.3 kHz',
  '8 kHz',
  '10 kHz',
]
const lowCut = options(['Flat', ...centerFrequencies.slice(0, 17)])
const highCut = options([...centerFrequencies.slice(15), '12.5 kHz', 'Flat'])
const eqTypes = options(['Parametric EQ', 'Graphic EQ'])
const eqPositions = options(['Before amp', 'After amp'])
const eqQ = options(['0.5', '1', '2', '4', '8', '16'])
const eqFrequencies = options(centerFrequencies)
const db = (label: string, offset: number, limit: number, step = 1): Parameter => ({
  label,
  offset,
  min: -limit,
  max: limit,
  bias: limit / step,
  step,
  unit: 'dB',
})

function eqBands(base: number): Parameter[] {
  const bands = ['31 Hz', '62 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz', 'Level']
  return [
    menu('Low cut', base + 2, lowCut),
    db('Low gain', base + 3, 20),
    menu('Low-mid frequency', base + 4, eqFrequencies),
    menu('Low-mid Q', base + 5, eqQ),
    db('Low-mid gain', base + 6, 20),
    menu('High-mid frequency', base + 7, eqFrequencies),
    menu('High-mid Q', base + 8, eqQ),
    db('High-mid gain', base + 9, 20),
    db('High gain', base + 10, 20),
    menu('High cut', base + 11, highCut),
    db('Level', base + 12, 20),
    ...bands.map((label, index) => db(label, base + 13 + index, 12, 0.5)),
  ]
}

const patchEqFields = [enabled, menu('EQ type', 1, eqTypes), ...eqBands(0)]
export const eq2PositionOffset = 697
const pedalTypes = options(['Pedal Wah', 'Pedal Bend', 'Wah 95E'])
const wahControls = (offset: number) => [
  dial('Pedal position', offset),
  dial('Pedal minimum', offset + 1),
  dial('Pedal maximum', offset + 2),
  dial('Effect level', offset + 3),
  dial('Direct mix', offset + 4),
]
const pedalFields: Record<number, Parameter[]> = {
  0: [
    menu('Wah type', 2, options(['Cry Wah', 'VO Wah', 'Fat Wah', 'Light Wah', '7-string Wah', 'Reso Wah'])),
    ...wahControls(3),
  ],
  1: [
    { label: 'Pitch', offset: 8, min: -24, max: 24, bias: 24, unit: 'semitones' },
    dial('Pedal position', 9),
    dial('Effect level', 10),
    dial('Direct mix', 11),
  ],
  2: wahControls(12),
}
const delayModulation = [dial('Modulation rate', 19), dial('Modulation depth', 20)]
const delayHighCut = menu('High cut', 5, highCut)
const delayPhase = options(['Normal', 'Inverse'])
const delayModelFields: Readonly<Record<number, Parameter[]>> = {
  1: [delayHighCut, { ...dial('Pan tap time', 8), unit: '%' }],
  9: [delayHighCut, ...delayModulation],
  10: [
    menu('Modulation', 25, switchOptions),
    ...delayModulation,
    menu('Filter', 22, switchOptions),
    menu('Range', 21, options(['8 kHz', '17 kHz'])),
    menu('Delay phase', 24, delayPhase),
    menu('Feedback phase', 23, delayPhase),
  ],
}
const soloEqBase = 1148
export const panelKnobOffset = 66
export const gafcControlOffset = 1090
export const footswitchOffset = 1098
const jackFunctions = options(['Channel 1/2', 'Bank A/B', 'Solo on/off'])
const expressionFunctions = options([
  'Volume',
  'Foot volume',
  'Pedal FX / Foot volume',
  'Booster',
  'Mod',
  'Delay 1',
  'FX',
  'Delay 2',
  'Reverb',
  'Pedal FX',
])
const gafcSwitchFunctions = options([
  'Bank A/B',
  'Pedal FX on/off',
  'Send/return on/off',
  'EQ 1 on/off',
  'Delay 1 tap',
  'Delay 2 tap',
  'Booster Solo on/off',
  'Amp Solo on/off',
  'Global EQ on/off',
  'EQ 2 on/off',
])
const gafcExpressionJacks = ['GA-FC EXP 3', 'Expand EXP 1', 'Expand EXP 2', 'Expand EXP 3']
const gafcSwitchJacks = ['GA-FC FS 3', 'Expand FS 1', 'Expand FS 2', 'Expand FS 3']

// The offsets below are linear within the MkII patch buffer. MIDI uses base 128 on the wire.
export const regions = {
  amp: {
    base: 0x21,
    length: 10,
    fields: [
      menu('Amp type', 0, [
        ...ampVoices.map((option) => ({ ...option, group: 'Stock' })),
        ...sneakyAmps.map((option) => ({ ...option, group: 'Sneaky Amps' })),
      ]),
      dial('Gain', 1, 120),
      dial('Volume', 7),
      dial('Bass', 3),
      dial('Middle', 4),
      dial('Treble', 5),
      dial('Presence', 6),
    ],
  },
  boost: {
    base: 0x10,
    length: 9,
    fields: [
      enabled,
      menu('Effect type', 1, boostTypes),
      dial('Drive', 2, 120),
      signedDial('Bottom', 3),
      signedDial('Tone', 4),
      menu('Booster solo', 5, options(['Off', 'On'])),
      dial('Solo level', 6),
      dial('Effect level', 7),
      dial('Direct mix', 8),
    ],
  },
  mod: { base: 128, length: 2, fields: effectFields },
  fx: { base: 384, length: 2, fields: effectFields },
  delay1: { base: 640, length: 8, fields: delayFields },
  delay2: { base: 672, length: 8, fields: delayFields },
  reverb: {
    base: 704,
    length: 10,
    fields: [
      enabled,
      menu('Effect type', 1, reverbTypes),
      { label: 'Reverb time', offset: 2, min: 1, max: 100, bias: -1, unit: '× 0.1 s' },
      { label: 'Pre-delay', offset: 3, min: 0, max: 500, width: 2, unit: 'ms' },
      menu('Low cut', 5, lowCut),
      menu('High cut', 6, highCut),
      dial('Density', 7, 10),
      dial('Effect level', 8),
      dial('Direct mix', 9),
    ],
  },
  ns: {
    base: 742,
    length: 3,
    fields: [{ ...enabled, label: 'Noise suppressor' }, dial('Threshold', 1), dial('Release', 2)],
  },
  eq: { base: 0x40, length: 24, fields: patchEqFields },
  eq2: {
    base: 0x60,
    length: eq2PositionOffset + 1,
    spans: [
      [0, 24],
      [eq2PositionOffset, 1],
    ],
    fields: [...patchEqFields, menu('EQ 2 position', eq2PositionOffset, eqPositions)],
  },
  pedal: { base: 720, length: 2, fields: [enabled, menu('Pedal FX type', 1, pedalTypes)] },
  loop: {
    base: 738,
    length: 4,
    fields: [
      enabled,
      menu('Loop mode', 1, options(['Series', 'Parallel'])),
      dial('Send level', 2),
      dial('Return level', 3),
    ],
  },
  routing: {
    base: 800,
    length: 4,
    fields: [
      menu(
        'Chain pattern',
        0,
        options(['Chain 1', 'Chain 2-1', 'Chain 3-1', 'Chain 4-1', 'Chain 2-2', 'Chain 3-2', 'Chain 4-2']),
      ),
      menu('Send/return position', 1, options(['After amp', 'After reverb'])),
      menu('EQ 1 position', 2, eqPositions),
      menu('Pedal FX position', 3, options(['Input', 'After amp'])),
    ],
  },
  colors: { base: 804, length: 26, fields: colorFields },
  cabinet: {
    base: 790,
    length: 1196,
    spans: [[0, 2], [45, 1], ...contourBases.map((offset) => [offset, 2] as const)],
    fields: [
      ...contourFields,
      menu('Cabinet resonance', cabinetOffsets.resonance, options(['Vintage', 'Modern', 'Deep'])),
      menu('Contour preset', cabinetOffsets.contourPreset, options(['Contour 1', 'Contour 2', 'Contour 3'])),
      menu('Contour', cabinetOffsets.contourSwitch, switchOptions),
    ],
  },
  solo: {
    base: 788,
    length: soloEqBase + 10,
    spans: [
      [0, 2],
      [soloEqBase, 10],
    ],
    fields: [
      enabled,
      dial('Solo level', 1),
      menu('Solo EQ position', soloEqBase, eqPositions),
      menu('Solo EQ', soloEqBase + 1, switchOptions),
      menu('Low cut', soloEqBase + 2, lowCut),
      db('Low gain', soloEqBase + 3, 12, 0.5),
      menu('Mid frequency', soloEqBase + 4, eqFrequencies),
      menu('Mid Q', soloEqBase + 5, eqQ),
      db('Mid gain', soloEqBase + 6, 12, 0.5),
      db('High gain', soloEqBase + 7, 12, 0.5),
      menu('High cut', soloEqBase + 8, highCut),
      db('EQ level', soloEqBase + 9, 12, 0.5),
    ],
  },
  soloDelay: {
    base: soloDelayLayout.base,
    length: soloDelayLayout.size,
    fields: [
      enabled,
      menu('Carryover', 1, switchOptions),
      { label: 'Time', offset: 2, min: MIN_DELAY, max: MAX_DELAY, width: 2, unit: 'ms' },
      dial('Feedback', 4),
      dial('Effect level', 5, 120),
      dial('Direct mix', 6),
      menu('Filter', 7, options(['Off', 'Analog', 'Tape Echo'])),
      menu('High cut', 8, highCut),
      menu('Modulation', 9, switchOptions),
      dial('Modulation rate', 10),
      dial('Modulation depth', 11),
    ],
  },
  assignments: {
    base: 830,
    length: footswitchOffset + 2,
    spans: [
      [0, 5],
      [panelKnobOffset, panelKnobTargets.length],
      [gafcControlOffset, 8],
      [footswitchOffset, 2],
      ...expressionInputs.flatMap(
        (input) =>
          [
            [input.parameter, panelKnobTargets.length],
            [input.limits, 78],
          ] as const,
      ),
    ],
    fields: [
      menu('Expression pedal function', 0, expressionFunctions),
      menu('GA-FC EXP 1 function', 1, expressionFunctions),
      menu('GA-FC EXP 2 function', 2, expressionFunctions),
      menu('GA-FC FS 1 function', 3, gafcSwitchFunctions),
      menu('GA-FC FS 2 function', 4, gafcSwitchFunctions),
      menu('Footswitch tip function', footswitchOffset, jackFunctions),
      menu('Footswitch ring function', footswitchOffset + 1, jackFunctions),
      ...gafcExpressionJacks.map((label, index) =>
        menu(`${label} function`, gafcControlOffset + index, expressionFunctions),
      ),
      ...gafcSwitchJacks.map((label, index) =>
        menu(`${label} function`, gafcControlOffset + 4 + index, gafcSwitchFunctions),
      ),
      ...panelKnobTargets.map((target, index) =>
        menu('Knob parameter', panelKnobOffset + index, options(target.parameters)),
      ),
      ...expressionInputs.flatMap((input) =>
        panelKnobTargets.map((target, index) =>
          menu('Pedal parameter', input.parameter + index, options(target.parameters)),
        ),
      ),
    ],
  },
} satisfies Record<LiveBlock, Region>

export const liveBlocks = Object.keys(regions) as LiveBlock[]
export type Patch = Record<LiveBlock, Uint8Array>

export const systemOffsets = {
  eqSwitch: 0x10,
  eqPreset: 0x2e,
  airFeel: 0x29,
  customSwitch: 0x90,
  customPreset: 0x91,
} as const
const midiCcTargets = [
  'Booster',
  'Mod',
  'FX',
  'Delay',
  'Reverb',
  'Send/return',
  'Expression pedal',
  'GA-FC EXP 1',
  'GA-FC EXP 2',
  'GA-FC FS 1',
  'GA-FC FS 2',
]
const midiGafcTargets = [...gafcExpressionJacks, ...gafcSwitchJacks]
const midiTargets = ['Panel', 'A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4']
const midiPrograms = options(Array.from({ length: 128 }, (_, index) => String(index + 1)))
const midiCCs = options(Array.from({ length: 63 }, (_, index) => `CC ${index < 31 ? index + 1 : index + 33}`))
const usbPercent = (label: string, offset: number): Parameter => ({ ...dial(label, offset, 200), step: 2, unit: '%' })
export const midiProgramOffset = 12
export const basicMidiLength = 21
export const eqPresetBases = [0x30, 0x50, 0x70] as const
export const micPresetBases = [0x92, 0x98] as const
export const systemRegions = {
  globalEq: {
    base: 0,
    length: 136,
    spans: [[0x10, 1], [0x2e, 1], ...eqPresetBases.map((offset) => [offset, 24] as const)],
    fields: [
      ...eqPresetBases.flatMap((base) => [
        menu('EQ type', base, eqTypes),
        menu('EQ position', base + 1, options(['Input', 'Output', 'Line out', 'Speaker out'])),
        ...eqBands(base),
      ]),
      menu('Global EQ preset', systemOffsets.eqPreset, options(['Green', 'Red', 'Orange'])),
      menu('Global EQ', systemOffsets.eqSwitch, switchOptions),
    ],
  },
  lineOut: {
    base: 0,
    length: 155,
    spans: [[0x29, 1], [0x90, 2], ...micPresetBases.map((offset) => [offset, 3] as const)],
    fields: [
      ...micPresetBases.flatMap((offset): Parameter[] => [
        menu('Mic type', offset, options(['DYN57', 'DYN421', 'CND451', 'CND87', 'RBN121'])),
        { ...dial('Mic distance', offset + 1, 20), unit: 'cm' },
        { ...dial('Mic position', offset + 2, 10), unit: 'cm' },
      ]),
      menu('Air Feel', systemOffsets.airFeel, options(['Rec', 'Live', 'Blend'])),
      menu('Custom memory', systemOffsets.customPreset, options(['M1', 'M2'])),
      menu('Custom mic', systemOffsets.customSwitch, switchOptions),
    ],
  },
  powerAmpIn: {
    base: 0x2b,
    length: 3,
    fields: [
      { label: 'HPF frequency', offset: 1, min: 1, max: 100, bias: -1, unit: 'Hz' },
      db('Level', 2, 20),
      menu('HPF slope', 0, options(['Flat', '−6 dB/oct', '−12 dB/oct', '−18 dB/oct', '−24 dB/oct'])),
    ],
  },
  usbAudio: {
    base: 0,
    length: 8,
    spans: [
      [1, 3],
      [6, 2],
    ],
    fields: [
      db('To effects', 1, 20),
      usbPercent('Effect output', 2),
      usbPercent('Mix level', 3),
      usbPercent('Dry output', 7),
      menu('USB loopback', 6, switchOptions),
    ],
  },
  midi: {
    base: 2 * 128 ** 2,
    length: basicMidiLength + midiGafcTargets.length,
    fields: [
      menu('Receive channel', 0, options(Array.from({ length: 16 }, (_, index) => String(index + 1)))),
      ...midiTargets.map((label, index) => menu(`${label} program`, midiProgramOffset + index, midiPrograms)),
      ...midiCcTargets.map((label, index) => ({ ...menu(`${label} CC`, index + 1, midiCCs), bias: 1 })),
      ...midiGafcTargets.map((label, index) => ({ ...menu(`${label} CC`, basicMidiLength + index, midiCCs), bias: 1 })),
    ],
  },
  gafc: {
    base: 0xa0,
    length: 5,
    fields: ['CH 1', 'CH 2', 'CH 3', 'CH 4', 'Panel'].map((label, index) => menu(label, index, gafcSwitchFunctions)),
  },
  powerControl: {
    base: 0x2f,
    length: 1,
    fields: [
      menu('Middle position', 0, options(['10%', '20%', '30%', '40%', '50% (half power)', '60%', '70%', '80%', '90%'])),
    ],
  },
} satisfies Record<string, Region>

export type SystemSection = keyof typeof systemRegions
export type SystemSettings = Record<SystemSection, Uint8Array>

const mk1MidiTargets = [
  'Booster/Mod',
  'Delay/FX',
  'Reverb',
  'Send/return',
  'Expression pedal',
  'GA-FC EXP 1',
  'GA-FC EXP 2',
]
export const mk1MidiCcOffset = 0x10
export const mk1MidiProgramOffset = 0x20
// Original Katana amp-wide settings, from Mk1 Tone Studio's system address map.
const mk1SystemRegions: Partial<Record<SystemSection, Region>> = {
  globalEq: {
    base: 0x232,
    length: 25,
    fields: [
      menu('Global EQ', 0, switchOptions),
      menu('EQ type', 13, eqTypes),
      menu('EQ position', 12, options(['Input', 'Output'])),
      // Bands run from offset 1 and the graphic EQ from offset 14, in MkII order.
      ...eqBands(-1).slice(0, 11),
      ...eqBands(1).slice(11),
    ],
  },
  lineOut: {
    base: 0x230,
    length: 2,
    fields: [
      menu('Air Feel', 0, options(['Rec', 'Live', 'Blend'])),
      menu('Cabinet resonance', 1, options(['Vintage', 'Modern', 'Deep'])),
    ],
  },
  usbAudio: { ...systemRegions.usbAudio, base: 0x50 },
  midi: {
    base: 2 * 128 ** 2,
    length: mk1MidiProgramOffset + midiTargets.length,
    spans: [
      [0, 1],
      [mk1MidiCcOffset, mk1MidiTargets.length],
      [mk1MidiProgramOffset, midiTargets.length],
    ],
    fields: [
      menu('Receive channel', 0, options(Array.from({ length: 16 }, (_, index) => String(index + 1)))),
      ...midiTargets.map((label, index) => menu(`${label} program`, mk1MidiProgramOffset + index, midiPrograms)),
      ...mk1MidiTargets.map((label, index) => ({ ...menu(`${label} CC`, mk1MidiCcOffset + index, midiCCs), bias: 1 })),
    ],
  },
}
const emptyRegion: Region = { base: 0, length: 0, fields: [] }

// Gen 3 settings live in SYSTEM (10 00 xx xx) with one block every 256 bytes.
const gen3Block = (index: number) => index * 256
const gen3EqPresets = [0, 1, 2] as const
export const gen3SystemOffsets = {
  eqSwitch: gen3Block(2),
  eqPreset: gen3Block(2) + 1,
  eqEach: gen3EqPresets.map((preset) => gen3Block(3 + preset)),
  eqParametric: gen3EqPresets.map((preset) => gen3Block(6 + preset)),
  eqGraphic: gen3EqPresets.map((preset) => gen3Block(9 + preset)),
  customPreset: gen3Block(12),
  airFeel: gen3Block(12) + 1,
  customSwitch: gen3Block(12) + 2,
  mics: [gen3Block(13), gen3Block(14)],
} as const
export const gen3MidiCcOffset = 256
export const gen3MidiProgramOffset = 512
const gen3MidiCcTargets = [
  ...midiCcTargets.slice(0, 9),
  'GA-FC EXP 3',
  ...midiCcTargets.slice(9),
  'GA-FC FS 3',
  ...midiGafcTargets.filter((label) => label.startsWith('Expand')),
]
const gen3SystemRegions: Record<SystemSection, Region> = {
  globalEq: {
    base: 0,
    length: gen3Block(12),
    spans: [
      [gen3SystemOffsets.eqSwitch, 2],
      ...gen3EqPresets.flatMap((preset) => [
        [gen3SystemOffsets.eqEach[preset], 2] as const,
        [gen3SystemOffsets.eqParametric[preset], 11] as const,
        [gen3SystemOffsets.eqGraphic[preset], 11] as const,
      ]),
    ],
    fields: [
      ...gen3EqPresets.flatMap((preset) => {
        const each = gen3SystemOffsets.eqEach[preset]
        return [
          { ...systemRegions.globalEq.fields[1], offset: each },
          { ...systemRegions.globalEq.fields[0], offset: each + 1 },
          ...eqBands(0).map((field) => ({
            ...field,
            offset:
              field.offset < 13
                ? gen3SystemOffsets.eqParametric[preset] + field.offset - 2
                : gen3SystemOffsets.eqGraphic[preset] + field.offset - 13,
          })),
        ]
      }),
      menu('Global EQ preset', gen3SystemOffsets.eqPreset, options(['Green', 'Red', 'Orange'])),
      menu('Global EQ', gen3SystemOffsets.eqSwitch, switchOptions),
    ],
  },
  lineOut: {
    base: 0,
    length: gen3Block(15),
    spans: [[gen3SystemOffsets.customPreset, 3], ...gen3SystemOffsets.mics.map((offset) => [offset, 5] as const)],
    fields: [
      ...gen3SystemOffsets.mics.flatMap((offset): Parameter[] => [
        ...systemRegions.lineOut.fields
          .slice(0, 3)
          .map((field) => ({ ...field, offset: offset + field.offset - 0x92 })),
        { ...dial('Ambience pre-delay', offset + 3), unit: 'ms' },
        dial('Ambience level', offset + 4),
      ]),
      { ...systemRegions.lineOut.fields[6], offset: gen3SystemOffsets.airFeel },
      { ...systemRegions.lineOut.fields[7], offset: gen3SystemOffsets.customPreset },
      { ...systemRegions.lineOut.fields[8], offset: gen3SystemOffsets.customSwitch },
    ],
  },
  powerAmpIn: { ...systemRegions.powerAmpIn, base: gen3Block(15) },
  usbAudio: {
    base: gen3Block(1),
    length: 5,
    fields: [
      db('To effects', 0, 20),
      usbPercent('Effect output', 1),
      usbPercent('Mix level', 2),
      usbPercent('Dry output', 4),
      menu('USB loopback', 3, switchOptions),
    ],
  },
  midi: {
    base: gen3Block(18),
    length: gen3MidiProgramOffset + midiTargets.length,
    spans: [
      [0, 1],
      [gen3MidiCcOffset, gen3MidiCcTargets.length],
      [gen3MidiProgramOffset, midiTargets.length],
    ],
    fields: [
      systemRegions.midi.fields[0],
      ...midiTargets.map((label, index) => menu(`${label} program`, gen3MidiProgramOffset + index, midiPrograms)),
      ...gen3MidiCcTargets.map((label, index) => menu(`${label} CC`, gen3MidiCcOffset + index, midiCCs)),
    ],
  },
  gafc: { ...systemRegions.gafc, base: gen3Block(17) },
  powerControl: { ...systemRegions.powerControl, base: gen3Block(16) },
}

/** Where the amp keeps a settings section. Sections the model lacks have no fields. */
export function systemRegion(section: SystemSection, model?: KatanaModel): Region {
  if (model?.family === 'mk1') return mk1SystemRegions[section] ?? emptyRegion
  if (model?.family === 'gen3') return gen3SystemRegions[section]
  return systemRegions[section]
}

export function systemFields(section: SystemSection, model?: KatanaModel): Parameter[] {
  const { fields } = systemRegion(section, model)
  if (model?.family === 'mk1') {
    if (section !== 'midi') return fields
    return fields.filter(({ offset }) => {
      if (offset >= mk1MidiProgramOffset) return hasSlot(model, offset - mk1MidiProgramOffset)
      if (offset === mk1MidiCcOffset + 3) return model.effectsLoop
      if (offset >= mk1MidiCcOffset + 5) return model.gaFc
      return true
    })
  }
  if (model?.family === 'gen3' && section === 'midi') {
    return fields.filter(({ offset }) => {
      if (offset >= gen3MidiProgramOffset) return hasSlot(model, offset - gen3MidiProgramOffset)
      if (offset === gen3MidiCcOffset + 5) return model.effectsLoop
      if (offset >= gen3MidiCcOffset + 7) return model.gaFc
      return true
    })
  }
  if (section === 'gafc') return model?.gaFc === false ? [] : fields
  if (section === 'powerControl') return model && !model.artistControls ? [] : fields
  if (section !== 'midi' || !model) return fields
  return fields.filter(({ offset }) => {
    if (offset >= basicMidiLength) return model.gaFc
    if (offset >= midiProgramOffset) return hasSlot(model, offset - midiProgramOffset)
    if (offset === 6) return model.effectsLoop
    if (offset >= 8) return model.gaFc
    return true
  })
}

export function supportsPatchField(model: KatanaModel, block: LiveBlock, offset: number) {
  if (model.family === 'mk1' && mk1DeviceOffset(regions[block].base + offset) === undefined) return false
  if (model.family === 'gen3' && !gen3StoresImageByte(regions[block].base + offset)) return false
  if (block === 'soloDelay') return !!model.artistControls
  if (block === 'loop' || (block === 'routing' && offset === 1)) return model.effectsLoop
  if (block === 'assignments' && !model.gaFc) {
    // The first expression input is the jack on the amp. The others are on the GA-FC.
    return (
      offset === 0 ||
      (offset >= panelKnobOffset && offset < panelKnobOffset + panelKnobTargets.length) ||
      (offset >= expressionInputs[0].parameter && offset < expressionInputs[1].parameter) ||
      offset >= footswitchOffset
    )
  }
  return true
}

const voices = options(['1 voice', '2 voices'])
const harmonies = options([
  '-2oct',
  '-14th',
  '-13th',
  '-12th',
  '-11th',
  '-10th',
  '-9th',
  '-1oct',
  '-7th',
  '-6th',
  '-5th',
  '-4th',
  '-3rd',
  '-2nd',
  'Unison',
  '+2nd',
  '+3rd',
  '+4th',
  '+5th',
  '+6th',
  '+7th',
  '+1oct',
  '+9th',
  '+10th',
  '+11th',
  '+12th',
  '+13th',
  '+14th',
  '+2oct',
  'User',
])
const pitchClasses = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
// Parameter offsets and value encodings from the MkII address map and effect controls.
const modulationFields: Readonly<Record<number, Parameter[]>> = {
  0: [
    // Touch Wah
    menu('Mode', 2, options(['LPF', 'BPF'])),
    menu('Polarity', 3, options(['Down', 'Up'])),
    dial('Sensitivity', 4),
    dial('Frequency', 5),
    dial('Peak', 6),
    dial('Effect level', 8),
    dial('Direct mix', 7),
  ],
  1: [
    // Auto Wah
    menu('Mode', 9, options(['LPF', 'BPF'])),
    dial('Rate', 12),
    dial('Depth', 13),
    dial('Frequency', 10),
    dial('Peak', 11),
    dial('Effect level', 15),
    dial('Direct mix', 14),
  ],
  2: [
    // Pedal Wah
    dial('Pedal position', 17),
    dial('Pedal minimum', 18),
    dial('Pedal maximum', 19),
    dial('Effect level', 20),
    dial('Direct mix', 21),
    menu('Type', 16, options(['Cry Wah', 'VO WAH', 'Fat Wah', 'Light Wah', '7-string Wah', 'Reso Wah'])),
  ],
  3: [
    // Compressor
    dial('Sustain', 23),
    dial('Attack', 24),
    signedDial('Tone', 25),
    dial('Level', 26),
    menu('Type', 22, options(['BOSS Comp', 'HI-BAND', 'Light', 'D-COMP', 'Orange', 'Fat', 'Mild'])),
  ],
  4: [
    // Limiter
    dial('Threshold', 29),
    menu(
      'Ratio',
      30,
      options([
        '1:1',
        '1.2:1',
        '1.4:1',
        '1.6:1',
        '1.8:1',
        '2:1',
        '2.3:1',
        '2.6:1',
        '3:1',
        '3.5:1',
        '4:1',
        '5:1',
        '6:1',
        '8:1',
        '10:1',
        '12:1',
        '20:1',
        '∞:1',
      ]),
    ),
    dial('Attack', 28),
    dial('Release', 31),
    dial('Level', 32),
    menu('Type', 27, options(['BOSS Limiter', 'Rack 160D', 'Vintage Rack U'])),
  ],
  6: [
    // Graphic EQ
    db('31 Hz', 33, 20),
    db('62 Hz', 34, 20),
    db('125 Hz', 35, 20),
    db('250 Hz', 36, 20),
    db('500 Hz', 37, 20),
    db('1 kHz', 38, 20),
    db('2 kHz', 39, 20),
    db('4 kHz', 40, 20),
    db('8 kHz', 41, 20),
    db('16 kHz', 42, 20),
    db('Level', 43, 20),
  ],
  7: [
    // Parametric EQ
    db('Low gain', 45, 20),
    menu('Low cut', 44, lowCut),
    db('Low-mid gain', 48, 20),
    menu('Low-mid frequency', 46, eqFrequencies),
    menu('Low-mid Q', 47, eqQ),
    db('High-mid gain', 51, 20),
    menu('High-mid frequency', 49, eqFrequencies),
    menu('High-mid Q', 50, eqQ),
    db('High gain', 52, 20),
    menu('High cut', 53, highCut),
    db('Level', 54, 20),
  ],
  9: [
    // Guitar Sim
    dial('Body', 59),
    signedDial('Low', 56),
    signedDial('High', 57),
    dial('Level', 58),
    menu('Type', 55, options(['S → H', 'H → S', 'H → HF', 'S → HOLLOW', 'H → HOLLOW', 'S → AC', 'H → AC', 'P → AC'])),
  ],
  10: [
    // Slow Gear
    dial('Sensitivity', 60),
    dial('Rise time', 61),
    dial('Level', 62),
  ],
  12: [
    // Wave Synth
    dial('Cutoff', 64),
    dial('Resonance', 65),
    dial('Synth level', 69),
    dial('Filter sensitivity', 66),
    dial('Filter decay', 67),
    dial('Filter depth', 68),
    dial('Direct mix', 70),
    menu('Wave', 63, options(['Saw', 'Square'])),
  ],
  14: [
    // Octave
    menu('Range', 71, options(['Range 1', 'Range 2', 'Range 3', 'Range 4'])),
    dial('Effect level', 72),
    dial('Direct mix', 73),
  ],
  15: [
    // Pitch Shifter
    menu('Voice 1 mode', 75, options(['Fast', 'Medium', 'Slow', 'Mono'])),
    { label: 'Voice 1 pitch', offset: 76, min: -24, max: 24, bias: 24, unit: 'semitones' },
    signedDial('Voice 1 fine', 77),
    { label: 'Voice 1 pre-delay', offset: 78, min: 0, max: 300, width: 2, unit: 'ms' },
    dial('Voice 1 level', 80),
    menu('Voice 2 mode', 81, options(['Fast', 'Medium', 'Slow', 'Mono'])),
    { label: 'Voice 2 pitch', offset: 82, min: -24, max: 24, bias: 24, unit: 'semitones' },
    signedDial('Voice 2 fine', 83),
    { label: 'Voice 2 pre-delay', offset: 84, min: 0, max: 300, width: 2, unit: 'ms' },
    dial('Voice 2 level', 86),
    dial('Voice 1 feedback', 87),
    dial('Direct mix', 88),
    menu('Voice', 74, voices),
  ],
  16: [
    // Harmonist
    menu('Voice', 89, voices),
    menu('Voice 1 harmony', 90, harmonies),
    dial('Voice 1 level', 93),
    { label: 'Voice 1 pre-delay', offset: 91, min: 0, max: 300, width: 2, unit: 'ms' },
    menu('Voice 2 harmony', 94, harmonies),
    dial('Voice 2 level', 97),
    { label: 'Voice 2 pre-delay', offset: 95, min: 0, max: 300, width: 2, unit: 'ms' },
    dial('Voice 1 feedback', 98),
    dial('Direct mix', 99),
    ...pitchClasses.flatMap((note, index) => [
      { label: `Voice 1 ${note}`, offset: 100 + index, min: -24, max: 24, bias: 24, unit: 'semitones' },
      { label: `Voice 2 ${note}`, offset: 112 + index, min: -24, max: 24, bias: 24, unit: 'semitones' },
    ]),
  ],
  18: [
    // Acoustic Processor
    signedDial('Bass', 125),
    signedDial('Middle', 126),
    menu('Mid frequency', 127, eqFrequencies),
    signedDial('Treble', 128),
    signedDial('Presence', 129),
    dial('Level', 130),
    menu('Type', 124, options(['Small', 'Medium', 'Bright', 'Power'])),
  ],
  19: [
    // Phaser
    dial('Rate', 132),
    dial('Depth', 133),
    dial('Resonance', 135),
    dial('Manual', 134),
    menu('Step rate', 136, options(['Off', ...Array.from({ length: 101 }, (_, value) => String(value))])),
    dial('Effect level', 137),
    dial('Direct mix', 138),
    menu('Type', 131, options(['4-stage', '8-stage', '12-stage', 'BiPHASE'])),
  ],
  20: [
    // Flanger
    dial('Rate', 139),
    dial('Depth', 140),
    dial('Resonance', 142),
    dial('Manual', 141),
    menu(
      'Low cut',
      144,
      options([
        'Flat',
        '55 Hz',
        '110 Hz',
        '165 Hz',
        '200 Hz',
        '280 Hz',
        '340 Hz',
        '400 Hz',
        '500 Hz',
        '630 Hz',
        '800 Hz',
      ]),
    ),
    dial('Effect level', 145),
    dial('Direct mix', 146),
  ],
  21: [
    // Tremolo
    dial('Wave shape', 147),
    dial('Rate', 148),
    dial('Depth', 149),
    dial('Level', 150),
  ],
  22: [
    // Rotary
    dial('Rate', 153),
    dial('Depth', 156),
    dial('Level', 157),
  ],
  23: [
    // Uni-V
    dial('Rate', 158),
    dial('Depth', 159),
    dial('Level', 160),
  ],
  25: [
    // Slicer
    menu('Pattern', 161, options(Array.from({ length: 20 }, (_, index) => 'P' + (index + 1)))),
    dial('Rate', 162),
    dial('Trigger sensitivity', 163),
    dial('Effect level', 164),
    dial('Direct mix', 165),
  ],
  26: [
    // Vibrato
    dial('Rate', 166),
    dial('Depth', 167),
    dial('Level', 170),
  ],
  27: [
    // Ring Mod
    dial('Frequency', 172),
    dial('Effect level', 173),
    dial('Direct mix', 174),
    menu('Mode', 171, options(['Normal', 'Intelligent'])),
  ],
  28: [
    // Humanizer
    menu('Vowel 1', 176, options(['A', 'E', 'I', 'O', 'U'])),
    menu('Vowel 2', 177, options(['A', 'E', 'I', 'O', 'U'])),
    dial('Rate', 179),
    dial('Depth', 180),
    dial('Sensitivity', 178),
    dial('Manual', 181),
    dial('Level', 182),
    menu('Mode', 175, options(['Picking', 'Auto'])),
  ],
  29: [
    // Chorus
    dial('Low rate', 184),
    dial('Low depth', 185),
    { label: 'Low pre-delay', offset: 186, min: 0, max: 40, step: 0.5, unit: 'ms' },
    dial('Low level', 187),
    dial('High rate', 188),
    dial('High depth', 189),
    { label: 'High pre-delay', offset: 190, min: 0, max: 40, step: 0.5, unit: 'ms' },
    dial('High level', 191),
    menu('Crossover frequency', 183, options(centerFrequencies.slice(8, 25))),
    dial('Direct mix', 192),
  ],
  31: [
    // Acoustic Guitar Sim
    dial('Body', 194),
    signedDial('Low', 195),
    signedDial('High', 193),
    dial('Level', 197),
  ],
  35: [
    // Phaser 90E
    menu('Script', 198, switchOptions),
    dial('Speed', 199),
  ],
  36: [
    // Flanger 117E
    dial('Manual', 200),
    dial('Width', 201),
    dial('Speed', 202),
    dial('Regeneration', 203),
  ],
  37: [
    // Wah 95E
    dial('Pedal position', 204),
    dial('Pedal minimum', 205),
    dial('Pedal maximum', 206),
    dial('Effect level', 207),
    dial('Direct mix', 208),
  ],
  38: [
    // DC-30
    dial('Chorus intensity', 211),
    { label: 'Echo repeat rate', offset: 212, min: 40, max: 600, width: 2, unit: 'ms' },
    dial('Echo intensity', 214),
    dial('Echo volume', 215),
    dial('Input volume', 210),
    signedDial('Tone', 216),
    menu('Output', 217, options(['D+E', 'D/E'])),
    menu('Mode', 209, options(['Chorus', 'Echo'])),
  ],
  39: [
    // Heavy Octave
    dial('1-octave level', 218),
    dial('2-octave level', 219),
    dial('Direct mix', 220),
  ],
  40: [
    // Pedal Bend
    dial('Pedal position', 222),
    { label: 'Pitch', offset: 221, min: -24, max: 24, bias: 24, unit: 'semitones' },
    dial('Effect level', 223),
    dial('Direct mix', 224),
  ],
}

export function algorithmParameters(block: LiveBlock, bytes: Uint8Array): Parameter[] {
  if (block === 'mod' || block === 'fx') {
    const fields = modulationFields[bytes[1]] ?? []
    return bytes[1] === 16 ? [...fields, menu('Master key', 753 - regions[block].base, options(pitchClasses))] : fields
  }
  if (block === 'pedal') return pedalFields[bytes[1]] ?? []
  if (block === 'reverb' && bytes[1] === 5) return [dial('Spring color', 11)]
  if (block === 'delay1' || block === 'delay2') return delayModelFields[bytes[1]] ?? [delayHighCut]
  return []
}

export function visibleModulationFields(
  block: 'mod' | 'fx',
  bytes: Uint8Array,
  fields: Parameter[],
  draft?: Record<number, number>,
) {
  const value = (offset: number) => draft?.[offset] ?? bytes[offset]
  switch (bytes[1]) {
    case 9:
      return fields.filter(({ offset }) => offset !== 59 || value(55) >= 3)
    case 15:
      return fields.filter(({ offset }) => offset < 81 || offset > 86 || value(74) === 1)
    case 16: {
      const second = value(89) === 1
      const key = value(753 - regions[block].base)
      return fields.flatMap((field) => {
        const { offset } = field
        if (offset >= 94 && offset <= 97 && !second) return []
        if (offset < 100 || offset > 123) return [field]
        const voice = offset < 112 ? 1 : 2
        if (voice === 1 ? value(90) !== 29 : !second || value(94) !== 29) return []
        const note = pitchClasses[(offset - 100 + key) % 12]
        return [{ ...field, label: `Voice ${voice} ${note}` }]
      })
    }
    case 28:
      return fields.filter(({ offset }) => (offset !== 178 || value(175) === 0) && (offset !== 181 || value(175) === 1))
    case 38:
      return fields.filter(({ offset }) => (value(209) === 1 ? offset !== 211 : offset < 212 || offset > 215))
    default:
      return fields
  }
}

export function expressionLimitFields(
  bytes: Uint8Array,
  input: (typeof expressionInputs)[number],
  effect: number,
): Parameter[] {
  const range = expressionRanges[effect]
  const offset = range.offsets[bytes[input.parameter + effect]]
  const effectFields =
    effect === 0
      ? regions.boost.fields
      : effect === 1
        ? [...delayFields, delayHighCut, ...delayModulation]
        : effect === 2
          ? regions.reverb.fields
          : modulationFields[range.model]
  const assigned =
    offset === -1
      ? dial('Preset', 0)
      : effect === 26 && offset === 49
        ? menu('Master key', 49, options(pitchClasses))
        : effectFields?.find((field) => field.offset === offset)
  if (!assigned) return []
  return [
    { ...assigned, label: 'Heel', offset: input.limits + range.min, width: range.width },
    { ...assigned, label: 'Toe', offset: input.limits + range.min + range.width, width: range.width },
  ]
}

// The selected parameter supplies the range's unit and encoding.
export function expressionRangeAssignment(offset: number) {
  for (const input of expressionInputs) {
    const index = expressionRanges.findIndex((range) => {
      const heel = input.limits + range.min
      return offset === heel || offset === heel + range.width
    })
    if (index >= 0) return input.parameter + index
  }
}

export function parameters(block: LiveBlock, bytes: Uint8Array): Parameter[] {
  if (block === 'eq' || block === 'eq2') {
    const graphic = bytes[1] === 1
    return regions[block].fields.filter(
      ({ offset }) => offset < 2 || offset === eq2PositionOffset || offset >= 13 === graphic,
    )
  }
  if (block === 'assignments') {
    return [
      ...expressionInputs.flatMap((input) =>
        expressionRanges.flatMap((_, effect) => expressionLimitFields(bytes, input, effect)),
      ),
      ...regions.assignments.fields,
    ]
  }
  return [...regions[block].fields, ...algorithmParameters(block, bytes)]
}

/** The fields this Katana offers for a block, with choices it doesn't have removed. */
export function modelParameters(model: KatanaModel, block: LiveBlock, bytes: Uint8Array): Parameter[] {
  const fields = parameters(block, bytes).filter(({ offset }) => supportsPatchField(model, block, offset))
  if (model.family === 'mk1') return fields.map((field) => mk1Field(block, field))
  if (model.family === 'gen3') {
    return [...fields.map((field) => gen3Field(block, field)), ...(block === 'amp' ? gen3AmpFields : [])]
  }
  return fields
}

export function modelOffset(block: LiveBlock) {
  if (block === 'amp') return 0
  if (hasEffectColors(block) || block === 'pedal' || block === 'eq' || block === 'eq2') return 1
}

export function controlNeedsFullPatch(block: LiveBlock, offset: number) {
  return block === 'colors' || block === 'assignments' || offset === modelOffset(block)
}
