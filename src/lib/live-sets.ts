import { isPatchImage } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

export interface LiveSet {
  id: string
  name: string
  patches: Array<{ id: string; image: PatchImage; source?: Record<string, unknown> }>
  source?: Record<string, unknown>
}

const key = 'muramasa.live-sets.v1'

export function libraryId(): string {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function isLiveSet(value: unknown): value is LiveSet {
  if (!value || typeof value !== 'object') return false
  const set = value as Partial<LiveSet>
  return typeof set.id === 'string' && typeof set.name === 'string' && !!set.name.trim()
    && Array.isArray(set.patches) && set.patches.every((patch) =>
      patch && typeof patch.id === 'string' && isPatchImage(patch.image))
}

export function loadLiveSets(storage?: Storage): LiveSet[] {
  try {
    const parsed: unknown = JSON.parse((storage ?? localStorage).getItem(key) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isLiveSet) : []
  } catch {
    return []
  }
}

export function saveLiveSets(sets: LiveSet[], storage: Storage = localStorage) {
  storage.setItem(key, JSON.stringify(sets))
}
