import { encodeGen3Patch, exactModelKey, gen3FileDevice, gen3FileRevision } from './gen3-files.ts'
import { katanaBackupModel, katanaModel } from './katana-model.ts'
import type { KatanaFamily, KatanaModel } from './katana-model.ts'
import { mkiiBackupRevision, mkiiFileDevice } from './mkii-files.ts'
import { systemFields, systemRegion, systemRegions, systemSections, systemSectionTitles } from './system-settings.ts'
import { isParameterValue, parameterValue } from './parameter-codec.ts'
import type { SystemSection } from './system-settings.ts'
import type { PatchImage } from './patch-image.ts'
import { hexByte, parseHexBytes } from './text.ts'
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
  { key: 'GafcSetting', base: systemRegions.gafc.base, size: systemRegions.gafc.length, needs: 'gaFc' },
  {
    key: 'SysPwrAdj',
    base: systemRegions.powerControl.base,
    size: systemRegions.powerControl.length,
    needs: 'artistControls',
  },
] as const

// Muramasa's own blocks for Mk1 amp-wide settings, stored alongside MkII-format patches.
const mk1BackupSystemLayout = [
  { key: 'Mk1Usb', base: 0x50, size: 8 },
  { key: 'Mk1Setting', base: 0x230, size: 27 },
  { key: 'Mk1Midi', base: 2 * 128 ** 2, size: 0x29 },
] as const

// Gen 3 SYSTEM blocks by their Tone Studio names, 256 bytes apart as on the amp.
const gen3BackupSystemLayout = [
  { key: 'USB_COM', base: 256, size: 5 },
  { key: 'GLOBAL_COM', base: 512, size: 2 },
  ...([1, 2, 3] as const).map(
    (preset) => ({ key: `GLOBAL_EACH(${preset})`, base: (2 + preset) * 256, size: 2 }) as const,
  ),
  ...([1, 2, 3] as const).map(
    (preset) => ({ key: `GLOBAL_PEQ(${preset})`, base: (5 + preset) * 256, size: 11 }) as const,
  ),
  ...([1, 2, 3] as const).map(
    (preset) => ({ key: `GLOBAL_GE10(${preset})`, base: (8 + preset) * 256, size: 11 }) as const,
  ),
  { key: 'LINEOUT_COM', base: 12 * 256, size: 3 },
  { key: 'LINEOUT(1)', base: 13 * 256, size: 5 },
  { key: 'LINEOUT(2)', base: 14 * 256, size: 5 },
  { key: 'POWERAMPIN', base: 15 * 256, size: 3 },
  { key: 'POWERADJUST', base: 16 * 256, size: 1, needs: 'artistControls' },
  { key: 'GAFC', base: 17 * 256, size: 5, needs: 'gaFc' },
  { key: 'MIDI_COM', base: 18 * 256, size: 1 },
  { key: 'MIDI_CC', base: 19 * 256, size: 19 },
  { key: 'MIDI_PC', base: 20 * 256, size: 9 },
] as const
const gen3BackupModel = 'KATANA3'

interface BackupSystemRegion {
  key: BackupBlock
  base: number
  size: number
  /** The hardware the block belongs to. Amps without it don't have the block. */
  needs?: 'gaFc' | 'artistControls'
}

export function backupLayout(model?: KatanaModel): readonly BackupSystemRegion[] {
  if (model?.family === 'gen3') return gen3BackupSystemLayout
  return model?.family === 'mk1' ? mk1BackupSystemLayout : backupSystemLayout
}

/** The backup blocks this amp has. */
export function capturedBackupLayout(model: KatanaModel) {
  return backupLayout(model)
    .filter(({ needs }) => !needs || model[needs])
    .map((region) => (region.key === 'Midi' ? { ...region, size: systemRegion('midi', model).length } : region))
}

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
export type BackupRestore = {
  patches: StoredTone[]
  settings?: BackupSettings
  family?: KatanaFamily
  /** Settings left out because the file holds a value Muramasa can't restore. */
  skipped?: string[]
}

const systemKey = (key: string, family?: KatanaFamily) => (family === 'gen3' ? `SYSTEM%${key}` : `System%${key}`)

export function encodeAmpBackup(tones: (PatchImage | null)[], image: BackupSystemImage, model?: KatanaModel) {
  const system = Object.fromEntries(
    backupLayout(model).flatMap(({ key }) => {
      const bytes = image[key]
      return bytes ? [[systemKey(key, model?.family), bytes.map(hexByte)]] : []
    }),
  )
  if (model?.family === 'gen3') {
    return JSON.stringify({
      system,
      userPatch: tones.map((tone) => tone && encodeGen3Patch(tone)),
      formatRev: gen3FileRevision,
      device: gen3FileDevice,
      model: gen3BackupModel,
      [exactModelKey]: model.backupName,
    })
  }
  const userPatch = tones.map((tone) => tone && encodeToneStudioPatch(tone).paramSet)
  return JSON.stringify({
    system,
    userPatch,
    formatRev: mkiiBackupRevision,
    device: mkiiFileDevice,
    model: model?.backupName ?? 'KATANA Mk II',
  })
}

// Tone Studio backups do not say which Gen 3 they came from. The Artist has every setting.
const fullGen3Model = () => katanaModel(0x09, 'gen3')

export function decodeAmpBackup(text: string): BackupRestore {
  const { patches, system, formatRev, model, exactModel } = readToneStudioBackup(text)
  const sourceModel =
    model === gen3BackupModel ? (katanaBackupModel(exactModel) ?? fullGen3Model()) : katanaBackupModel(model)
  const image = new Map<number, number>()
  for (const { key, base, size } of backupLayout(sourceModel)) {
    if (key === 'Info') continue
    const raw = system[systemKey(key, sourceModel?.family)]
    if (raw === undefined) continue
    const bytes = parseHexBytes(raw, size)
    if (!bytes) throw new Error(`The backup has invalid ${key} settings.`)
    bytes.forEach((byte, offset) => image.set(base + offset, byte))
  }
  // Earlier backups store the first global EQ in the common system block.
  if (
    (!sourceModel || sourceModel.family === 'mkii') &&
    formatRev !== mkiiBackupRevision &&
    !Object.hasOwn(system, 'System%SysEq(1)')
  ) {
    for (let offset = 0; offset < 24; offset++) {
      const byte = image.get(0x11 + offset)
      if (byte !== undefined) image.set(0x30 + offset, byte)
    }
  }

  const settings: BackupSettings = {}
  const skipped: string[] = []
  for (const section of systemSections) {
    const { base } = systemRegion(section, sourceModel)
    const values: Record<number, number> = {}
    for (const field of systemFields(section, sourceModel)) {
      const bytes = Array.from({ length: field.width ?? 1 }, (_, index) => image.get(base + field.offset + index))
      if (bytes.some((byte) => byte === undefined)) continue
      const value = parameterValue(Uint8Array.from(bytes as number[]), { ...field, offset: 0 })
      if (isParameterValue(field, value)) values[field.offset] = value
      else skipped.push(`${systemSectionTitles[section]}: ${field.label}`)
    }
    if (Object.keys(values).length) settings[section] = values
  }
  if (!patches.length && !Object.keys(settings).length) throw new Error('This backup contains no supported amp data.')
  return {
    patches: patches.map(({ slot, image, filled }) => ({ slot, image, filled })),
    settings,
    skipped,
    family: sourceModel?.family ?? 'mkii',
  }
}
