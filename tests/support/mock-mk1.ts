import { mk1DeviceOffset } from '../../src/lib/mk1.ts'
import { setData, unpack7 } from '../../src/lib/sysex.ts'
import type { Address } from '../../src/lib/sysex.ts'

// An original Katana-100 that answers each read with one message.
export function mk1Amp() {
  class Port extends EventTarget {
    name = 'KATANA'
    state = 'connected'
    async open() {
      return this
    }
    async close() {
      return this
    }
  }
  const amp = { channel: 1, sent: [] as number[][] }
  const temporary = new Uint8Array(3 * 2048)
  const stored = Array.from({ length: 9 }, () => new Uint8Array(3 * 2048))
  const system = new Uint8Array(2048)
  const midi = new Uint8Array(128)
  system.set([10, 100, 50, 0, 0, 1, 50], 0x51)
  // Air Feel Live, cabinet Modern, then the global EQ with the graphic EQ selected.
  system.set([1, 1, 1, 0, 20, 10, 1, 20, 18, 1, 20, 20, 8, 20, 0, 1], 0x230)
  system.fill(24, 0x240, 0x24b)
  midi.set([3], 0)
  midi.set([1, 2, 3, 4, 5, 6, 7], 0x10)
  midi.set([0, 1, 2, 3, 4, 5, 6, 7, 8], 0x20)
  const setImage = (memory: Uint8Array, offset: number, values: number[]) =>
    values.forEach((value, index) => (memory[mk1DeviceOffset(offset + index)!] = value))
  const name = (text: string) => Array.from(text.padEnd(16), (letter) => letter.charCodeAt(0))
  setImage(temporary, 0, name('Mk1 lead'))
  setImage(temporary, 0x21, [24, 70, 50])
  // Chain pattern 3 on the Mk1.
  setImage(temporary, 800, [2])
  stored.forEach((memory, slot) => setImage(memory, 0, name(`Stored ${slot}`)))

  const input = new Port()
  const output = new Port()
  const reply = (bytes: number[]) =>
    queueMicrotask(() => {
      const event = new Event('midimessage')
      Object.defineProperty(event, 'data', { value: Uint8Array.from(bytes) })
      input.dispatchEvent(event)
    })
  const send = (bytes: number[]) => {
    amp.sent.push(bytes)
    if (bytes[1] === 0x7e) {
      reply([0xf0, 0x7e, 0, 6, 2, 0x41, 0x33, 3, 0, 0, 0x01, 0, 0, 0, 0xf7])
      return
    }
    const address = bytes.slice(8, 12) as unknown as Address
    const [high, middle, low, offset] = address
    const linear = low * 128 + offset
    const payload = bytes.slice(12, -2)
    const memory =
      high === 0x60
        ? temporary
        : high === 0x10
          ? stored[middle]
          : high === 0 && middle === 0
            ? system
            : high === 0 && middle === 2
              ? midi
              : undefined
    if (bytes[7] === 0x11) {
      const size = unpack7(Uint8Array.from(payload))
      let data: number[]
      if (high === 0x7f) data = [5]
      else if (high === 0 && middle === 1 && low === 0) data = [0, amp.channel]
      else data = Array.from(memory!.slice(linear, linear + size))
      reply(setData(0, address, data))
    } else if (high === 0 && middle === 1 && low === 0) {
      amp.channel = payload[1]
      reply(setData(0, [0, 1, 0, 0], [0, amp.channel]))
    } else if (memory) {
      memory.set(payload, linear)
    }
  }
  const access = Object.assign(new EventTarget(), {
    sysexEnabled: true,
    inputs: new Map([['editor', input]]),
    outputs: new Map([['editor', Object.assign(output, { send })]]),
  })
  return {
    access,
    amp,
    temporary,
    stored,
    system,
    midi,
    notify: reply,
    writes: () => amp.sent.filter((message) => message[7] === 0x12 && (message[8] === 0x60 || message[8] === 0x10)),
  }
}

/** Installs mk1Amp() as the Web MIDI of a Bun test. */
export function mockMk1() {
  const mock = mk1Amp()
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { requestMIDIAccess: async () => mock.access },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true } })
  return mock
}
