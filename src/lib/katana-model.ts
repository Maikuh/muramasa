export const channels = [
  'Panel',
  'Bank A · CH 1',
  'Bank A · CH 2',
  'Bank A · CH 3',
  'Bank A · CH 4',
  'Bank B · CH 1',
  'Bank B · CH 2',
  'Bank B · CH 3',
  'Bank B · CH 4',
] as const

export function memoryChannelLabel(slot: number) {
  return slot < 5 ? `A${slot}` : `B${slot - 4}`
}

/** Amps that share a memory map and SysEx model ID. */
export type KatanaFamily = 'mk1' | 'mkii' | 'gen3'

export interface KatanaModel {
  readonly family: KatanaFamily
  readonly name: string
  /** Model name in amp backups. Muramasa's own for Mk1 and Gen 3, since Tone Studio names neither model exactly. */
  readonly backupName?: string
  readonly memorySlots: readonly number[]
  readonly effectsLoop: boolean
  readonly gaFc: boolean
  readonly artistControls?: true
  /** Gen 3 Bloom control on the Head and Artist. */
  readonly bloom?: true
}

const eightMemories = [1, 2, 3, 4, 5, 6, 7, 8] as const
const fourMemories = [1, 2, 5, 6] as const

const mk1Models: Readonly<Partial<Record<number, KatanaModel>>> = {
  0x00: {
    family: 'mk1',
    name: 'Katana-50',
    backupName: 'KATANA-50 Mk1',
    memorySlots: fourMemories,
    effectsLoop: false,
    gaFc: false,
  },
  0x01: {
    family: 'mk1',
    name: 'Katana-100',
    backupName: 'KATANA-100 Mk1',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x02: {
    family: 'mk1',
    name: 'Katana-100/212',
    backupName: 'KATANA-100/212 Mk1',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x03: {
    family: 'mk1',
    name: 'Katana-Head',
    backupName: 'KATANA-HEAD Mk1',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x04: {
    family: 'mk1',
    name: 'Katana-Artist',
    backupName: 'KATANA Artist Mk1',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
}

const mkiiModels: Readonly<Partial<Record<number, KatanaModel>>> = {
  0x05: {
    family: 'mkii',
    name: 'Katana-50 MkII',
    backupName: 'KATANA-50 Mk II',
    memorySlots: fourMemories,
    effectsLoop: false,
    gaFc: false,
  },
  0x06: {
    family: 'mkii',
    name: 'Katana-100 MkII',
    backupName: 'KATANA-100 Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x07: {
    family: 'mkii',
    name: 'Katana-100/212 MkII',
    backupName: 'KATANA-100/212 Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x08: {
    family: 'mkii',
    name: 'Katana-Head MkII',
    backupName: 'KATANA-HEAD Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x09: {
    family: 'mkii',
    name: 'Katana-Artist MkII',
    backupName: 'KATANA Artist Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
    artistControls: true,
  },
  0x0a: {
    family: 'mkii',
    name: 'Katana-50 MkII EX',
    backupName: 'KATANA-50 Mk II EX',
    memorySlots: eightMemories,
    effectsLoop: false,
    gaFc: true,
  },
  0x0b: {
    family: 'mkii',
    name: 'Katana-Artist MkII Head',
    backupName: 'KATANA Artist Mk II HEAD',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
    artistControls: true,
  },
}

const gen3 = (name: string, memorySlots: readonly number[], effectsLoop: boolean, extra: Partial<KatanaModel> = {}) =>
  ({
    family: 'gen3',
    name,
    backupName: name.toUpperCase(),
    memorySlots,
    effectsLoop,
    gaFc: true,
    ...extra,
  }) as KatanaModel

const gen3Models: Readonly<Partial<Record<number, KatanaModel>>> = {
  0x05: gen3('Katana-50 Gen 3', fourMemories, false, { gaFc: false }),
  0x06: gen3('Katana-100 Gen 3', eightMemories, true),
  0x07: gen3('Katana-100/212 Gen 3', eightMemories, true),
  0x08: gen3('Katana-Head Gen 3', eightMemories, true, { bloom: true }),
  0x09: gen3('Katana-Artist Gen 3', eightMemories, true, { artistControls: true, bloom: true }),
  0x0a: gen3('Katana-50 EX Gen 3', eightMemories, false),
  0x0b: gen3('Katana-Artist Head Gen 3', eightMemories, true, { artistControls: true, bloom: true }),
}

export function katanaModel(code: number, family: 'boss' | 'gen3' = 'boss') {
  if (family === 'gen3') return gen3Models[code]
  // Mk1 and MkII answer with the same identity family. Their model codes don't overlap.
  return mk1Models[code] ?? mkiiModels[code]
}

export function katanaBackupModel(name: string) {
  return [...Object.values(mk1Models), ...Object.values(mkiiModels), ...Object.values(gen3Models)].find(
    (model) => model?.backupName === name,
  )
}

export function hasSlot(model: KatanaModel, slot: number) {
  return slot === 0 || model.memorySlots.includes(slot)
}

/** Families without hardware coverage. Writes to them ask for extra confirmation. */
export function isExperimental(model: KatanaModel) {
  return model.family !== 'mkii'
}
