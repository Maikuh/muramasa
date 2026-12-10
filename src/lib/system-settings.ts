import { hasSlot } from './katana-model.ts'
import type { KatanaModel } from './katana-model.ts'
import { db, dial, menu, options, switchOptions } from './fields.ts'
import type { Parameter, Region } from './fields.ts'
import { eqBands, eqTypes, gafcExpressionJacks, gafcSwitchFunctions, gafcSwitchJacks } from './mkii.ts'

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
