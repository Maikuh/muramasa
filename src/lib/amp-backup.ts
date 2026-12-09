import { katanaBackupModel } from './katana-model.ts'
import type { KatanaFamily, KatanaModel } from './katana-model.ts'
import { systemFields, systemRegion, systemRegions } from './mkii.ts'
import { parameterBytes, parameterValue } from './parameter-codec.ts'
import type { SystemSection } from './mkii.ts'
import type { PatchImage } from './patch-image.ts'
import { hexByte, isHexByte } from './text.ts'
import { encodeToneStudioPatch, readToneStudioBackup } from './tsl.ts'

export const backupSystemLayout = [
  { key: 'System', base: 0, size: 46 },
  { key: 'Info', base: 128 ** 2, size: 2 },
  { key: 'Midi', base: systemRegions.midi.base, size: systemRegions.midi.length },
  { key: 'SysEqSel', base: 0x2e, size: 1 },
  { key: 'SysEq(1)', base: 0x30, size: 24 },
  { key: 'SysEq(2)', base: 0x50, size: 24 },
  { key: 'SysEq(3)', base: 0x70, size: 24 },
  { key: 'LineoutCustom', base: 0x90, size: 2 },
  { key: 'LineoutCustomSetting(1)', base: 0x92, size: 3 },
  { key: 'LineoutCustomSetting(2)', base: 0x98, size: 3 },
  { key: 'GafcSetting', base: systemRegions.gafc.base, size: systemRegions.gafc.length },
  { key: 'SysPwrAdj', base: systemRegions.powerControl.base, size: systemRegions.powerControl.length },
] as const

// Muramasa's own blocks for Mk1 amp-wide settings, stored alongside MkII-format patches.
export const mk1BackupSystemLayout = [
  { key: 'Mk1Usb', base: 0x50, size: 8 },
  { key: 'Mk1Setting', base: 0x230, size: 27 },
  { key: 'Mk1Midi', base: 2 * 128 ** 2, size: 0x29 },
] as const

// Muramasa's own blocks for Gen 3 SYSTEM settings, 256 bytes apart as on the amp.
export const gen3BackupSystemLayout = [
  { key: 'Gen3Usb', base: 256, size: 5 },
  { key: 'Gen3GlobalEq', base: 512, size: 2 },
  ...([1, 2, 3] as const).flatMap((preset) => [
    { key: `Gen3GlobalEq(${preset})`, base: (2 + preset) * 256, size: 2 } as const,
    { key: `Gen3GlobalPeq(${preset})`, base: (5 + preset) * 256, size: 11 } as const,
    { key: `Gen3GlobalGe10(${preset})`, base: (8 + preset) * 256, size: 11 } as const,
  ]),
  { key: 'Gen3Lineout', base: 12 * 256, size: 3 },
  { key: 'Gen3Lineout(1)', base: 13 * 256, size: 5 },
  { key: 'Gen3Lineout(2)', base: 14 * 256, size: 5 },
  { key: 'Gen3PowerAmpIn', base: 15 * 256, size: 3 },
  { key: 'Gen3PowerAdjust', base: 16 * 256, size: 1 },
  { key: 'Gen3Gafc', base: 17 * 256, size: 5 },
  { key: 'Gen3MidiChannel', base: 18 * 256, size: 1 },
  { key: 'Gen3MidiCc', base: 19 * 256, size: 19 },
  { key: 'Gen3MidiPc', base: 20 * 256, size: 9 },
] as const

export function backupLayout(model?: KatanaModel): readonly { key: BackupBlock; base: number; size: number }[] {
  if (model?.family === 'gen3') return gen3BackupSystemLayout
  return model?.family === 'mk1' ? mk1BackupSystemLayout : backupSystemLayout
}

export const backupSettingTitles = {
  globalEq: 'Global EQ',
  lineOut: 'Line Out',
  powerAmpIn: 'Power Amp In',
  usbAudio: 'USB Audio',
  midi: 'MIDI',
  gafc: 'GA-FC function switches',
  powerControl: 'Power Control',
} satisfies Record<SystemSection, string>

export const backupSettingSections = Object.keys(backupSettingTitles) as SystemSection[]

type BackupBlock = (
  | typeof backupSystemLayout
  | typeof mk1BackupSystemLayout
  | typeof gen3BackupSystemLayout
)[number]['key']
export type BackupSystemImage = Partial<Record<BackupBlock, number[]>>
export type AmpBackupImage = { patches: (PatchImage | null)[]; system: BackupSystemImage; model: KatanaModel }
type StoredTone = { slot: number; image: PatchImage; filled?: string[] }
type BackupSettings = Partial<Record<SystemSection, Record<number, number>>>
/** `family` is the amp the settings came from; their offsets only apply to that family. */
export type BackupRestore = { patches: StoredTone[]; settings?: BackupSettings; family?: KatanaFamily }

export function encodeAmpBackup(tones: (PatchImage | null)[], image: BackupSystemImage, model?: KatanaModel) {
  const system = Object.fromEntries(
    backupLayout(model).flatMap(({ key }) => {
      const bytes = image[key]
      return bytes ? [[`System%${key}`, bytes.map(hexByte)]] : []
    }),
  )
  const userPatch = tones.map((tone) => tone && encodeToneStudioPatch(tone).paramSet)
  return JSON.stringify({
    system,
    userPatch,
    formatRev: '0003',
    device: 'KATANA MkII',
    model: model?.backupName ?? 'KATANA Mk II',
  })
}

export function decodeAmpBackup(text: string): BackupRestore {
  const { patches, system, formatRev, model } = readToneStudioBackup(text)
  const sourceModel = katanaBackupModel(model)
  const image = new Map<number, number>()
  for (const { key, base, size } of backupLayout(sourceModel)) {
    if (key === 'Info') continue
    const raw = system[`System%${key}`]
    if (raw === undefined) continue
    if (!Array.isArray(raw) || !raw.slice(0, size).every(isHexByte)) {
      throw new Error(`The backup has invalid ${key} settings.`)
    }
    raw.slice(0, size).forEach((byte, offset) => image.set(base + offset, Number.parseInt(byte, 16)))
  }
  // Earlier backups store the first global EQ in the common system block.
  if (
    (!sourceModel || sourceModel.family === 'mkii') &&
    formatRev !== '0003' &&
    !Object.hasOwn(system, 'System%SysEq(1)')
  ) {
    for (let offset = 0; offset < 24; offset++) {
      const byte = image.get(0x11 + offset)
      if (byte !== undefined) image.set(0x30 + offset, byte)
    }
  }

  const settings: BackupSettings = {}
  for (const section of backupSettingSections) {
    const { base } = systemRegion(section, sourceModel)
    const values: Record<number, number> = {}
    for (const field of systemFields(section, sourceModel)) {
      const bytes = Array.from({ length: field.width ?? 1 }, (_, index) => image.get(base + field.offset + index))
      if (bytes.some((byte) => byte === undefined)) continue
      const value = parameterValue(Uint8Array.from(bytes as number[]), { ...field, offset: 0 })
      parameterBytes(field, value)
      values[field.offset] = value
    }
    if (Object.keys(values).length) settings[section] = values
  }
  if (!patches.length && !Object.keys(settings).length) throw new Error('This backup contains no supported amp data.')
  return {
    patches: patches.map(({ slot, image, filled }) => ({ slot, image, filled })),
    settings,
    family: sourceModel?.family ?? 'mkii',
  }
}
