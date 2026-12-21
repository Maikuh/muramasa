import assert from 'node:assert/strict'
import { afterEach } from 'bun:test'
import { mkiiAmp } from './mkii-amp.ts'

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')

export function restoreMidiGlobals() {
  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', originalNavigator)
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  })
}

/** Installs mkiiAmp() as the Web MIDI of a Bun test. */
export function mockAmp(modelCode?: number) {
  const mock = mkiiAmp(modelCode)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      requestMIDIAccess: async (options: { sysex: boolean }) => {
        assert.deepEqual(options, { sysex: true })
        return mock.access
      },
    },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true } })

  return mock
}
