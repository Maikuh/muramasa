import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { KatanaSession } from '../src/lib/katana.ts'
import { pack7, parseData, requestData, setData } from '../src/lib/sysex.ts'
import type { Address } from '../src/lib/sysex.ts'
import { delayFor, tapTempo } from '../src/lib/tempo.ts'

const delay1 = [0x60, 0, 5, 2] as const
const delay2 = [0x60, 0, 5, 0x22] as const
const delay1Write = [0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x12, 0x60, 0, 5, 2, 3, 0x74, 0x22, 0xf7]
const delay2Write = [0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x12, 0x60, 0, 5, 0x22, 2, 0x77, 0, 0xf7]

test('Roland frames match workspace bench packets and reject malformed data', () => {
  assert.deepEqual(setData(0, delay1, pack7(500, 2)), delay1Write)
  assert.deepEqual(setData(0, delay2, pack7(375, 2)), delay2Write)
  assert.deepEqual(requestData(0, delay1, 2), [
    0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x11, 0x60, 0, 5, 2, 0, 0, 0, 2, 0x17, 0xf7,
  ])
  assert.deepEqual(parseData(Uint8Array.from(delay2Write), 0, delay2, 2), Uint8Array.of(2, 0x77))
  assert.equal(parseData(Uint8Array.from(delay2Write), 1, delay2, 2), undefined)
  assert.equal(parseData(Uint8Array.from(delay2Write), 0, delay1, 2), undefined)
  assert.equal(parseData(Uint8Array.from(delay2Write.slice(0, -1)), 0, delay2, 2), undefined)
  const corrupt = Uint8Array.from(delay2Write)
  corrupt[12]++
  assert.equal(parseData(corrupt, 0, delay2, 2), undefined)
})

test('tempo derives both delays and rejects out-of-range taps', () => {
  assert.equal(delayFor(120, 1), 500)
  assert.equal(delayFor(120, 0.75), 375)
  assert.equal(delayFor(30, 2), 4000)
  assert.equal(tapTempo([490, 500, 510, 85]), 120)
  assert.equal(tapTempo([65, 8000]), undefined)
})

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')

afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', originalNavigator)
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

function mockAmp() {
  class Port extends EventTarget {
    name = 'KATANA'
    state = 'connected'
    async open() { return this }
    async close() { return this }
  }

  const amp = {
    channel: 5,
    version: 8,
    holdWrites: false,
    preamp: [8, 38, 0, 56, 48, 62, 42, 64],
    delays: [[1, 0, 3, 0x58], [1, 0, 2, 0x60]],
    sent: [] as number[][],
  }

  const input = new Port()
  const output = new Port()
  const reply = (bytes: number[]) => queueMicrotask(() => {
    const event = new Event('midimessage')
    Object.defineProperty(event, 'data', { value: Uint8Array.from(bytes) })
    input.dispatchEvent(event)
  })
  const send = (bytes: number[]) => {
    amp.sent.push(bytes)
    if (bytes[1] === 0x7e) {
      reply([0xf0, 0x7e, 0, 6, 2, 0x41, 0x33, 3, 0, 0, 1, 1, 0, 0, 0xf7])
      return
    }
    const [high, middle, low, offset] = bytes.slice(8, 12)
    const address: Address = [high, middle, low, offset]
    const payload = bytes.slice(12, -2)
    if (bytes[7] === 0x11) {
      const data = {
        '127,0,0,0': [amp.version],
        '0,1,0,0': [0, amp.channel],
        '96,0,0,0': [...'USB Test Patch  '].map((letter) => letter.charCodeAt(0)),
        '96,0,0,33': amp.preamp,
        '96,0,5,0': amp.delays[0],
        '96,0,5,32': amp.delays[1],
      }[address.join(',')]
      assert.ok(data, `Unexpected read at ${address}`)
      reply(setData(0, address, data))
    } else if (high === 0x60 && !amp.holdWrites) {
      if (low === 5) amp.delays[offset === 2 ? 0 : 1].splice(2, 2, ...payload)
      else amp.preamp[offset - 0x21] = payload[0]
    }
  }

  const access = Object.assign(new EventTarget(), {
    sysexEnabled: true,
    inputs: new Map([['editor', input], ['control', Object.assign(new Port(), { name: 'KATANA CTRL' })]]),
    outputs: new Map([['editor', Object.assign(output, { send })]]),
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: {
      requestMIDIAccess: async (options: { sysex: boolean }) => {
        assert.deepEqual(options, { sysex: true })
        return access
      },
    },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true } })

  return {
    amp,
    writes: () => amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x60),
    unplug() {
      input.state = 'disconnected'
      output.state = 'disconnected'
      access.dispatchEvent(new Event('statechange'))
    },
  }
}

test('USB session reads the active patch and verifies amp and delay edits', async () => {
  const { amp, writes } = mockAmp()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    let patch = await session.snapshot()
    assert.equal(patch.name, 'USB Test Patch')
    assert.equal(patch.channel, 'Bank B · CH 1')
    assert.equal(patch.amp.type, 8)
    assert.equal(patch.delays.delay1.time, 472)
    patch = await session.applyAmp('gain', 45, patch)
    assert.equal(patch.amp.gain, 45)
    patch = await session.applyDelay('delay1', 500, patch)
    patch = await session.applyDelay('delay2', 375, patch)
    assert.equal(patch.delays.delay1.time, 500)
    assert.equal(patch.delays.delay2.time, 375)
    assert.deepEqual(writes(), [setData(0, [0x60, 0, 0, 0x22], [45]), delay1Write, delay2Write])
  } finally {
    session.close()
  }
  assert.deepEqual(amp.sent.at(-1), setData(0, [0x7f, 0, 0, 1], [0]))
})

test('USB session rejects stale channels, switched algorithms, and writes without readback', async () => {
  const { amp, writes } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    const patch = await session.snapshot()
    amp.channel = 6
    await assert.rejects(session.applyDelay('delay1', 500, patch), /changed channels/)
    amp.channel = 5
    amp.delays[0][1] = 7
    await assert.rejects(session.applyDelay('delay1', 500, patch), /Digital/)
    amp.preamp[1] = 55
    await assert.rejects(session.applyAmp('gain', 45, patch), /amp settings changed/)
    assert.equal(writes().length, 0)
    amp.delays[0][1] = 0
    amp.holdWrites = true
    await assert.rejects(session.applyDelay('delay1', 500, patch), /could not be verified/)
    assert.deepEqual(writes(), [delay1Write])
  } finally {
    session.close()
  }
})

test('USB session stops on a different protocol and handles unplug', async () => {
  const { amp, writes, unplug } = mockAmp()
  amp.version = 5
  await assert.rejects(KatanaSession.connect(() => {}), /protocol \(08\)/)
  assert.equal(writes().length, 0)
  amp.version = 8
  let disconnected = false
  const session = await KatanaSession.connect(() => { disconnected = true })
  const reading = session.snapshot()
  unplug()
  await assert.rejects(reading, /disconnected/)
  assert.equal(disconnected, true)
})
