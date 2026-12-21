import { gen3PatchAddress, gen3StoredRanges } from '../../src/lib/gen3.ts'
import { gen3ModelId, setData, unpack7 } from '../../src/lib/sysex.ts'
import type { Address } from '../../src/lib/sysex.ts'

const patchSize = 80 * 256
const name = (text: string) => Array.from(text.padEnd(16), (letter) => letter.charCodeAt(0))

/** Gen 3 patch bytes for a few known values, at Gen 3 patch offsets. */
export function gen3Patch(label: string) {
  const patch = new Uint8Array(patchSize)
  patch.set(name(label), 0)
  // COLOR: booster green, mod red, fx yellow, delay green, reverb red.
  patch.set([0, 1, 2, 0, 1], 512)
  // AMP: gain 70, volume 60, then type Lead with the preamp variation.
  patch.set([70, 60, 50, 50, 50, 50, 1, 3, 40, 1], 768)
  // Mod color red is FX(2): Chorus. Its FX_DETAIL(2) starts at 3840.
  patch[2304] = 23
  // Delay color green: DELAY(1) is Tape Echo with 500 ms.
  patch.set([4, 0, 1, 15, 4], 5120)
  // Reverb color red: REVERB(2) is Spring.
  patch[6912] = 3
  // Contour preset 2.
  patch[8192] = 2
  return patch
}

// A Katana-100 Gen 3 that answers each read with one message and pushes the patch block by block after a switch.
export function gen3Amp() {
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
  const temporary = gen3Patch('Gen 3 lead')
  const stored = Array.from({ length: 10 }, (_, index) => gen3Patch(`Stored ${index}`))
  const system = new Uint8Array(21 * 256)
  // Global EQ on with preset Red, whose graphic EQ is selected.
  system.set([1, 1], 512)
  system.set([1, 1], 1024)
  system.set([24, 24, 30], 2560)
  // Line out: custom memory 2, Air Feel Live, custom mic on.
  system.set([1, 1, 1], 3072)
  system.set([2, 10, 5, 20, 40], 3584)
  system.set([20, 50, 25, 0, 50], 256)
  system[4608] = 3
  system.set([15, 16, 17, 18, 19, 20, 21, 22, 23, 24], 4864)
  system.set([4, 0, 1, 2, 3, 5, 6, 7, 8], 5120)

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
      reply([0xf0, 0x7e, 0, 6, 2, 0x41, 0x07, 3, 0, 0, 0x06, 0, 0, 0, 0xf7])
      return
    }
    const address = bytes.slice(7, 11) as unknown as Address
    const [high, middle, low, offset] = address
    const payload = bytes.slice(11, -2)
    // PATCH(n) sits n × 16 × 128² above the temporary patch at 20 00 00 00.
    const fromPatch = (high - 0x20) * 128 ** 3 + middle * 128 ** 2 + low * 128 + offset
    const index = Math.floor(fromPatch / (16 * 128 ** 2))
    const patch = high >= 0x20 && high < 0x30 ? (index ? stored[index - 1] : temporary) : undefined
    const memory = high === 0x10 ? system : patch
    const linear = high === 0x10 ? middle * 128 ** 2 + low * 128 + offset : fromPatch % (16 * 128 ** 2)
    if (bytes[6] === 0x11) {
      const size = unpack7(Uint8Array.from(payload))
      let data: number[]
      if (high === 0x7f) data = [1]
      else if (high === 0 && middle === 0 && low === 0) data = [amp.channel >> 4, amp.channel & 15]
      else data = Array.from(memory!.slice(linear, linear + size))
      reply(setData(0, address, data, gen3ModelId))
    } else if (high === 0x7f && middle === 0 && low === 1 && offset === 0) {
      amp.channel = payload[1]
      temporary.set(stored[amp.channel])
      reply(setData(0, [0, 0, 0, 0], [0, amp.channel], gen3ModelId))
      for (const [from, to] of gen3StoredRanges)
        reply(setData(0, gen3PatchAddress(from), Array.from(temporary.subarray(from, to)), gen3ModelId))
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
    notify: reply,
    writes: () => amp.sent.filter((message) => message[6] === 0x12 && message[7] >= 0x20 && message[7] < 0x30),
  }
}

/** Installs gen3Amp() as the Web MIDI of a Bun test. */
export function mockGen3() {
  const mock = gen3Amp()
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { requestMIDIAccess: async () => mock.access },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true } })
  return mock
}
