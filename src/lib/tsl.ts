import { channels } from './katana-model.ts'
import { libraryId } from './live-sets.ts'
import type { LiveSet } from './live-sets.ts'
import { mkiiDefaultBytes } from './original-katana-layout.ts'
import { convertOriginalTsl } from './original-katana-tsl.ts'
import { gafcPatchLayout, patchImageLayout, soloDelayLayout } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

const device = 'KATANA MkII'
const revision = '0002'
const toneStudioPatchLimit = 15
const importPatchLimit = 256

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

const keyFor = (block: string) => `UserPatch%${block}`
const hex = (byte: number) => byte.toString(16).padStart(2, '0').toUpperCase()
const isHex = (byte: unknown): byte is string => typeof byte === 'string' && /^[0-7]?[0-9a-f]$/i.test(byte)

function parseFile(text: string) {
  try {
    return object(JSON.parse(text.replace(/^\uFEFF/, '')))
  } catch {
    throw new Error('This file is not valid Tone Studio JSON.')
  }
}

export function importTsl(text: string, fallbackName: string, id = libraryId): LiveSet {
  const source = parseFile(text)
  const group = source?.device === 'GT' ? source.patchList : Array.isArray(source?.data) ? source.data[0] : undefined
  if (Array.isArray(group) && group.length > importPatchLimit) {
    throw new Error(`A Live Set can contain up to ${importPatchLimit} imported patches.`)
  }
  return readMkIILiveSet(source?.device === 'GT' ? convertOriginalTsl(source) : source, fallbackName, id)
}

export function readToneStudioBackup(text: string) {
  const source = parseFile(text)
  const system = object(source?.system)
  if (source?.device !== device || !system || !Array.isArray(source.userPatch)
    || !['0000', '0001', '0002', '0003'].includes(String(source.formatRev))) {
    throw new Error('Choose a Katana MkII All Data Backup (.alb) from Tone Studio.')
  }
  if (source.userPatch.length > channels.length) throw new Error('The backup contains unknown MkII amp slots.')
  const formatRev = String(source.formatRev)
  const patches = source.userPatch.flatMap((patch, slot) => patch === null ? [] : [
    { slot, ...readMkIIPatch({ paramSet: patch }, slot, formatRev, true) },
  ])
  return { system, formatRev, patches, model: typeof source.model === 'string' ? source.model : '' }
}

export function importToneStudioBackup(text: string, fallbackName: string, id = libraryId): LiveSet {
  const { patches } = readToneStudioBackup(text)
  if (!patches.length) throw new Error('This backup contains no tones to import.')
  return {
    id: id(),
    name: fallbackName || 'Imported Amp Backup',
    patches: patches.map(({ image, source }) => ({ id: id(), image, source })),
  }
}

function readMkIILiveSet(
  source: Record<string, unknown> | undefined,
  fallbackName: string,
  id: () => string,
): LiveSet {
  if (source?.device !== device || !['0000', '0001', revision].includes(String(source.formatRev))) {
    throw new Error('Choose a Katana MkII or original Katana Live Set exported from Tone Studio.')
  }
  const [group, ...extra] = Array.isArray(source.data) ? source.data : []
  if (!Array.isArray(group) || !group.length || extra.some((entry) => !Array.isArray(entry) || entry.length)) {
    throw new Error('This file does not contain a MkII Live Set.')
  }
  const formatRev = String(source.formatRev)
  const patches = group.map((cell, index) => ({
    id: id(), ...readMkIIPatch(cell, index, formatRev, formatRev !== revision),
  }))
  const { data: _data, ...metadata } = source
  const name = (typeof source.name === 'string' && source.name.trim()) || fallbackName || 'Imported Live Set'
  return { id: id(), name, source: metadata, patches }
}

function readMkIIPatch(cell: unknown, index: number, formatRev: string, fillMissingBlocks: boolean) {
  const item = object(cell)
  const params = { ...object(item?.paramSet) }
  if (formatRev === '0000') {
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
    const bytes = stored === undefined && fillMissingBlocks && key !== 'PatchName' ? [] : stored
    if (!Array.isArray(bytes) || (!fillMissingBlocks && bytes.length < size) || (key === 'PatchName' && bytes.length !== size)
      || !bytes.slice(0, size).every(isHex)) {
      throw new Error(`Patch ${index + 1} has missing or invalid ${key} data.`)
    }
    const supplied = bytes.slice(0, size).map((byte) => Number.parseInt(byte, 16))
    image[key] = supplied.length < size ? [...supplied, ...mkiiDefaultBytes(key).slice(supplied.length)] : supplied
    if (key === 'Patch_Mk2V2') {
      const delay = bytes.slice(size, size + soloDelayLayout.size)
      if (delay.length === soloDelayLayout.size && delay.every(isHex)) {
        image.SoloDelay = delay.map((byte) => Number.parseInt(byte, 16))
      }
    }
  }
  for (const { key, size } of gafcPatchLayout) {
    const stored = params[keyFor(key)]
    if (!Array.isArray(stored) || stored.length < size) continue
    const bytes = stored.slice(0, size)
    if (bytes.every(isHex)) image[key] = bytes.map((byte) => Number.parseInt(byte, 16))
  }
  return { image, source: { ...item, paramSet: params } }
}

export function encodeToneStudioPatch(image: PatchImage, source?: Record<string, unknown>) {
  const original = object(source?.paramSet)
  const paramSet: Record<string, unknown> = { [keyFor('Status')]: Array(18).fill('00'), ...original }
  for (const { key, size } of [...patchImageLayout, ...gafcPatchLayout]) {
    const bytes = image[key]
    if (!bytes) continue
    const paramKey = keyFor(key)
    const stored = original?.[paramKey]
    // Tone Studio appends Solo Delay to the existing MkII Solo EQ block.
    const delay = key === 'Patch_Mk2V2' ? image.SoloDelay ?? [] : []
    const end = Array.isArray(stored) ? stored.slice(size + delay.length) : []
    paramSet[paramKey] = [...bytes.map(hex), ...delay.map(hex), ...end]
  }
  return { memo: '', ...source, paramSet }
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
    data: [set.patches.map(({ image, source }) => encodeToneStudioPatch(image, source))],
  })
}
