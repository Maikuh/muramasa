import { storedLibrary } from './stored-library.ts'
import { isPatchImage, renamePatchImage } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

export interface LiveSet {
  id: string
  name: string
  patches: Array<{ id: string; image: PatchImage; source?: Record<string, unknown> }>
  source?: Record<string, unknown>
}

const key = 'muramasa.live-sets.v1'

export function libraryId(): string {
  return (
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  )
}

function isLiveSet(value: unknown): value is LiveSet {
  if (!value || typeof value !== 'object') return false
  const set = value as Partial<LiveSet>
  return (
    typeof set.id === 'string' &&
    typeof set.name === 'string' &&
    !!set.name.trim() &&
    Array.isArray(set.patches) &&
    set.patches.every((patch) => patch && typeof patch.id === 'string' && isPatchImage(patch.image)) &&
    new Set(set.patches.map(({ id }) => id)).size === set.patches.length
  )
}

// Patch blocks are kept as base64, a third of the size of a JSON number list. Older saves hold number lists.
function mapPatchBlocks(value: unknown, convert: (bytes: unknown) => unknown) {
  const set = value as Partial<LiveSet> | null
  if (!set || !Array.isArray(set.patches)) return value
  return {
    ...set,
    patches: set.patches.map((patch) =>
      patch?.image && typeof patch.image === 'object'
        ? {
            ...patch,
            image: Object.fromEntries(Object.entries(patch.image).map(([key, bytes]) => [key, convert(bytes)])),
          }
        : patch,
    ),
  }
}

function encodeBase64(bytes: unknown) {
  return Array.isArray(bytes) ? btoa(String.fromCharCode(...(bytes as number[]))) : bytes
}

function decodeBase64(text: unknown) {
  if (typeof text !== 'string') return text
  try {
    return Array.from(atob(text), (letter) => letter.charCodeAt(0))
  } catch {
    return text
  }
}

export const liveSetLibrary = storedLibrary(key, isLiveSet, {
  store: (set) => mapPatchBlocks(set, encodeBase64),
  load: (stored) => mapPatchBlocks(stored, decodeBase64),
})

function updateSet(sets: LiveSet[], setId: string, update: (set: LiveSet) => LiveSet) {
  if (!sets.some(({ id }) => id === setId)) throw new Error('The Live Set was removed. Choose a set and try again.')
  return sets.map((set) => (set.id === setId ? update(set) : set))
}

/** `items` with the one at `from` moved to `to`, unchanged when either is out of range. */
function moved<T>(items: T[], from: number, to: number) {
  if (from < 0 || to < 0 || to >= items.length) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

export function renameSet(sets: LiveSet[], setId: string, name: string) {
  return updateSet(sets, setId, (set) => ({ ...set, name }))
}

export function addPatches(sets: LiveSet[], setId: string, patches: LiveSet['patches']) {
  return updateSet(sets, setId, (set) => ({ ...set, patches: [...set.patches, ...patches] }))
}

export function renamePatch(sets: LiveSet[], setId: string, patchId: string, name: string) {
  return updateSet(sets, setId, (set) => ({
    ...set,
    patches: set.patches.map((patch) =>
      patch.id === patchId ? { ...patch, image: renamePatchImage(patch.image, name) } : patch,
    ),
  }))
}

export function moveSet(sets: LiveSet[], setId: string, direction: number) {
  const index = sets.findIndex(({ id }) => id === setId)
  return moved(sets, index, index + direction)
}

export function movePatch(sets: LiveSet[], setId: string, patchId: string, position: number) {
  return updateSet(sets, setId, (set) => ({
    ...set,
    patches: moved(
      set.patches,
      set.patches.findIndex(({ id }) => id === patchId),
      position,
    ),
  }))
}

/** Moves patches to the end of another set. */
export function transferPatches(sets: LiveSet[], from: string, to: string, patches: LiveSet['patches']) {
  const ids = patches.map(({ id }) => id)
  return addPatches(removePatches(sets, from, ids), to, patches)
}

export function removePatches(sets: LiveSet[], setId: string, patchIds: string[]) {
  return sets.map((set) =>
    set.id === setId ? { ...set, patches: set.patches.filter(({ id }) => !patchIds.includes(id)) } : set,
  )
}
