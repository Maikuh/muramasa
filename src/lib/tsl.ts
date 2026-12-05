import { libraryId } from './live-sets.ts'
import type { LiveSet } from './live-sets.ts'
import { patchImageLayout } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

const device = 'KATANA MkII'
const revision = '0002'
export const toneStudioPatchLimit = 15
const legacyDefaults: Partial<Record<keyof PatchImage, number[]>> = {
  'Fx(1)': [36, 50, 100, 0],
  'Fx(2)': [36, 50, 100, 0],
  Patch_1: [...Array(35).fill(0), 50, 0, 0, 7, 1, 50],
  KnobAsgn: [0],
  ExpPedalAsgn: [0],
  ExpPedalAsgnMinMax: [0, 100],
  GafcExp1Asgn: [0],
  GafcExp1AsgnMinMax: [0, 100],
  GafcExp2Asgn: [0],
  GafcExp2AsgnMinMax: [0, 100],
  FsAsgn: [0, 1],
  Patch_Mk2V2: [0, 0, 0, 24, 13, 1, 24, 24, 14, 24],
  'Contour(1)': [0, 50],
  'Contour(2)': [0, 50],
  'Contour(3)': [0, 50],
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

const keyFor = (block: string) => `UserPatch%${block}`
const hex = (byte: number) => byte.toString(16).padStart(2, '0').toUpperCase()

export function importTsl(text: string, fallbackName: string, id = libraryId): LiveSet {
  let source: Record<string, unknown> | undefined
  try {
    source = object(JSON.parse(text.replace(/^\uFEFF/, '')))
  } catch {
    throw new Error('This file is not valid Tone Studio JSON.')
  }
  if (source?.device !== device || !['0000', '0001', revision].includes(String(source.formatRev))) {
    throw new Error('Choose a KATANA MkII Live Set exported in Tone Studio revision 0000, 0001, or 0002.')
  }
  const [group, ...extra] = Array.isArray(source.data) ? source.data : []
  if (!Array.isArray(group) || !group.length || extra.some((entry) => !Array.isArray(entry) || entry.length)) {
    throw new Error('This file does not contain a MkII Live Set.')
  }
  const patches = group.map((cell, index) => {
    const item = object(cell)
    const params = { ...object(item?.paramSet) }
    if (source.formatRev === '0000') {
      // The first MkII file revision stores Patch_2 after byte 96 of Patch_1.
      const combined = params[keyFor('Patch_1')]
      if (Array.isArray(combined)) {
        params[keyFor('Patch_1')] = combined.slice(0, 50)
        params[keyFor('Patch_2')] = combined.slice(96)
      }
    }
    const image = {} as PatchImage
    for (const { key, size } of patchImageLayout) {
      const stored = params[keyFor(key)]
      const defaults = source.formatRev !== revision ? legacyDefaults[key] ?? [] : []
      const bytes = stored === undefined && defaults.length === size ? [] : stored
      const append = Array.isArray(bytes) && bytes.length === size - defaults.length ? defaults : []
      if (!Array.isArray(bytes) || bytes.length + append.length < size || !bytes.slice(0, size).every(
        (byte) => typeof byte === 'string' && /^[0-7]?[0-9a-f]$/i.test(byte),
      )) {
        throw new Error(`Patch ${index + 1} has missing or invalid ${key} data.`)
      }
      image[key] = [...bytes.slice(0, size).map((byte) => Number.parseInt(byte, 16)), ...append]
    }
    return { id: id(), image, source: { ...item, paramSet: params } }
  })
  const { data: _data, ...metadata } = source
  const name = (typeof source.name === 'string' && source.name.trim()) || fallbackName || 'Imported Live Set'
  return { id: id(), name, source: metadata, patches }
}

export function exportTsl(set: LiveSet) {
  if (set.patches.length > toneStudioPatchLimit) {
    throw new Error(`Tone Studio imports up to ${toneStudioPatchLimit} patches from one Live Set. Split this set before exporting.`)
  }
  return JSON.stringify({
    ...set.source,
    name: set.name,
    device,
    formatRev: revision,
    data: [set.patches.map(({ image, source }) => {
      const original = object(source?.paramSet)
      const paramSet = { [keyFor('Status')]: Array(18).fill('00'), ...original }
      for (const { key, size } of patchImageLayout) {
        const paramKey = keyFor(key)
        const stored = original?.[paramKey]
        const end = Array.isArray(stored) ? stored.slice(size) : []
        paramSet[paramKey] = [...image[key].map(hex), ...end]
      }
      return { memo: '', ...source, paramSet }
    })],
  })
}
