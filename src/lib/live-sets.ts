import { storedLibrary } from './stored-library.ts'
import { gen3PatchKey, isPatchImage } from './patch-image.ts'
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

// Gen 3 blocks are kept as base64, a third of the size of a JSON number list.
function mapGen3Blocks(value: unknown, convert: (bytes: unknown) => unknown) {
  const set = value as Partial<LiveSet> | null
  if (!set || !Array.isArray(set.patches)) return value
  return {
    ...set,
    patches: set.patches.map((patch) =>
      patch?.image?.[gen3PatchKey] === undefined
        ? patch
        : { ...patch, image: { ...patch.image, [gen3PatchKey]: convert(patch.image[gen3PatchKey]) } },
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
  store: (set) => mapGen3Blocks(set, encodeBase64),
  load: (stored) => mapGen3Blocks(stored, decodeBase64),
})
