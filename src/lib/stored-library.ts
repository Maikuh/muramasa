export class LibraryConflictError extends Error {
  constructor() {
    super('Another tab changed this library. The list has been refreshed. Review it and try again.')
  }
}

const storageFullMessage =
  'Browser storage is full. Remove Live Sets, patches, or presets you no longer need, then try again.'

function isQuotaError(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  )
}

type StoredLibrary<T> = { items: T[]; raw: string | null; invalid: number } | { items: T[]; raw: undefined; invalid: 0 }

/** Converts items to and from a more compact stored form. */
export type StoredCodec = { store: (item: unknown) => unknown; load: (stored: unknown) => unknown }
const identity: StoredCodec = { store: (item) => item, load: (stored) => stored }

export function storedLibrary<T extends { id: string }>(
  key: string,
  isItem: (value: unknown) => value is T,
  codec = identity,
) {
  const watchers = new Set<() => void>()
  let last: StoredLibrary<T> | undefined

  function parse(raw: string): StoredLibrary<T> {
    try {
      const data: unknown = JSON.parse(raw)
      if (Array.isArray(data)) {
        const ids = new Set<string>()
        const items = data.map(codec.load).filter((value): value is T => {
          if (!isItem(value) || ids.has(value.id)) return false
          ids.add(value.id)
          return true
        })
        return { items, raw, invalid: data.length - items.length }
      }
    } catch {
      // Keep the original bytes available for recovery.
    }
    return { items: [], raw, invalid: 1 }
  }

  /** Parses the library only when the stored text changed, since every save makes its watchers read again. */
  function read(): StoredLibrary<T> {
    let raw: string | null
    try {
      raw = localStorage.getItem(key)
    } catch {
      return { items: [], raw: undefined, invalid: 0 }
    }
    if (raw === null) return { items: [], raw, invalid: 0 }
    if (last?.raw !== raw) last = parse(raw)
    return last
  }

  async function save(current: StoredLibrary<T>, items: T[], recover = false): Promise<StoredLibrary<T>> {
    if (current.raw === undefined) throw new Error('Browser storage is unavailable.')
    if (current.invalid && !recover) throw new Error('Open the Library to recover unreadable saved data before saving.')
    if (!navigator.locks) throw new Error('Safe library saves require a supported browser on HTTPS or localhost.')
    const raw = JSON.stringify(items.map(codec.store))
    return navigator.locks.request(key, () => {
      if (localStorage.getItem(key) !== current.raw) throw new LibraryConflictError()
      try {
        localStorage.setItem(key, raw)
      } catch (error) {
        throw isQuotaError(error) ? new Error(storageFullMessage, { cause: error }) : error
      }
      const saved: StoredLibrary<T> = { items, raw, invalid: 0 }
      last = saved
      for (const changed of watchers) changed()
      return saved
    })
  }

  // This tab or another one saved this library. Returns a function that stops listening.
  function watch(changed: () => void) {
    const listener = (event: StorageEvent) => {
      if (event.key === key || event.key === null) changed()
    }
    watchers.add(changed)
    window.addEventListener('storage', listener)
    return () => {
      watchers.delete(changed)
      window.removeEventListener('storage', listener)
    }
  }

  return { read, save, watch }
}
