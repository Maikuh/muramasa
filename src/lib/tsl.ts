import { libraryId } from './live-sets.ts'
import type { LiveSet } from './live-sets.ts'
import { mkiiDefaultBytes } from './original-katana-layout.ts'
import { convertOriginalTsl } from './original-katana-tsl.ts'
import { patchImageLayout } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

const device = 'KATANA MkII'
const revision = '0002'
const toneStudioPatchLimit = 15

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
  if (source?.device === 'GT') source = convertOriginalTsl(source)
  if (source?.device !== device || !['0000', '0001', revision].includes(String(source.formatRev))) {
    throw new Error('Choose a Katana MkII or original Katana Live Set exported from Tone Studio.')
  }
  const [group, ...extra] = Array.isArray(source.data) ? source.data : []
  if (!Array.isArray(group) || !group.length || extra.some((entry) => !Array.isArray(entry) || entry.length)) {
    throw new Error('This file does not contain a MkII Live Set.')
  }
  const legacy = source.formatRev !== revision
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
      const bytes = stored === undefined && legacy && key !== 'PatchName' ? [] : stored
      if (!Array.isArray(bytes) || (!legacy && bytes.length < size) || (key === 'PatchName' && bytes.length !== size)
        || !bytes.slice(0, size).every((byte) => typeof byte === 'string' && /^[0-7]?[0-9a-f]$/i.test(byte))) {
        throw new Error(`Patch ${index + 1} has missing or invalid ${key} data.`)
      }
      const supplied = bytes.slice(0, size).map((byte) => Number.parseInt(byte, 16))
      image[key] = supplied.length < size ? [...supplied, ...mkiiDefaultBytes(key).slice(supplied.length)] : supplied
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
