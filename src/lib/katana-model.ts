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
  readonly backupName: string
  readonly memorySlots: readonly number[]
  readonly effectsLoop: boolean
  readonly gaFc: boolean
  readonly artistControls?: true
}

const eightMemories = [1, 2, 3, 4, 5, 6, 7, 8] as const
const fourMemories = [1, 2, 5, 6] as const

function defineModel(
  family: KatanaFamily,
  name: string,
  backupName: string,
  memorySlots: readonly number[],
  effectsLoop: boolean,
  extra: Partial<KatanaModel> = {},
): KatanaModel {
  return { family, name, backupName, memorySlots, effectsLoop, gaFc: true, ...extra }
}

type ModelTable = Readonly<Partial<Record<number, KatanaModel>>>

const mk1Models: ModelTable = {
  0x00: defineModel('mk1', 'Katana-50', 'KATANA-50 Mk1', fourMemories, false, { gaFc: false }),
  0x01: defineModel('mk1', 'Katana-100', 'KATANA-100 Mk1', eightMemories, true),
  0x02: defineModel('mk1', 'Katana-100/212', 'KATANA-100/212 Mk1', eightMemories, true),
  0x03: defineModel('mk1', 'Katana-Head', 'KATANA-HEAD Mk1', eightMemories, true),
  0x04: defineModel('mk1', 'Katana-Artist', 'KATANA Artist Mk1', eightMemories, true),
}

const artist = { artistControls: true } as const

const mkiiModels: ModelTable = {
  0x05: defineModel('mkii', 'Katana-50 MkII', 'KATANA-50 Mk II', fourMemories, false, { gaFc: false }),
  0x06: defineModel('mkii', 'Katana-100 MkII', 'KATANA-100 Mk II', eightMemories, true),
  0x07: defineModel('mkii', 'Katana-100/212 MkII', 'KATANA-100/212 Mk II', eightMemories, true),
  0x08: defineModel('mkii', 'Katana-Head MkII', 'KATANA-HEAD Mk II', eightMemories, true),
  0x09: defineModel('mkii', 'Katana-Artist MkII', 'KATANA Artist Mk II', eightMemories, true, artist),
  0x0a: defineModel('mkii', 'Katana-50 MkII EX', 'KATANA-50 Mk II EX', eightMemories, false),
  0x0b: defineModel('mkii', 'Katana-Artist MkII Head', 'KATANA Artist Mk II HEAD', eightMemories, true, artist),
}

const gen3 = (name: string, memorySlots: readonly number[], effectsLoop: boolean, extra?: Partial<KatanaModel>) =>
  defineModel('gen3', name, name.toUpperCase(), memorySlots, effectsLoop, extra)

const gen3Models: ModelTable = {
  0x05: gen3('Katana-50 Gen 3', fourMemories, false, { gaFc: false }),
  0x06: gen3('Katana-100 Gen 3', eightMemories, true),
  0x07: gen3('Katana-100/212 Gen 3', eightMemories, true),
  0x08: gen3('Katana-Head Gen 3', eightMemories, true),
  0x09: gen3('Katana-Artist Gen 3', eightMemories, true, artist),
  0x0a: gen3('Katana-50 EX Gen 3', eightMemories, false),
  0x0b: gen3('Katana-Artist Head Gen 3', eightMemories, true, artist),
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

/** Families nobody has confirmed on a real amp. Writes to them ask for extra confirmation. */
export function isExperimental(model: KatanaModel) {
  return model.family === 'mk1'
}
