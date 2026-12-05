import { channels, katanaBackupModel } from './katana-model.ts'
import type { KatanaModel } from './katana-model.ts'
import { parameterBytes, parameterValue, systemFields, systemRegions } from './mkii.ts'
import type { SystemSection } from './mkii.ts'
import type { PatchImage } from './patch-image.ts'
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

type BackupBlock = typeof backupSystemLayout[number]['key']
type ModelSpecificBlock = 'GafcSetting' | 'SysPwrAdj'
export type BackupSystemImage = Record<Exclude<BackupBlock, ModelSpecificBlock>, number[]>
  & Partial<Record<ModelSpecificBlock, number[]>>
export type AmpBackupImage = { patches: (PatchImage | null)[]; system: BackupSystemImage; model: KatanaModel }
export type StoredTone = { slot: number; image: PatchImage }
export type BackupSettings = Partial<Record<SystemSection, Record<number, number>>>
export type BackupRestore = { patches: StoredTone[]; settings?: BackupSettings }

export function encodeAmpBackup(tones: (PatchImage | null)[], image: BackupSystemImage, model?: KatanaModel) {
  const system = Object.fromEntries(backupSystemLayout.flatMap(({ key }) => image[key] ? [[
    `System%${key}`,
    image[key].map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()),
  ]] : []))
  const userPatch = tones.map((tone) => tone && encodeToneStudioPatch(tone).paramSet)
  return JSON.stringify({ system, userPatch, formatRev: '0003', device: 'KATANA MkII', model: model?.backupName ?? 'KATANA Mk II' })
}

export function decodeAmpBackup(text: string): BackupRestore {
  const { patches, system, formatRev, model } = readToneStudioBackup(text)
  const sourceModel = katanaBackupModel(model)
  if (patches.some(({ slot }) => slot >= channels.length)) throw new Error('The backup contains an unknown MkII amp slot.')
  const image = new Map<number, number>()
  for (const { key, base, size } of backupSystemLayout) {
    if (key === 'Info') continue
    const raw = system[`System%${key}`]
    if (raw === undefined) continue
    if (!Array.isArray(raw) || !raw.slice(0, size).every(
      (byte) => typeof byte === 'string' && /^[0-7]?[0-9a-f]$/i.test(byte),
    )) {
      throw new Error(`The backup has invalid ${key} settings.`)
    }
    raw.slice(0, size).forEach((byte, offset) => image.set(base + offset, Number.parseInt(byte, 16)))
  }
  // Earlier backups store the first global EQ in the common system block.
  if (formatRev !== '0003' && !Object.hasOwn(system, 'System%SysEq(1)')) {
    for (let offset = 0; offset < 24; offset++) {
      const byte = image.get(0x11 + offset)
      if (byte !== undefined) image.set(0x30 + offset, byte)
    }
  }

  const settings: BackupSettings = {}
  for (const section of backupSettingSections) {
    const { base } = systemRegions[section]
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
  return { patches: patches.map(({ slot, image }) => ({ slot, image })), settings }
}
