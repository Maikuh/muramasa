import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'bun:test'
import { LibraryConflictError, storedLibrary } from '../src/lib/stored-library.ts'

type Item = { id: string; name: string }
const isItem = (value: unknown): value is Item =>
  typeof value === 'object' && value !== null && typeof (value as Item).id === 'string'

const globals = globalThis as unknown as Record<string, unknown>
const storage = new Map<string, string>()
let setItem: (key: string, value: string) => void
let previous: { localStorage: unknown; locks?: PropertyDescriptor }

function useLocks(available: boolean) {
  if (available)
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: (_: string, task: () => unknown) => Promise.resolve(task()) },
    })
  else Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
}

beforeEach(() => {
  storage.clear()
  previous = { localStorage: globals.localStorage, locks: Object.getOwnPropertyDescriptor(navigator, 'locks') }
  setItem = (key, value) => void storage.set(key, value)
  globals.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => setItem(key, value),
  }
  useLocks(true)
})

afterEach(() => {
  globals.localStorage = previous.localStorage
  if (previous.locks) Object.defineProperty(navigator, 'locks', previous.locks)
  else delete (navigator as unknown as Record<string, unknown>).locks
})

const library = () => storedLibrary<Item>('test.library', isItem)

test('saves and reads items, dropping invalid and repeated entries', async () => {
  await library().save(library().read(), [{ id: 'a', name: 'One' }])
  assert.deepEqual(library().read().items, [{ id: 'a', name: 'One' }])

  storage.set('test.library', JSON.stringify([{ id: 'a', name: 'One' }, { id: 'a', name: 'Copy' }, 3]))
  const read = library().read()
  assert.deepEqual(read.items, [{ id: 'a', name: 'One' }])
  assert.equal(read.invalid, 2)
})

test('keeps unreadable data and refuses to overwrite it unless recovering', async () => {
  storage.set('test.library', '{not json')
  const read = library().read()
  assert.equal(read.invalid, 1)
  await assert.rejects(library().save(read, []), /recover unreadable saved data/)
  assert.equal(storage.get('test.library'), '{not json')
  await library().save(read, [], true)
  assert.equal(storage.get('test.library'), '[]')
})

test('reports unavailable storage', async () => {
  globals.localStorage = {
    getItem: () => {
      throw new DOMException('Denied', 'SecurityError')
    },
  }
  const read = library().read()
  assert.deepEqual(read, { items: [], raw: undefined, invalid: 0 })
  await assert.rejects(library().save(read, []), /storage is unavailable/)
})

test('refuses to save without Web Locks', async () => {
  useLocks(false)
  await assert.rejects(library().save(library().read(), []), /supported browser on HTTPS/)
  assert.equal(storage.has('test.library'), false)
})

test('explains a full storage quota', async () => {
  setItem = () => {
    throw new DOMException('Full', 'QuotaExceededError')
  }
  await assert.rejects(library().save(library().read(), [{ id: 'a', name: 'One' }]), /Browser storage is full/)
})

test('detects a save from another tab', async () => {
  const read = library().read()
  storage.set('test.library', '[]')
  await assert.rejects(library().save(read, []), LibraryConflictError)
})
