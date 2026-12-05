import assert from 'node:assert/strict'
import { afterEach, test } from 'bun:test'
import { KatanaSession, channels, usbUnavailableReason } from '../src/lib/katana.ts'
import { pack7, parseData, requestData, setData } from '../src/lib/sysex.ts'
import type { Address } from '../src/lib/sysex.ts'
import { delayFor, tapTempo } from '../src/lib/tempo.ts'
import { canMoveChainBlock, moveChainBlock, signalChain } from '../src/lib/mkii.ts'
import type { BypassBlock } from '../src/lib/mkii.ts'
import { factoryTones, loadLibrary, saveLibrary } from '../src/lib/tones.ts'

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
    channel: 5, version: 8, holdWrites: false, rejectRecall: false,
    droppedRecallReads: [] as string[], sent: [] as number[][], sentAt: [] as number[],
  }
  const liveMemory = new Uint8Array(1986)
  const systemMemory = new Uint8Array(155)
  liveMemory.set([0, 11, 50, 50, 50, 0, 50, 60, 0], 0x10)
  liveMemory.set([8, 38, 10, 56, 48, 62, 42, 64], 0x21)
  liveMemory.set([1, 29], 128)
  liveMemory.set([45, 50, 2, 55, 48, 52, 2, 60, 90], 128 + 184)
  liveMemory.set([0, 3], 384)
  liveMemory.set([50, 55, 50, 65], 384 + 23)
  liveMemory.set([1, 0, 3, 0x58, 32, 8, 40, 100], 640)
  liveMemory.set([1, 0, 2, 0x60, 28, 8, 32, 100], 672)
  liveMemory.set([1, 4, 29, 0, 0, 14, 8, 8, 38, 100], 704)
  liveMemory.set([1, 37, 0], 742)
  liveMemory.set([1, 0, 1, 0], 800)
  liveMemory.set([11, 13, 14, 29, 19, 20, 3, 0, 21, 0, 7, 8, 4, 5, 3, 0, 8, 10, 2, 1, 0, 0, 0, 0, 0, 0], 804)
  liveMemory[835] = 1
  liveMemory.set([1, 50], 1968)
  liveMemory.set([2, 50], 1976)
  liveMemory.set([3, 50], 1984)
  systemMemory[0x29] = 1
  for (const base of [0x30, 0x50, 0x70]) {
    systemMemory.set([0, 1, 4, 20, 12, 2, 18, 23, 1, 20, 20, 14, 20], base)
    systemMemory.fill(24, base + 13, base + 24)
  }
  systemMemory.set([2, 3, 4], 0x92)
  systemMemory.set([2, 4, 6], 0x98)

  const input = new Port()
  const output = new Port()

  const reply = (bytes: number[]) => queueMicrotask(() => {
    const event = new Event('midimessage')
    Object.defineProperty(event, 'data', { value: Uint8Array.from(bytes) })
    input.dispatchEvent(event)
  })

  const encodedName = (name: string) => Array.from(name.padEnd(16).slice(0, 16), (letter) => letter.charCodeAt(0))
  let dropReads = new Set<string>()
  const send = (bytes: number[]) => {
    amp.sent.push(bytes)
    amp.sentAt.push(performance.now())
    if ((bytes[0] & 0xf0) === 0xc0) {
      if (!amp.rejectRecall) {
        amp.channel = [1, 2, 3, 4, 0, 5, 6, 7, 8][bytes[1]]
        dropReads = new Set(amp.droppedRecallReads)
        if (dropReads.size) {
          reply(setData(0, [0, 1, 0, 0], [0, amp.channel]))
          reply(setData(0, [0x60, 0, 0, 0], Array.from(liveMemory.subarray(0, 241))))
        }
      }
      return
    }
    if (bytes[1] === 0x7e) {
      reply([0xf0, 0x7e, 0, 6, 2, 0x41, 0x33, 3, 0, 0, 1, 1, 0, 0, 0xf7])
      return
    }
    const [high, middle, low, offset] = bytes.slice(8, 12)
    const address: Address = [high, middle, low, offset]
    const payload = bytes.slice(12, -2)
    const linear = low * 128 + offset
    if (bytes[7] === 0x11) {
      if (dropReads.delete(address.join(','))) return
      const size = payload[3]
      let data: number[] | undefined
      if (high === 0x7f) data = [amp.version]
      else if (high === 0 && middle === 1) data = [0, amp.channel]
      else if (high === 0 && middle === 0) data = Array.from(systemMemory.slice(linear, linear + size))
      else if (high === 0x10) data = encodedName(`Stored patch ${middle}`)
      else if (high === 0x60 && linear === 0) data = encodedName(`Current patch ${amp.channel}`)
      else if (high === 0x60) data = Array.from(liveMemory.slice(linear, linear + size))
      assert.ok(data, `Unexpected read at ${address}`)
      reply(setData(0, address, data))
    } else if (high === 0x60 && !amp.holdWrites) {
      liveMemory.set(payload, linear)
      // MkII color commands load the selected model into the effect block.
      if (payload.length === 1) {
        const colorGroups = [[825, 804, 0x10], [826, 807, 128], [827, 810, 384],
          [828, 813, 640], [829, 816, 704], [829, 819, 672]]
        for (const [selector, assignments, base] of colorGroups) {
          const assigned = assignments + liveMemory[selector]
          if (linear === selector || linear === assigned) liveMemory[base + 1] = liveMemory[assigned]
          if (linear === base + 1) liveMemory[assigned] = payload[0]
        }
      }
    } else if (high === 0 && middle === 0 && !amp.holdWrites) {
      systemMemory.set(payload, linear)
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
    amp, liveMemory, systemMemory,
    writes: () => amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x60),
    unplug() {
      input.state = 'disconnected'
      output.state = 'disconnected'
      access.dispatchEvent(new Event('statechange'))
    },
  }
}

test('USB patch reads and writes amplifier, both digital delays, and algorithm-specific fields', async () => {
  const { amp, writes } = mockAmp()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    let patch = await session.snapshot()
    assert.equal(patch.name, 'Current patch 5')
    assert.equal(patch.channel, 'Bank B · CH 1')
    assert.equal(patch.patch.amp[0], 8)
    assert.equal(patch.patch.delay1[3], 0x58)
    patch = await session.apply('amp', { 1: 45 }, patch)
    assert.equal(patch.patch.amp[1], 45)
    patch = await session.apply('delay1', { 2: 500 }, patch)
    patch = await session.apply('delay2', { 2: 375 }, patch)
    patch = await session.apply('mod', { 184: 60 }, patch)
    patch = await session.apply('fx', { 23: 70 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0, 0x22], [45]), delay1Write, delay2Write,
      setData(0, [0x60, 0, 2, 0x38], [60]), setData(0, [0x60, 0, 3, 0x17], [70]),
    ])
    assert.equal(patch.patch.mod[184], 60)
    assert.equal(patch.patch.fx[23], 70)
  } finally {
    session.close()
  }
  assert.deepEqual(amp.sent.at(-1), setData(0, [0x7f, 0, 0, 1], [0]))
})

test('both delay blocks expose the same tempo time field for every supported model', async () => {
  const { writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    for (const block of ['delay1', 'delay2'] as const) {
      for (const model of [0, 1, 2, 6, 7, 8, 9, 10]) {
        patch = await device.apply(block, { 1: model }, patch)
        patch = await device.apply(block, { 2: 375 + model }, patch)
        const wireAddress = block === 'delay1' ? delay1 : delay2
        assert.deepEqual(writes().at(-1), setData(0, wireAddress, pack7(375 + model, 2)))
      }
    }
  } finally {
    device.close()
  }
})

test('effect colors switch and assign models, with Reverb and Delay 2 sharing a selector', async () => {
  const { writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('colors', { 10: 8 }, patch)
    assert.equal(patch.patch.colors[10], 8)
    assert.equal(patch.patch.delay1[1], 0)
    patch = await device.apply('colors', { 24: 1 }, patch)
    assert.equal(patch.patch.delay1[1], 8)
    assert.equal(patch.patch.delay2[1], 0)
    patch = await device.apply('colors', { 10: 7 }, patch)
    assert.equal(patch.patch.delay1[1], 7)
    patch = await device.apply('colors', { 25: 1 }, patch)
    assert.equal(patch.patch.reverb[1], 5)
    assert.equal(patch.patch.delay2[1], 8)
    assert.equal(patch.patch.delay1[1], 7)
    patch = await device.apply('colors', { 19: 2 }, patch)
    assert.equal(patch.patch.colors[19], 2)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 6, 0x2e], [8]), setData(0, [0x60, 0, 6, 0x3c], [1]),
      setData(0, [0x60, 0, 6, 0x2e], [7]), setData(0, [0x60, 0, 6, 0x3d], [1]),
      setData(0, [0x60, 0, 6, 0x37], [2]),
    ])
  } finally {
    device.close()
  }
})

test('USB preflight distinguishes insecure pages, missing Web MIDI and denied SysEx', async () => {
  let requested = false
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: false } })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    async requestMIDIAccess(options: MIDIOptions) {
      requested = true
      assert.deepEqual(options, { sysex: true })
      throw new DOMException('Permission denied', 'NotAllowedError')
    },
  } })
  await assert.rejects(KatanaSession.connect(() => {}), /HTTPS or localhost/)
  assert.equal(requested, false)

  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true } })
  await assert.rejects(KatanaSession.connect(() => {}), /Allow MIDI with SysEx.*Firefox/)
  assert.equal(requested, true)

  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
  assert.match(usbUnavailableReason()!, /needs Web MIDI/)
  await assert.rejects(KatanaSession.connect(() => {}), /needs Web MIDI/)
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    requestMIDIAccess: async () => ({ sysexEnabled: false }),
  } })
  await assert.rejects(KatanaSession.connect(() => {}), /Allow MIDI with SysEx/)
})

test('the session serializes whole operations and spaces out parameter writes', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const [patch, names] = await Promise.all([device.snapshot(), device.channelNames()])
    assert.equal(names[5], 'Stored patch 5')
    const firstName = amp.sent.findIndex((packet) => packet[8] === 0x10)
    assert.ok(firstName >= 0)
    assert.ok(amp.sent.slice(firstName).every((packet) => packet[8] !== 0x60))

    const first = device.setBlockEnabled('boost', true, patch)
    const second = device.setBlockEnabled('mod', false, patch)
    await Promise.all([first, second])
    const times = amp.sentAt.filter((_, index) => amp.sent[index][7] === 0x12 && amp.sent[index][8] === 0x60)
    assert.equal(times.length, 2)
    assert.ok(times[1] - times[0] >= 23, 'Parameter writes should be at least 25 ms apart, allowing timer precision')
  } finally {
    device.close()
  }
})

test('USB recalls Panel and all eight named memories using the Katana program map', async () => {
  const { amp, writes } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    const names = await session.channelNames()
    assert.deepEqual(names, ['Panel', ...Array.from({ length: 8 }, (_, index) => `Stored patch ${index + 1}`)])
    for (let slot = 0; slot < channels.length; slot++) {
      const patch = await session.recall(slot, 3)
      assert.equal(patch.slot, slot)
      assert.equal(patch.name, `Current patch ${slot}`)
    }
    assert.deepEqual(amp.sent.filter((msg) => msg[0] === 0xc2).map((msg) => msg[1]), [4, 0, 1, 2, 3, 5, 6, 7, 8])
    assert.equal(writes().length, 0)
    amp.rejectRecall = true
    await assert.rejects(session.recall(2), /did not confirm the channel change/)
  } finally {
    session.close()
  }
})

test('bank recall retries dropped readbacks without resending Program Change', async () => {
  const { amp } = mockAmp()
  amp.droppedRecallReads = ['0,1,0,0', '96,0,0,0']
  const session = await KatanaSession.connect(() => {})
  try {
    const patch = await session.recall(1)
    assert.equal(patch.slot, 1)
    assert.equal(patch.name, 'Current patch 1')
    assert.equal(patch.patch.amp[1], 38)
    assert.deepEqual(amp.sent.filter((message) => message[0] === 0xc0), [[0xc0, 0]])
  } finally {
    session.close()
  }
})

test('USB edits noise suppressor and chain fields at the bench-verified addresses', async () => {
  const { writes } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    let patch = await session.snapshot()
    const oldChain = signalChain(patch.patch.routing)
    assert.ok(oldChain.indexOf('mod') < oldChain.indexOf('amp'))
    patch = await session.apply('ns', { 0: 0, 1: 48, 2: 30 }, patch)
    patch = await session.apply('routing', { 0: 0, 1: 1, 2: 0, 3: 1 }, patch)
    assert.deepEqual([...patch.patch.ns], [0, 48, 30])
    assert.deepEqual([...patch.patch.routing], [0, 1, 0, 1])
    assert.deepEqual(signalChain(patch.patch.routing), ['ns', 'boost', 'eq', 'amp', 'pedal', 'mod', 'fx', 'delay1', 'delay2', 'reverb', 'loop'])
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 5, 0x66], [0]), setData(0, [0x60, 0, 5, 0x67], [48]),
      setData(0, [0x60, 0, 5, 0x68], [30]), setData(0, [0x60, 0, 6, 0x20], [0]),
      setData(0, [0x60, 0, 6, 0x21], [1]), setData(0, [0x60, 0, 6, 0x22], [0]),
      setData(0, [0x60, 0, 6, 0x23], [1]),
    ])
  } finally {
    session.close()
  }
})

test('quick bypass writes the switch byte for each block without rereading the patch', async () => {
  const { amp, writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  const targets: [BypassBlock, Address][] = [
    ['boost', [0x60, 0, 0, 0x10]], ['mod', [0x60, 0, 1, 0]],
    ['fx', [0x60, 0, 3, 0]], ['delay1', [0x60, 0, 5, 0]],
    ['delay2', [0x60, 0, 5, 0x20]], ['reverb', [0x60, 0, 5, 0x40]],
    ['ns', [0x60, 0, 5, 0x66]], ['eq', [0x60, 0, 0, 0x40]],
    ['pedal', [0x60, 0, 5, 0x50]], ['loop', [0x60, 0, 5, 0x62]],
  ]
  try {
    const startingPatch = await device.snapshot()
    let patch = startingPatch
    const originalMemory = liveMemory.slice()
    const start = amp.sent.length
    for (const [block] of targets) {
      const enabled = startingPatch.patch[block][0] === 0
      patch = await device.setBlockEnabled(block, enabled, patch)
      assert.equal(patch.patch[block][0], Number(enabled))
      assert.deepEqual(patch.patch[block].slice(1), startingPatch.patch[block].slice(1))
    }
    const packets = targets.map(([block, address]) => setData(0, address, [Number(!startingPatch.patch[block][0])]))
    assert.deepEqual(writes(), packets)
    assert.ok(amp.sent.slice(start).filter((packet) => packet[7] === 0x11 && packet[8] === 0x60).every(
      (packet) => targets.some(([, address]) => address.every((byte, index) => packet[8 + index] === byte))
        && packet[15] === 1,
    ))
    for (const [, [, , page, byte]] of targets) originalMemory[page * 128 + byte] ^= 1
    assert.deepEqual(liveMemory, originalMemory)
  } finally {
    device.close()
  }
})

test('quick bypass fails on a changed channel, stale switch or unacknowledged write', async () => {
  const { amp, liveMemory, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const patch = await device.snapshot()
    amp.channel++
    await assert.rejects(device.setBlockEnabled('boost', true, patch), /changed channels/)
    amp.channel = patch.slot
    liveMemory[0x10] = 1
    await assert.rejects(device.setBlockEnabled('boost', true, patch), /block changed/)
    assert.equal(writes().length, 0)
    liveMemory[0x10] = 0
    amp.holdWrites = true
    await assert.rejects(device.setBlockEnabled('boost', true, patch), /different value/)
    assert.deepEqual(writes(), [setData(0, [0x60, 0, 0, 0x10], [1])])
  } finally {
    device.close()
  }
})

test('Sneaky Amp and cabinet edits target the temporary patch and preserve inactive contour presets', async () => {
  const { writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('amp', { 0: 18 }, patch)
    patch = await device.apply('cabinet', { 0: 1, 1: 1, 45: 2, 1186: 0, 1187: -12 }, patch)
    assert.equal(patch.patch.amp[0], 18)
    assert.deepEqual(Array.from(patch.patch.cabinet.slice(1186, 1188)), [0, 38])
    assert.equal(patch.patch.cabinet[1179], 50)
    assert.equal(patch.patch.cabinet[1195], 50)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0, 0x21], [18]),
      setData(0, [0x60, 0, 0x0f, 0x38], [0]), setData(0, [0x60, 0, 0x0f, 0x39], [38]),
      setData(0, [0x60, 0, 6, 0x43], [2]), setData(0, [0x60, 0, 6, 0x17], [1]),
      setData(0, [0x60, 0, 6, 0x16], [1]),
    ])
    await assert.rejects(device.apply('amp', { 0: 26 }, patch), /Unsupported amp type/)
  } finally {
    device.close()
  }
})

test('Global EQ and Line Out verify system writes independently of channels and reject stale settings', async () => {
  const { amp, writes, systemMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const settings = await device.settings()
    const start = amp.sent.length
    amp.channel = 7
    const eq = await device.applySettings('globalEq', { 0x10: 1, 0x2e: 1, 0x50: 1, 0x5d: -6 }, settings.globalEq)
    assert.equal(eq[0x5d], 18)
    assert.equal(eq[0x3d], 24)
    const lineOut = await device.applySettings('lineOut', { 0x90: 1, 0x91: 1, 0x98: 4, 0x99: 10 }, settings.lineOut)
    assert.deepEqual([...lineOut.subarray(0x98)], [4, 10, 6])
    assert.equal(amp.sent.slice(start).some((msg) => msg[9] !== 0 || msg[8] !== 0), false)
    assert.equal(writes().length, 0)
    assert.deepEqual(amp.sent.slice(start).filter((msg) => msg[7] === 0x12), [
      setData(0, [0, 0, 0, 0x50], [1]), setData(0, [0, 0, 0, 0x5d], [18]),
      setData(0, [0, 0, 0, 0x2e], [1]), setData(0, [0, 0, 0, 0x10], [1]),
      setData(0, [0, 0, 1, 0x18], [4]), setData(0, [0, 0, 1, 0x19], [10]),
      setData(0, [0, 0, 1, 0x11], [1]), setData(0, [0, 0, 1, 0x10], [1]),
    ])
    systemMemory[0x29] = 2
    const before = amp.sent.filter((msg) => msg[7] === 0x12).length
    await assert.rejects(device.applySettings('lineOut', { 0x92: 1 }, lineOut), /settings changed/)
    await assert.rejects(device.applySettings('globalEq', { 0x29: 1 }, eq), /support that control/)
    assert.equal(amp.sent.filter((msg) => msg[7] === 0x12).length, before)
  } finally {
    device.close()
  }
})

test('only firmware-supported arrangements result from drag reordering', () => {
  assert.equal(moveChainBlock([0, 0, 0, 0], 'mod', 'amp'), 1)
  assert.equal(moveChainBlock([0, 0, 0, 0], 'amp', 'fx'), 2)
  assert.equal(moveChainBlock([0, 0, 0, 0], 'boost', 'delay1'), undefined)
  assert.equal(moveChainBlock([0, 0, 0, 0], 'delay2', 'amp'), undefined)
  assert.deepEqual(signalChain([127, 0, 0, 0]), [])
  const routing = [0, 0, 0, 0]
  assert.deepEqual(signalChain(routing).filter((node) => canMoveChainBlock(routing, node)), ['amp', 'mod'])
  assert.equal(canMoveChainBlock([127, 0, 0, 0], 'amp'), false)
})

test('USB rejects stale channels, changed algorithms, and writes without readback', async () => {
  const { amp, liveMemory, writes } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    const patch = await session.snapshot()
    amp.channel = 6
    await assert.rejects(session.apply('delay1', { 2: 500 }, patch), /changed channels/)
    amp.channel = 5
    liveMemory[641] = 7
    await assert.rejects(session.apply('delay1', { 2: 500 }, patch), /patch changed/)
    liveMemory[0x22] = 55
    await assert.rejects(session.apply('amp', { 1: 45 }, patch), /patch changed/)
    await assert.rejects(session.apply('routing', { 0: 7 }, patch), /Unsupported chain pattern/)
    await assert.rejects(session.apply('delay1', { 1: 7, 2: 750 }, patch), /Apply the effect type/)
    assert.equal(writes().length, 0)
    liveMemory[641] = 0
    amp.holdWrites = true
    await assert.rejects(session.apply('delay1', { 2: 500 }, patch), /different value/)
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

test('saved demo tones accept old presets and round-trip new routing and noise settings', () => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) },
  })
  try {
    const oldTone = factoryTones[0]
    const revised = {
      ...oldTone, id: 'new-demo', chainPattern: 6,
      noise: { enabled: true, threshold: 45, release: 25 },
    }
    saveLibrary([oldTone, revised])
    assert.deepEqual(loadLibrary(), [oldTone, revised])
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
