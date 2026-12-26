import { hasSlot } from './katana-model.ts'
import type { KatanaModel } from './katana-model.ts'
import { db, dial, menu, options, switchOptions } from './fields.ts'
import type { Parameter, Region } from './fields.ts'
import { eqBands, eqTypes, gafcExpressionJacks, gafcSwitchFunctions, gafcSwitchJacks } from './mkii.ts'

const systemOffsets = {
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
const primaryStream = 'Primary stream (processed sound)'
const secondaryStream = 'Secondary stream (dry guitar)'
const toComputer = 'Amp to computer'
const toAmp = 'Computer to amp'
type UsbControl = 'toEffects' | 'effectOutput' | 'mixLevel' | 'dryOutput' | 'loopback'
const usbOffsets: Record<UsbControl, number> = { toEffects: 1, effectOutput: 2, mixLevel: 3, dryOutput: 7, loopback: 6 }
function percentGain(percent: number) {
  if (percent === 0) return 'Silent'
  const gain = 20 * Math.log10(percent / 100)
  const sign = gain > 0 ? '+' : gain < 0 ? '−' : ''
  return `Gain ${sign}${Math.abs(gain).toFixed(1)} dB`
}
const usbFields = (offsets: Record<UsbControl, number>, effectOutputReadout?: Parameter['readout']): Parameter[] => [
  { ...db('To effects', offsets.toEffects, 20), group: secondaryStream, hint: toAmp },
  {
    ...usbPercent('Effect output', offsets.effectOutput),
    group: primaryStream,
    hint: toComputer,
    readout: effectOutputReadout,
  },
  { ...usbPercent('Mix level', offsets.mixLevel), group: primaryStream, hint: toAmp },
  { ...usbPercent('Dry output', offsets.dryOutput), group: secondaryStream, hint: toComputer },
  {
    ...menu('USB loopback', offsets.loopback, switchOptions),
    group: primaryStream,
    hint: 'Computer back to computer',
  },
]
const midiProgramOffset = 12
const receiveChannel = menu('Receive channel', 0, options(Array.from({ length: 16 }, (_, index) => String(index + 1))))
const programFields = (first: number) =>
  midiTargets.map((label, index) => menu(`${label} program`, first + index, midiPrograms))
const eqType = (offset: number) => menu('EQ type', offset, eqTypes)
const eqPosition = (offset: number) =>
  menu('EQ position', offset, options(['Input', 'Output', 'Line out', 'Speaker out']))
const eqPreset = (offset: number) => menu('Global EQ preset', offset, options(['Green', 'Red', 'Orange']))
const eqSwitch = (offset: number) => menu('Global EQ', offset, switchOptions)
const micFields = (offset: number): Parameter[] => [
  menu('Mic type', offset, options(['DYN57', 'DYN421', 'CND451', 'CND87', 'RBN121'])),
  { ...dial('Mic distance', offset + 1, 20), unit: 'cm' },
  { ...dial('Mic position', offset + 2, 10), unit: 'cm' },
]
const airFeel = (offset: number) => menu('Air Feel', offset, options(['Rec', 'Live', 'Blend']))
const customMemory = (offset: number) => menu('Custom memory', offset, options(['M1', 'M2']))
const customMic = (offset: number) => menu('Custom mic', offset, switchOptions)
export const basicMidiLength = 21
const eqPresetBases = [0x30, 0x50, 0x70] as const
const micPresetBases = [0x92, 0x98] as const
export const systemRegions = {
  globalEq: {
    base: 0,
    length: 136,
    spans: [[0x10, 1], [0x2e, 1], ...eqPresetBases.map((offset) => [offset, 24] as const)],
    fields: [
      ...eqPresetBases.flatMap((base) => [eqType(base), eqPosition(base + 1), ...eqBands(base)]),
      eqPreset(systemOffsets.eqPreset),
      eqSwitch(systemOffsets.eqSwitch),
    ],
  },
  lineOut: {
    base: 0,
    length: 155,
    spans: [[0x29, 1], [0x90, 2], ...micPresetBases.map((offset) => [offset, 3] as const)],
    fields: [
      ...micPresetBases.flatMap(micFields),
      airFeel(systemOffsets.airFeel),
      customMemory(systemOffsets.customPreset),
      customMic(systemOffsets.customSwitch),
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
    // MkII and Mk1 firmware double Effect output at 200% (+6 dB). Gen 3's is encrypted, so it shows a plain percentage.
    fields: usbFields(usbOffsets, percentGain),
  },
  midi: {
    base: 2 * 128 ** 2,
    length: basicMidiLength + midiGafcTargets.length,
    fields: [
      receiveChannel,
      ...programFields(midiProgramOffset),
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

export const systemSectionTitles: Record<SystemSection, string> = {
  globalEq: 'Global EQ',
  lineOut: 'Line Out',
  powerAmpIn: 'Power Amp In',
  usbAudio: 'USB Audio',
  midi: 'MIDI',
  gafc: 'GA-FC function switches',
  powerControl: 'Power Control',
}
export const systemSections = Object.keys(systemRegions) as SystemSection[]

const mk1MidiTargets = [
  'Booster/Mod',
  'Delay/FX',
  'Reverb',
  'Send/return',
  'Expression pedal',
  'GA-FC EXP 1',
  'GA-FC EXP 2',
]
const mk1MidiCcOffset = 0x10
const mk1MidiProgramOffset = 0x20
// Original Katana amp-wide settings, from Mk1 Tone Studio's system address map.
const mk1SystemRegions: Partial<Record<SystemSection, Region>> = {
  globalEq: {
    base: 0x232,
    length: 25,
    fields: [
      eqSwitch(0),
      eqType(13),
      menu('EQ position', 12, options(['Input', 'Output'])),
      // Bands run from offset 1 and the graphic EQ from offset 14, in MkII order.
      ...eqBands(-1).slice(0, 11),
      ...eqBands(1).slice(11),
    ],
  },
  lineOut: {
    base: 0x230,
    length: 2,
    fields: [airFeel(0), menu('Cabinet resonance', 1, options(['Vintage', 'Modern', 'Deep']))],
  },
  usbAudio: { ...systemRegions.usbAudio, base: 0x50, fields: usbFields(usbOffsets, percentGain) },
  midi: {
    base: 2 * 128 ** 2,
    length: mk1MidiProgramOffset + midiTargets.length,
    spans: [
      [0, 1],
      [mk1MidiCcOffset, mk1MidiTargets.length],
      [mk1MidiProgramOffset, midiTargets.length],
    ],
    fields: [
      receiveChannel,
      ...programFields(mk1MidiProgramOffset),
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
const gen3MidiCcOffset = 256
const gen3MidiProgramOffset = 512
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
          eqPosition(each),
          eqType(each + 1),
          ...eqBands(0).map((field) => ({
            ...field,
            offset:
              field.offset < 13
                ? gen3SystemOffsets.eqParametric[preset] + field.offset - 2
                : gen3SystemOffsets.eqGraphic[preset] + field.offset - 13,
          })),
        ]
      }),
      eqPreset(gen3SystemOffsets.eqPreset),
      eqSwitch(gen3SystemOffsets.eqSwitch),
    ],
  },
  lineOut: {
    base: 0,
    length: gen3Block(15),
    spans: [[gen3SystemOffsets.customPreset, 3], ...gen3SystemOffsets.mics.map((offset) => [offset, 5] as const)],
    fields: [
      ...gen3SystemOffsets.mics.flatMap((offset): Parameter[] => [
        ...micFields(offset),
        { ...dial('Ambience pre-delay', offset + 3), unit: 'ms' },
        dial('Ambience level', offset + 4),
      ]),
      airFeel(gen3SystemOffsets.airFeel),
      customMemory(gen3SystemOffsets.customPreset),
      customMic(gen3SystemOffsets.customSwitch),
    ],
  },
  powerAmpIn: { ...systemRegions.powerAmpIn, base: gen3Block(15) },
  usbAudio: {
    base: gen3Block(1),
    length: 5,
    fields: usbFields({ toEffects: 0, effectOutput: 1, mixLevel: 2, dryOutput: 4, loopback: 3 }),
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
      receiveChannel,
      ...programFields(gen3MidiProgramOffset),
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
  // Without a GA-FC jack, a MkII stops before the controls that belong to it.
  if (section === 'midi' && model?.gaFc === false) return { ...systemRegions.midi, length: basicMidiLength }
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

function gen3VisibleFields(section: SystemSection, fields: Parameter[], byteAt: (offset: number) => number) {
  const offsets = gen3SystemOffsets
  if (section === 'globalEq') {
    const preset = byteAt(offsets.eqPreset)
    const each = offsets.eqEach[preset]
    const bands = byteAt(each + 1) === 1 ? offsets.eqGraphic[preset] : offsets.eqParametric[preset]
    return fields.filter(
      ({ offset }) =>
        offset === offsets.eqSwitch ||
        offset === offsets.eqPreset ||
        offset === each ||
        offset === each + 1 ||
        (offset >= bands && offset < bands + 11),
    )
  }
  if (section !== 'lineOut') return fields
  const custom = byteAt(offsets.customSwitch) === 1
  const mic = offsets.mics[byteAt(offsets.customPreset)]
  return fields.filter(
    ({ offset }) =>
      offset === offsets.customSwitch ||
      offset === (custom ? offsets.customPreset : offsets.airFeel) ||
      (custom && offset >= mic && offset < mic + 5),
  )
}

/** The fields that apply to the section's current choices, such as the selected EQ type. */
export function visibleSystemFields(
  section: SystemSection,
  model: KatanaModel,
  byteAt: (offset: number) => number,
): Parameter[] {
  const fields = systemFields(section, model)
  if (section === 'usbAudio')
    return [primaryStream, secondaryStream].flatMap((stream) => fields.filter(({ group }) => group === stream))
  if (model.family === 'gen3') return gen3VisibleFields(section, fields, byteAt)
  if (model.family === 'mk1') {
    if (section !== 'globalEq') return fields
    // Offsets 1–11 are the parametric bands, 14 onward the graphic EQ.
    const graphic = byteAt(13) === 1
    return fields.filter(({ offset }) => offset === 0 || offset === 12 || offset === 13 || offset >= 14 === graphic)
  }
  if (section === 'globalEq') {
    const preset = eqPresetBases[byteAt(systemOffsets.eqPreset)]
    const graphic = byteAt(preset) === 1
    return [
      ...fields.filter(({ offset }) => offset === systemOffsets.eqSwitch || offset === systemOffsets.eqPreset),
      ...fields.filter(
        ({ offset }) =>
          offset >= preset && offset < preset + 24 && (offset < preset + 2 || offset >= preset + 13 === graphic),
      ),
    ]
  }
  if (section !== 'lineOut') return fields
  const custom = byteAt(systemOffsets.customSwitch) === 1
  const memory = micPresetBases[byteAt(systemOffsets.customPreset)]
  return [
    ...fields.filter(
      ({ offset }) =>
        offset === systemOffsets.customSwitch ||
        offset === (custom ? systemOffsets.customPreset : systemOffsets.airFeel),
    ),
    ...fields.filter(({ offset }) => custom && offset >= memory && offset < memory + 3),
  ]
}
