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

export interface KatanaModel {
  readonly name: string
  readonly backupName: string
  readonly memorySlots: readonly number[]
  readonly effectsLoop: boolean
  readonly gaFc: boolean
  readonly directRecall?: true
  readonly artistControls?: true
}

const eightMemories = [1, 2, 3, 4, 5, 6, 7, 8] as const
const fourMemories = [1, 2, 5, 6] as const

const models: Readonly<Partial<Record<number, KatanaModel>>> = {
  0x05: {
    name: 'Katana-50 MkII',
    backupName: 'KATANA-50 Mk II',
    memorySlots: fourMemories,
    effectsLoop: false,
    gaFc: false,
    directRecall: true,
  },
  0x06: {
    name: 'Katana-100 MkII',
    backupName: 'KATANA-100 Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x07: {
    name: 'Katana-100/212 MkII',
    backupName: 'KATANA-100/212 Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x08: {
    name: 'Katana-Head MkII',
    backupName: 'KATANA-HEAD Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
  },
  0x09: {
    name: 'Katana-Artist MkII',
    backupName: 'KATANA Artist Mk II',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
    artistControls: true,
  },
  0x0a: {
    name: 'Katana-50 MkII EX',
    backupName: 'KATANA-50 Mk II EX',
    memorySlots: eightMemories,
    effectsLoop: false,
    gaFc: true,
  },
  0x0b: {
    name: 'Katana-Artist MkII Head',
    backupName: 'KATANA Artist Mk II HEAD',
    memorySlots: eightMemories,
    effectsLoop: true,
    gaFc: true,
    artistControls: true,
  },
}

export function katanaModel(code: number) {
  return models[code]
}

export function katanaBackupModel(name: string) {
  return Object.values(models).find((model) => model?.backupName === name)
}

export function hasSlot(model: KatanaModel, slot: number) {
  return slot === 0 || model.memorySlots.includes(slot)
}
