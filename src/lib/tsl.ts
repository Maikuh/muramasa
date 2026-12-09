import { channels } from './katana-model.ts'
import { libraryId } from './live-sets.ts'
import type { LiveSet } from './live-sets.ts'
import { mkiiDefaultBytes } from './original-katana-layout.ts'
import { convertOriginalTsl } from './original-katana-tsl.ts'
import { gafcPatchLayout, gen3PatchKey, gen3PatchSize, patchImageLayout, soloDelayLayout } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'
import { hexByte, isHexByte } from './text.ts'

const device = 'KATANA MkII'
const revision = '0002'
const toneStudioPatchLimit = 15
const importPatchLimit = 256

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

const keyFor = (block: string) => `UserPatch%${block}`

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
  if (
    source?.device !== device ||
    !system ||
    !Array.isArray(source.userPatch) ||
    !['0000', '0001', '0002', '0003'].includes(String(source.formatRev))
  ) {
    throw new Error('Choose a Katana MkII All Data Backup (.alb) from Tone Studio.')
  }
  if (source.userPatch.length > channels.length) throw new Error('The backup contains unknown MkII amp slots.')
  const formatRev = String(source.formatRev)
  const patches = source.userPatch.flatMap((patch, slot) => {
    if (patch === null) return []
    const { image, source: metadata, filled } = readMkIIPatch({ paramSet: patch }, slot, formatRev, true)
    // Older revisions omit blocks by design. A current backup with gaps is incomplete.
    return [{ slot, image, source: metadata, filled: formatRev === '0003' ? filled : [] }]
  })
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

function readMkIILiveSet(source: Record<string, unknown> | undefined, fallbackName: string, id: () => string): LiveSet {
  if (source?.device !== device || !['0000', '0001', revision].includes(String(source.formatRev))) {
    throw new Error('Choose a Katana MkII or original Katana Live Set exported from Tone Studio.')
  }
  const [group, ...extra] = Array.isArray(source.data) ? source.data : []
  if (!Array.isArray(group) || !group.length || extra.some((entry) => !Array.isArray(entry) || entry.length)) {
    throw new Error('This file does not contain a MkII Live Set.')
  }
  const formatRev = String(source.formatRev)
  const patches = group.map((cell, index) => {
    const { image, source } = readMkIIPatch(cell, index, formatRev, formatRev !== revision)
    return { id: id(), image, source }
  })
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
  const filled: string[] = []
  for (const { key, size } of patchImageLayout) {
    const stored = params[keyFor(key)]
    const bytes = stored === undefined && fillMissingBlocks && key !== 'PatchName' ? [] : stored
    if (
      !Array.isArray(bytes) ||
      (!fillMissingBlocks && bytes.length < size) ||
      (key === 'PatchName' && bytes.length !== size) ||
      !bytes.slice(0, size).every(isHexByte)
    ) {
      throw new Error(`Patch ${index + 1} has missing or invalid ${key} data.`)
    }
    const supplied = bytes.slice(0, size).map((byte) => Number.parseInt(byte, 16))
    if (supplied.length < size) filled.push(key)
    image[key] = supplied.length < size ? [...supplied, ...mkiiDefaultBytes(key).slice(supplied.length)] : supplied
    if (key === 'Patch_Mk2V2') {
      const delay = bytes.slice(size, size + soloDelayLayout.size)
      if (delay.length === soloDelayLayout.size && delay.every(isHexByte)) {
        image.SoloDelay = delay.map((byte) => Number.parseInt(byte, 16))
      }
    }
  }
  for (const { key, size } of gafcPatchLayout) {
    const stored = params[keyFor(key)]
    if (!Array.isArray(stored) || stored.length < size) continue
    const bytes = stored.slice(0, size)
    if (bytes.every(isHexByte)) image[key] = bytes.map((byte) => Number.parseInt(byte, 16))
  }
  const gen3 = params[keyFor(gen3PatchKey)]
  if (Array.isArray(gen3) && gen3.length === gen3PatchSize && gen3.every(isHexByte)) {
    image[gen3PatchKey] = gen3.map((byte) => Number.parseInt(byte, 16))
  }
  return { image, source: compactSource(item, params, image), filled }
}

// Bytes after the modeled part of a block, kept so exports match the original file.
const tailsKey = 'muramasaTails'
const encodedLayout = [...patchImageLayout, ...gafcPatchLayout, { key: gen3PatchKey, size: gen3PatchSize } as const]

function modeledLength(image: PatchImage, key: string, size: number) {
  // Tone Studio appends Solo Delay to the existing MkII Solo EQ block.
  return size + (key === 'Patch_Mk2V2' ? (image.SoloDelay?.length ?? 0) : 0)
}

// Store only what the image cannot rebuild, which keeps imported Live Sets small in browser storage.
function compactSource(item: Record<string, unknown> | undefined, params: Record<string, unknown>, image: PatchImage) {
  const paramSet = { ...params }
  const tails: Record<string, unknown[]> = {}
  for (const { key, size } of encodedLayout) {
    const stored = paramSet[keyFor(key)]
    if (!image[key] || !Array.isArray(stored)) continue
    delete paramSet[keyFor(key)]
    const tail = stored.slice(modeledLength(image, key, size))
    if (tail.length) tails[key] = tail
  }
  return { ...item, paramSet, ...(Object.keys(tails).length ? { [tailsKey]: tails } : {}) }
}

export function encodeToneStudioPatch(image: PatchImage, source?: Record<string, unknown>) {
  const { [tailsKey]: storedTails, ...metadata } = source ?? {}
  const tails = object(storedTails)
  const original = object(metadata.paramSet)
  const paramSet: Record<string, unknown> = { [keyFor('Status')]: Array(18).fill('00'), ...original }
  for (const { key, size } of encodedLayout) {
    const bytes = image[key]
    if (!bytes) continue
    const paramKey = keyFor(key)
    const delay = key === 'Patch_Mk2V2' ? (image.SoloDelay ?? []) : []
    // Live Sets saved before compaction keep the whole original block in paramSet.
    const legacy = original?.[paramKey]
    const tail = tails?.[key] ?? (Array.isArray(legacy) ? legacy.slice(modeledLength(image, key, size)) : [])
    paramSet[paramKey] = [...bytes.map(hexByte), ...delay.map(hexByte), ...(Array.isArray(tail) ? tail : [])]
  }
  return { memo: '', ...metadata, paramSet }
}

export function exportTsl(set: LiveSet) {
  if (set.patches.length > toneStudioPatchLimit) {
    throw new Error(
      `Tone Studio imports up to ${toneStudioPatchLimit} patches from one Live Set. Split this set before exporting.`,
    )
  }
  return JSON.stringify({
    ...set.source,
    name: set.name,
    device,
    formatRev: revision,
    data: [set.patches.map(({ image, source }) => encodeToneStudioPatch(image, source))],
  })
}
