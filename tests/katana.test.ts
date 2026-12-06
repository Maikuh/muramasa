import assert from 'node:assert/strict'
import { afterEach, test } from 'bun:test'
import { backupSystemLayout, decodeAmpBackup, encodeAmpBackup } from '../src/lib/amp-backup.ts'
import { EditRejectedError, KatanaSession, usbUnavailableReason } from '../src/lib/katana.ts'
import { channels } from '../src/lib/katana-model.ts'
import { pack7, parseData, requestData, setData, unpack7 } from '../src/lib/sysex.ts'
import type { Address } from '../src/lib/sysex.ts'
import { delayFor, tapTempo } from '../src/lib/tempo.ts'
import {
  algorithmParameters, canMoveChainBlock, effectColorLayout, eq2PositionOffset, moveChainBlock, parameters,
  parameterValue, signalChain, visibleModulationFields,
} from '../src/lib/mkii.ts'
import type { BypassBlock } from '../src/lib/mkii.ts'
import { factoryTones, demoLibrary } from '../src/lib/tones.ts'
import { decodeMemoryBackup, encodeMemoryBackup, isPatchImage, patchImageName, renamePatchImage } from '../src/lib/patch-image.ts'
import { exportTsl, importToneStudioBackup, importTsl, readToneStudioBackup } from '../src/lib/tsl.ts'
import { unsupportedPatchValues } from '../src/lib/patch-check.ts'
import { mkiiDefaultBytes } from '../src/lib/original-katana-layout.ts'
import { patchImageLayout } from '../src/lib/patch-image.ts'
import type { PatchImage } from '../src/lib/patch-image.ts'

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

function mockAmp(modelCode = 0x06) {
  class Port extends EventTarget {
    name = 'KATANA'
    state = 'connected'
    async open() { return this }
    async close() { return this }
  }

  const amp = {
    channel: 5, version: 8, holdWrites: false, rejectRecall: false,
    droppedRecallReads: [] as string[], droppedReads: new Set<string>(), sent: [] as number[][], sentAt: [] as number[],
  }
  const liveMemory = new Uint8Array(1986)
  const systemMemory = new Uint8Array(165)
  const midiMemory = Uint8Array.from([0, 16, 17, 18, 19, 20, 21, 48, 49, 50, 51, 52, 4, 0, 1, 2, 3, 5, 6, 7, 8,
    53, 54, 55, 56, 57, 58, 59, 60])
  liveMemory.set([0, 11, 50, 50, 50, 0, 50, 60, 0], 0x10)
  liveMemory.set([8, 38, 10, 56, 48, 62, 42, 64], 0x21)
  for (const base of [0x40, 0x60]) {
    liveMemory.set([0, 0, 0, 20, 14, 1, 20, 23, 1, 20, 20, 14, 20], base)
    liveMemory.fill(24, base + 13, base + 24)
  }
  liveMemory.set([1, 29], 128)
  liveMemory.set([45, 50, 2, 55, 48, 52, 2, 60, 90], 128 + 184)
  liveMemory.set([0, 3], 384)
  liveMemory.set([50, 55, 50, 65], 384 + 23)
  liveMemory.set([1, 0, 3, 0x58, 32, 8, 40, 100], 640)
  liveMemory.set([1, 0, 2, 0x60, 28, 8, 32, 100], 672)
  liveMemory.set([1, 4, 29, 0, 0, 14, 8, 8, 38, 100], 704)
  liveMemory[715] = 70
  liveMemory.set([0, 0, 0, 100, 0, 100, 100, 0, 36, 50, 100, 0, 100, 0, 100, 100, 0], 720)
  liveMemory.set([0, 0, 50, 50], 738)
  liveMemory.set([1, 37, 0], 742)
  liveMemory[793] = 1
  liveMemory.set([1, 0, 1, 0], 800)
  liveMemory.set([11, 13, 14, 29, 19, 20, 3, 0, 21, 0, 7, 8, 4, 5, 3, 0, 8, 10, 2, 1, 0, 0, 0, 0, 0, 0], 804)
  liveMemory[835] = 1
  liveMemory.set([0, 50], 788)
  liveMemory.set([0, 0, 0, 24, 13, 1, 24, 24, 14, 24], 1936)
  liveMemory.set([0, 1, ...pack7(400, 2), 22, 50, 100, 0, 10, 0, 40, 55], 1946)
  liveMemory.set([1, 0, 2, 1, 1, 2, 6, 5], 1920)
  liveMemory.set([1, 50], 1968)
  liveMemory.set([2, 50], 1976)
  liveMemory.set([3, 50], 1984)
  systemMemory[0x29] = 1
  systemMemory.set([20, 50, 25, 1, 0, 0, 50], 1)
  systemMemory.set([0, 0, 20], 0x2b)
  systemMemory[0x2f] = 4
  for (const base of [0x30, 0x50, 0x70]) {
    systemMemory.set([0, 1, 4, 20, 12, 2, 18, 23, 1, 20, 20, 14, 20], base)
    systemMemory.fill(24, base + 13, base + 24)
  }
  systemMemory.set([2, 3, 4], 0x92)
  systemMemory.set([2, 4, 6], 0x98)
  systemMemory.set([6, 1, 2, 4, 5], 0xa0)

  const input = new Port()
  const output = new Port()

  const reply = (bytes: number[]) => queueMicrotask(() => {
    const event = new Event('midimessage')
    Object.defineProperty(event, 'data', { value: Uint8Array.from(bytes) })
    input.dispatchEvent(event)
  })

  const encodedName = (name: string) => Array.from(name.padEnd(16).slice(0, 16), (letter) => letter.charCodeAt(0))
  const stored = Array.from({ length: 9 }, (_, slot) => {
    const bytes = liveMemory.slice()
    bytes.set(encodedName(`Stored patch ${slot}`))
    return bytes
  })
  let dropReads = new Set<string>()
  let temporaryName: number[] | undefined
  const send = (bytes: number[]) => {
    amp.sent.push(bytes)
    amp.sentAt.push(performance.now())
    if ((bytes[0] & 0xf0) === 0xc0) {
      if (!amp.rejectRecall) {
        const slot = midiMemory.subarray(12).indexOf(bytes[1])
        if (slot < 0) return
        amp.channel = slot
        temporaryName = undefined
        dropReads = new Set(amp.droppedRecallReads)
        if (dropReads.size) {
          reply(setData(0, [0, 1, 0, 0], [0, amp.channel]))
          reply(setData(0, [0x60, 0, 0, 0], Array.from(liveMemory.subarray(0, 241))))
        }
      }
      return
    }
    if (bytes[1] === 0x7e) {
      reply([0xf0, 0x7e, 0, 6, 2, 0x41, 0x33, 3, 0, 0, modelCode, 0, 0, 0, 0xf7])
      return
    }
    const [high, middle, low, offset] = bytes.slice(8, 12)
    const address: Address = [high, middle, low, offset]
    const payload = bytes.slice(12, -2)
    const linear = low * 128 + offset
    if (modelCode === 0x05 && high === 0x10) {
      assert.ok([0, 1, 2, 5, 6].includes(middle), `The Katana-50 MkII has no slot ${middle}`)
    }
    if (bytes[7] === 0x11) {
      if (dropReads.delete(address.join(',')) || amp.droppedReads.delete(address.join(','))) return
      const size = unpack7(Uint8Array.from(payload))
      let data: number[] | undefined
      if (high === 0x7f) data = [amp.version]
      else if (high === 0 && middle === 1) data = [0, amp.channel]
      else if (high === 0 && middle === 0) data = Array.from(systemMemory.slice(linear, linear + size))
      else if (high === 0 && middle === 2) data = Array.from(midiMemory.slice(linear, linear + size))
      else if (high === 0x10) data = Array.from(stored[middle].slice(linear, linear + size))
      else if (high === 0x60 && linear === 0) data = temporaryName ?? encodedName(`Current patch ${amp.channel}`)
      else if (high === 0x60) data = Array.from(liveMemory.slice(linear, linear + size))
      assert.ok(data, `Unexpected read at ${address}`)
      reply(setData(0, address, data))
    } else if (high === 0x7f && middle === 0 && low === 1 && offset === 0) {
      if (modelCode === 0x05) assert.ok([0, 1, 2, 5, 6].includes(payload[1]))
      if (!amp.rejectRecall) amp.channel = payload[1]
    } else if (high === 0x10 && !amp.holdWrites) {
      stored[middle].set(payload, linear)
    } else if (high === 0x60 && !amp.holdWrites) {
      liveMemory.set(payload, linear)
      if (linear === 0) temporaryName = payload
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
    } else if (high === 0 && middle === 2 && !amp.holdWrites) {
      midiMemory.set(payload, linear)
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
    amp, liveMemory, systemMemory, access, Port,
    notify: reply,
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

test('all Mod and FX models have unique, bounded parameter maps', () => {
  for (const block of ['mod', 'fx'] as const) {
    for (const model of effectColorLayout[block].models) {
      const fields = algorithmParameters(block, Uint8Array.from([1, model.value]))
      assert.ok(fields.length > 0, model.label)
      const addresses = fields.flatMap(({ offset, width = 1 }) => width === 2 ? [offset, offset + 1] : [offset])
      assert.equal(addresses.length, new Set(addresses).size, model.label)
    }
  }
})

test('Mod and FX use their own details and share the Harmonist master key', async () => {
  const { amp, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('mod', { 186: 4.5 }, patch)
    patch = await device.apply('fx', { 1: 16 }, patch)
    const keyOffset = 753 - 384
    const fields = parameters('fx', patch.patch.fx)
    assert.ok(!visibleModulationFields('fx', patch.patch.fx, fields).some(({ offset }) => offset === 100))
    patch = await device.apply('fx', { 90: 29, 91: 192, 100: -5, [keyOffset]: 2 }, patch)
    const visible = visibleModulationFields('fx', patch.patch.fx, fields)
    assert.ok(visible.some(({ label, offset }) => label === 'Voice 1 D' && offset === 100))
    assert.ok(!visible.some(({ offset }) => offset === 112))
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 2, 0x3a], [9]), setData(0, [0x60, 0, 3, 1], [16]),
      setData(0, [0x60, 0, 3, 90], [29]), setData(0, [0x60, 0, 3, 91], pack7(192, 2)),
      setData(0, [0x60, 0, 3, 100], [19]), setData(0, [0x60, 0, 5, 0x71], [2]),
    ])
    assert.ok(!amp.sent.some((message) => message[7] === 0x11 && message[8] === 0x60
      && (message[13] !== 0 || message[14] !== 0)))
  } finally {
    device.close()
  }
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

test('delay details follow the active algorithm on both delay blocks', async () => {
  const { writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    for (const block of ['delay1', 'delay2'] as const) {
      const base = block === 'delay1' ? 0 : 0x20
      patch = await device.apply(block, { 5: 14 }, patch)
      patch = await device.apply(block, { 1: 1 }, patch)
      patch = await device.apply(block, { 8: 55 }, patch)
      assert.deepEqual(writes().at(-1), setData(0, [0x60, 0, 5, base + 8], [55]))
      patch = await device.apply(block, { 1: 9 }, patch)
      patch = await device.apply(block, { 19: 40, 20: 58 }, patch)
      assert.deepEqual(writes().at(-1), setData(0, [0x60, 0, 5, base + 20], [58]))
      patch = await device.apply(block, { 1: 10 }, patch)
      patch = await device.apply(block, { 21: 1, 22: 1, 23: 1, 24: 1, 25: 1 }, patch)
      assert.deepEqual(writes().slice(-5), [25, 22, 21, 24, 23].map(
        (offset) => setData(0, [0x60, 0, 5, base + offset], [1]),
      ))
      assert.equal(patch.patch[block][19], 40)
      await assert.rejects(device.apply(block, { 8: 60 }, patch), /does not support/)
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

test('unsolicited valid patch updates are distinguished from replies to reads', async () => {
  const { notify } = mockAmp()
  let updates = 0
  const device = await KatanaSession.connect(() => {}, () => { updates++ })
  try {
    await device.snapshot()
    assert.equal(updates, 0)
    const update = setData(0, [0x60, 0, 0, 0x22], [42])
    const invalid = update.slice()
    invalid[invalid.length - 2] ^= 1
    notify(invalid)
    notify(setData(0, [0, 0, 0, 0x2b], [2]))
    notify(setData(0, [0x60, 0, 6, 0x50], [1]))
    notify(update)
    notify(setData(0, [0, 1, 0, 0], [0, 8]))
    await Promise.resolve()
    assert.equal(updates, 2)
  } finally {
    device.close()
  }
})

test('a reply that arrives after its read timed out is not treated as an amp-side change', async () => {
  const { amp, notify } = mockAmp()
  let updates = 0
  const device = await KatanaSession.connect(() => {}, () => { updates++ })
  try {
    amp.droppedReads.add('0,1,0,0')
    await assert.rejects(device.snapshot(), /did not reply/)
    notify(setData(0, [0, 1, 0, 0], [0, 5]))
    await Promise.resolve()
    assert.equal(updates, 0)
    notify(setData(0, [0, 1, 0, 0], [0, 6]))
    await Promise.resolve()
    assert.equal(updates, 1)
  } finally {
    device.close()
  }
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

test('USB audio levels use two-percent steps and recall follows the amp MIDI assignments', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const { midi, usbAudio } = await device.settings()
    const start = amp.sent.length
    await device.applySettings('midi', { 0: 3, 13: 42, 1: 31 }, midi)
    await device.applySettings('usbAudio', { 1: -4, 2: 150, 6: 1 }, usbAudio)
    assert.deepEqual(amp.sent.slice(start).filter((message) => message[7] === 0x12), [
      setData(0, [0, 2, 0, 0], [3]), setData(0, [0, 2, 0, 13], [42]), setData(0, [0, 2, 0, 1], [32]),
      setData(0, [0, 0, 0, 1], [16]), setData(0, [0, 0, 0, 2], [75]), setData(0, [0, 0, 0, 6], [1]),
    ])
    const patch = await device.recall(1)
    assert.equal(patch.slot, 1)
    assert.deepEqual(amp.sent.filter((message) => message[0] === 0xc3).at(-1), [0xc3, 42])
  } finally {
    device.close()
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
    ['ns', [0x60, 0, 5, 0x66]], ['eq', [0x60, 0, 0, 0x40]], ['eq2', [0x60, 0, 0, 0x60]],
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

test('FX loop mode and levels write only the loop and reverb exposes the Spring-only color', async () => {
  const { writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('loop', { 1: 1, 2: 65, 3: 55 }, patch)
    assert.deepEqual([...patch.patch.loop], [0, 1, 65, 55])
    await assert.rejects(device.apply('reverb', { 11: 60 }, patch), /does not support/)
    patch = await device.apply('reverb', { 1: 5 }, patch)
    assert.equal(patch.patch.reverb[11], 70)
    patch = await device.apply('reverb', { 5: 3, 6: 14, 11: 60 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 5, 0x63], [1]),
      setData(0, [0x60, 0, 5, 0x64], [65]),
      setData(0, [0x60, 0, 5, 0x65], [55]),
      setData(0, [0x60, 0, 5, 0x41], [5]),
      setData(0, [0x60, 0, 5, 0x45], [3]),
      setData(0, [0x60, 0, 5, 0x46], [14]),
      setData(0, [0x60, 0, 5, 0x4b], [60]),
    ])
    assert.equal(liveMemory[742], 1)
  } finally {
    device.close()
  }
})

test('patch EQs read independent controls and encode graphic gain in half-decibels', async () => {
  const { writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('eq', { 3: -3 }, patch)
    patch = await device.apply('eq2', { 1: 1 }, patch)
    patch = await device.apply('eq2', { 13: -2.5, [eq2PositionOffset]: 0 }, patch)
    const gain = parameters('eq2', patch.patch.eq2).find(({ offset }) => offset === 13)!
    assert.equal(parameterValue(patch.patch.eq2, gain), -2.5)
    const chain = signalChain(patch.patch.routing, patch.patch.eq2[eq2PositionOffset])
    assert.ok(chain.indexOf('eq2') < chain.indexOf('amp'))
    assert.ok(chain.indexOf('eq') > chain.indexOf('amp'))
    assert.equal(liveMemory[0x40 + 13], 24)
    assert.equal(liveMemory[0x60 + 3], 20)
    await assert.rejects(device.apply('eq2', { 13: -2.25 }, patch), /Unsupported/)
    await assert.rejects(device.apply('eq2', { 3: -3 }, patch), /does not support/)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0, 0x43], [17]),
      setData(0, [0x60, 0, 0, 0x61], [1]),
      setData(0, [0x60, 0, 0, 0x6d], [19]),
      setData(0, [0x60, 0, 6, 0x19], [0]),
    ])
  } finally {
    device.close()
  }
})

test('Pedal FX edits target the selected pedal model and preserve the other models', async () => {
  const { writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('pedal', { 2: 5, 3: 30 }, patch)
    patch = await device.apply('pedal', { 1: 1 }, patch)
    patch = await device.apply('pedal', { 8: -12, 9: 65 }, patch)
    await assert.rejects(device.apply('pedal', { 3: 50 }, patch), /does not support/)
    patch = await device.apply('pedal', { 1: 2 }, patch)
    patch = await device.apply('pedal', { 12: 45 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 5, 0x52], [5]), setData(0, [0x60, 0, 5, 0x53], [30]),
      setData(0, [0x60, 0, 5, 0x51], [1]), setData(0, [0x60, 0, 5, 0x58], [12]),
      setData(0, [0x60, 0, 5, 0x59], [65]), setData(0, [0x60, 0, 5, 0x51], [2]),
      setData(0, [0x60, 0, 5, 0x5c], [45]),
    ])
    assert.equal(liveMemory[723], 30)
    assert.equal(liveMemory[729], 65)
  } finally {
    device.close()
  }
})

test('amp Solo and its EQ use their patch addresses independently of Booster Solo', async () => {
  const { writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.setBlockEnabled('solo', true, patch)
    patch = await device.apply('solo', { 1: 62, 1148: 1, 1149: 1, 1151: 2.5 }, patch)
    assert.equal(patch.patch.solo[1151], 29)
    assert.equal(liveMemory[0x15], 0)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 6, 0x14], [1]), setData(0, [0x60, 0, 6, 0x15], [62]),
      setData(0, [0x60, 0, 0x0f, 0x10], [1]), setData(0, [0x60, 0, 0x0f, 0x11], [1]),
      setData(0, [0x60, 0, 0x0f, 0x13], [29]),
    ])
  } finally {
    device.close()
  }
})

test('patch assignments encode independent footswitch, knob, and expression range settings', async () => {
  const { writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await device.apply('assignments', { 0: 5, 3: 9, 66: 1, 195: 1, 1098: 2 }, patch)
    patch = await device.apply('assignments', { 244: 250, 246: 1500 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 6, 0x3e], [5]), setData(0, [0x60, 0, 6, 0x41], [9]),
      setData(0, [0x60, 0, 0x0f, 8], [2]), setData(0, [0x60, 0, 7, 0], [1]),
      setData(0, [0x60, 0, 8, 1], [1]),
      setData(0, [0x60, 0, 8, 0x32], pack7(250, 2)), setData(0, [0x60, 0, 8, 0x34], pack7(1500, 2)),
    ])
    liveMemory[1025] = 2
    await assert.rejects(device.apply('assignments', { 244: 300 }, patch), /patch changed/)
    assert.equal(writes().length, 7)
  } finally {
    device.close()
  }
})

test('GA-FC EX functions, expression ranges, and MIDI operate independently', async () => {
  const { amp, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let current = await device.snapshot()
    current = await device.apply('assignments', { 1090: 7, 1097: 9, 963: 1 }, current)
    current = await device.apply('assignments', { 1012: 240, 1014: 1350 }, current)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0x0f, 0], [7]), setData(0, [0x60, 0, 0x0f, 7], [9]),
      setData(0, [0x60, 0, 0x0e, 1], [1]), setData(0, [0x60, 0, 0x0e, 0x32], pack7(240, 2)),
      setData(0, [0x60, 0, 0x0e, 0x34], pack7(1350, 2)),
    ])
    assert.deepEqual([...current.patch.assignments.slice(1090, 1098)], [7, 0, 2, 1, 1, 2, 6, 9])
    const { gafc, midi } = await device.settings()
    const start = amp.sent.length
    assert.deepEqual([...await device.applySettings('gafc', { 0: 9 }, gafc)], [9, 1, 2, 4, 5])
    assert.equal((await device.applySettings('midi', { 28: 61 }, midi))[28], 62)
    assert.deepEqual(amp.sent.slice(start).filter((msg) => msg[7] === 0x12), [
      setData(0, [0, 0, 1, 0x20], [9]), setData(0, [0, 2, 0, 28], [62]),
    ])

    const image = await device.capturePatch()
    const file = exportTsl({ id: 'set', name: 'EX test', patches: [{ id: 'tone', image }] })
    assert.deepEqual(importTsl(file, '').patches[0].image, image)
    assert.deepEqual(image.CtrlAsgn, [7, 0, 2, 1, 1, 2, 6, 9])
    assert.deepEqual(image.GafcExExp3AsgnMinMax?.slice(2, 6), [...pack7(240, 2), ...pack7(1350, 2)])
    const target = await device.capturePatch(6)
    const older = { ...image }
    delete older.CtrlAsgn
    delete older.GafcExExp3AsgnMinMax
    const written = await device.writeMemory(6, older, patchImageName(target))
    assert.deepEqual(written.CtrlAsgn, target.CtrlAsgn)
    assert.deepEqual(written.GafcExExp3AsgnMinMax, target.GafcExExp3AsgnMinMax)
  } finally {
    device.close()
  }
})

test('captures full current and stored patch data without recalls or writes', async () => {
  const { amp, liveMemory, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    liveMemory[219 + 128] = 90
    const current = await device.capturePatch()
    const memory = await device.capturePatch(7)
    assert.ok(isPatchImage(current))
    assert.ok(isPatchImage(memory))
    assert.equal(patchImageName(current), 'Current patch 5')
    assert.equal(patchImageName(memory), 'Stored patch 7')
    assert.equal(current['Fx(1)'][219], 90)
    assert.equal(memory['Fx(1)'][219], 0)
    assert.equal(patchImageName(renamePatchImage(memory, 'New tone')), 'New tone')
    assert.equal(patchImageName(memory), 'Stored patch 7')
    assert.equal(amp.channel, 5)
    assert.equal(writes().length, 0)
    assert.ok(amp.sent.every((message) => (message[0] & 0xf0) !== 0xc0))
    await assert.rejects(device.capturePatch(0), /stored channel/)
  } finally {
    device.close()
  }
})

test('preview loads a Live Set tone into the temporary patch without overwriting memories', async () => {
  const { amp, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const image = await device.capturePatch(7)
    const desired = renamePatchImage(image, 'Previewed Lead')
    desired.Patch_0 = image.Patch_0.map((byte, offset) => offset === 0x22 - 16 ? 72 : byte)
    await assert.rejects(device.previewPatch(desired, 4), /changed channels/)
    assert.equal(writes().length, 0)

    const result = await device.previewPatch(desired, 5)
    assert.equal(result.name, 'Previewed Lead')
    assert.equal(result.patch.amp[1], 72)
    assert.equal(result.slot, 5)
    assert.deepEqual(await device.capturePatch(), desired)
    assert.deepEqual(await device.capturePatch(7), image)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))
  } finally {
    device.close()
  }
})

test('writing the current Panel sound checks source and destination before overwriting', async () => {
  const { amp, liveMemory, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    amp.channel = 0
    liveMemory[0x22] = 52
    const capture = await device.capturePatch()
    await assert.rejects(device.writeCurrentPatch(5, 2, 'Panel edit', 'Stored patch 2'), /changed channels/)
    await assert.rejects(device.writeCurrentPatch(0, 2, 'Panel edit', 'Old destination'), /destination changed/)
    await assert.rejects(device.writeCurrentPatch(0, 0, 'Panel edit', 'Panel'), /stored channel/)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))

    const saved = await device.writeCurrentPatch(0, 2, 'Panel edit', 'Stored patch 2')
    assert.deepEqual(saved, renamePatchImage(capture, 'Panel edit'))
    assert.deepEqual(await device.capturePatch(2), saved)
    assert.ok(amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10)
      .every((message) => message[9] === 2))
    assert.equal(amp.channel, 0)
    assert.equal(writes().length, 0)
  } finally {
    device.close()
  }
})

test('writing a captured patch targets one memory and verifies its data without recall', async () => {
  const { amp, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const original = await device.capturePatch(7)
    const renamed = renamePatchImage(original, 'Stage Lead')
    renamed['Fx(1)'] = renamed['Fx(1)'].map((byte, index) => index === 3 || index === 219 ? 12 : byte)
    await assert.rejects(device.writeMemory(7, renamed, 'Different name'), /destination changed/)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))
    assert.deepEqual(await device.writeMemory(7, renamed, 'Stored patch 7'), renamed)
    assert.deepEqual(await device.capturePatch(7), renamed)
    assert.equal((await device.channelNames())[7], 'Stage Lead')
    assert.equal(patchImageName(await device.capturePatch(8)), 'Stored patch 8')
    assert.deepEqual(amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10), [
      setData(0, [0x10, 7, 1, 0], renamed['Fx(1)'].slice(0, 128)),
      setData(0, [0x10, 7, 2, 0], renamed['Fx(1)'].slice(128)),
      setData(0, [0x10, 7, 0, 0], renamed.PatchName),
    ])
    assert.equal(amp.channel, 5)
    assert.equal(writes().length, 0)
    amp.holdWrites = true
    const start = amp.sent.length
    await assert.rejects(device.writeMemory(7, original, 'Stage Lead'), /may be incomplete/)
    assert.equal(amp.sent.slice(start).filter((message) => message[7] === 0x12 && message[8] === 0x10).length, 1)
  } finally {
    device.close()
  }
})

test('renaming an active memory changes only its stored name and verifies the write', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const original = await device.capturePatch(5)
    const start = amp.sent.length
    await assert.rejects(device.renameMemory(0, 'Lead', 'Panel'), /stored channel/)
    await assert.rejects(device.renameMemory(5, 'Léád', 'Stored patch 5'), /printable ASCII/)
    await assert.rejects(device.renameMemory(5, 'Lead', 'Previous name'), /destination changed/)
    await device.renameMemory(5, 'Lead', 'Stored patch 5')
    const renamed = renamePatchImage(original, 'Lead')
    assert.deepEqual(await device.capturePatch(5), renamed)
    assert.equal((await device.snapshot()).name, 'Current patch 5')
    assert.equal(amp.channel, 5)
    assert.deepEqual(amp.sent.slice(start).filter((message) => message[7] === 0x12), [
      setData(0, [0x10, 5, 0, 0], renamed.PatchName),
    ])

    amp.holdWrites = true
    await assert.rejects(device.renameMemory(5, 'Unchanged', 'Lead'), /different patch name/)
    assert.deepEqual(await device.capturePatch(5), renamed)
  } finally {
    device.close()
  }
})

test('Tone Studio files preserve patch bytes and unknown fields when round-tripped', async () => {
  mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const image = await device.capturePatch(2)
    let nextId = 0
    const id = () => String(++nextId)
    const original = JSON.parse(exportTsl({ id: id(), name: 'Set', patches: [{ id: id(), image }] }))
    const patch = original.data[0][0]
    patch.memo = 'Custom notes'
    patch.paramSet['UserPatch%Fx(1)'].push('54')
    patch.paramSet['UserPatch%FutureBlock'] = ['72']
    original.extra = 'preserved'
    const parsed = importTsl(JSON.stringify(original), '', id)
    assert.deepEqual(parsed.patches[0].image, image)
    assert.deepEqual(JSON.parse(exportTsl(parsed)), original)
    const stored = parsed.patches[0].source as { paramSet: Record<string, unknown> }
    assert.equal(stored.paramSet['UserPatch%Fx(2)'], undefined)
    assert.deepEqual(stored.paramSet['UserPatch%FutureBlock'], ['72'])
    const legacy = { ...parsed.patches[0], source: patch }
    assert.deepEqual(JSON.parse(exportTsl({ ...parsed, patches: [legacy] })).data[0][0], patch)
    assert.throws(() => exportTsl({ ...parsed, patches: Array(16).fill(parsed.patches[0]) }), /Split this set/)
    original.formatRev = '0000'
    const independent = patch.paramSet['UserPatch%Patch_2']
    patch.paramSet['UserPatch%Patch_1'] = [...patch.paramSet['UserPatch%Patch_1'].slice(0, 50), ...Array(46).fill('00'), ...independent]
    delete patch.paramSet['UserPatch%Patch_2']
    assert.deepEqual(importTsl(JSON.stringify(original), '', id).patches[0].image.Patch_2, image.Patch_2)
    original.formatRev = '0001'
    patch.paramSet['UserPatch%Patch_1'].length = 50
    patch.paramSet['UserPatch%Patch_2'] = independent
    patch.paramSet['UserPatch%Fx(1)'].length = 221
    delete patch.paramSet['UserPatch%Contour(3)']
    const upgraded = importTsl(JSON.stringify(original), '', id).patches[0].image
    assert.deepEqual(upgraded['Fx(1)'].slice(-4), [36, 50, 100, 0])
    assert.deepEqual(upgraded['Contour(3)'], [0, 50])
    patch.paramSet['UserPatch%Fx(1)'][0] = 'FF'
    assert.throws(() => importTsl(JSON.stringify(original), '', id), /Patch 1 has missing or invalid/)
    original.device = 'KATANA'
    assert.throws(() => importTsl(JSON.stringify(original), '', id), /Choose a Katana MkII/)
  } finally {
    device.close()
  }
})

test('converts original Katana tones with MkII defaults and moves the active wah to Pedal FX', () => {
  const source = {
    device: 'GT',
    version: '1.0.0',
    liveSetData: { name: 'Legacy tones' },
    patchList: [
      {
        name: 'Wah Lead',
        note: 'Rock solo',
        logPatchName: 'Wah',
        params: {
          chain_ptn: '1', preamp_a_gain: '72', delay_delay_time_h: 3, delay_delay_time_l: 116,
          fxbox_sel_fx2b: 2, fxbox_asgn_fx2b_y: 2, fx2_on_off: 1,
          fx2_sub_wah_type: 1, fx2_sub_wah_pedal_pos: 71, fx2_sub_wah_effect_level: 83,
          gafc_exp2_assign_delay_max_h: 3, gafc_exp2_assign_delay_max_l: 100,
        },
      },
      { params: { chain_ptn: 2, patch_name1: 75, patch_name2: '65' } },
    ],
  }
  const set = importTsl(JSON.stringify(source), '')
  const [lead, second] = set.patches
  assert.equal(set.name, 'Legacy tones')
  assert.equal(patchImageName(lead.image), 'Wah Lead')
  assert.equal(lead.image.Patch_0[18], 72)
  assert.deepEqual(lead.image['Delay(1)'].slice(2, 4), [3, 116])
  assert.deepEqual(lead.image.Patch_2.slice(0, 4), [1, 0, 0, 1])
  assert.equal(lead.image['Fx(2)'][0], 0)
  assert.deepEqual(lead.image.Patch_1.slice(16, 24), [1, 0, 1, 71, 0, 100, 83, 0])
  assert.deepEqual(lead.image.GafcExp2AsgnMinMax.slice(4, 6), [3, 100])
  assert.deepEqual(lead.image['Contour(1)'], [0, 50])
  assert.equal(second.image.Patch_2[0], 3)
  assert.deepEqual(second.image.PatchName.slice(0, 2), [75, 65])
  assert.equal((lead.source?.memo as { note: string }).note, 'Rock solo')
  const exported = exportTsl(set)
  assert.equal(JSON.parse(exported).device, 'KATANA MkII')
  assert.deepEqual(importTsl(exported, '').patches.map(({ image }) => image), set.patches.map(({ image }) => image))
  assert.throws(() => importTsl(JSON.stringify({ ...source, version: '2.0.0' }), ''), /format 1.0.0/)
  assert.throws(() => importTsl(JSON.stringify({
    ...source, patchList: [{ params: { preamp_a_gain: 'anything' } }],
  }), ''), /invalid preamp_a_gain/)
})

test('recovers tones from a Tone Studio backup and skips empty memory entries', () => {
  const name = (text: string) => Array.from(text.padEnd(16), (char) => char.charCodeAt(0).toString(16))
  const backup = {
    device: 'KATANA MkII', formatRev: '0003',
    system: { 'System%System': ['32'] },
    userPatch: [
      { 'UserPatch%PatchName': name('Panel'), 'UserPatch%Patch_0': ['01', '0B'] },
      null,
      { 'UserPatch%PatchName': name('Second tone') },
    ],
  }
  const set = importToneStudioBackup(JSON.stringify(backup), 'User backup')
  assert.equal(set.name, 'User backup')
  assert.deepEqual(set.patches.map(({ image }) => patchImageName(image)), ['Panel', 'Second tone'])
  assert.deepEqual(set.patches[0].image.Patch_0.slice(0, 4), [1, 11, 50, 60])
  assert.deepEqual(set.patches[1].image['Contour(1)'], [0, 50])
  assert.ok(!exportTsl(set).includes('System%System'))
  assert.throws(() => importToneStudioBackup(JSON.stringify({ ...backup, userPatch: [null] }), ''), /contains no tones/)
  assert.throws(() => importToneStudioBackup(JSON.stringify({ ...backup, userPatch: [false] }), ''), /invalid PatchName/)
  assert.throws(() => importToneStudioBackup(JSON.stringify({ ...backup, device: 'OTHER' }), ''), /Katana MkII/)
})

test('memory backup restores each slot in order and stops after an unverified slot', async () => {
  const { amp, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const progress: number[] = []
    const original = await device.captureMemories((slot) => progress.push(slot))
    const slots = [1, 2, 3, 4, 5, 6, 7, 8]
    assert.deepEqual(progress, slots)
    assert.deepEqual(decodeMemoryBackup(encodeMemoryBackup(original)), original)
    assert.throws(() => decodeMemoryBackup(encodeMemoryBackup(original.slice(1))), /all eight/)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))
    const images = original.map((image, index) => renamePatchImage(image, `Backup tone ${index + 1}`))
    const names = await device.channelNames()
    await assert.rejects(device.restoreMemories(images, [...names.slice(0, 8), 'Stale'], () => {}), /since confirmation/)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))

    progress.length = 0
    await assert.rejects(device.restoreMemories(images, names, (slot) => {
      progress.push(slot)
      if (slot === 2) amp.holdWrites = true
    }), /Restore stopped at Bank A · CH 3. 2 earlier slots were verified/)
    assert.deepEqual(progress, [1, 2])
    const written = amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10)
    assert.deepEqual(written.map((message) => message[9]), [1, 2, 3])

    amp.holdWrites = false
    progress.length = 0
    await device.restoreMemories(images, await device.channelNames(), (slot) => progress.push(slot))
    assert.deepEqual(progress, slots)
    assert.deepEqual(await device.captureMemories(() => {}), images)
    assert.equal(amp.channel, 5)
    assert.equal(writes().length, 0)
  } finally {
    device.close()
  }
})

test('All Data Backup captures Panel, memories, and system blocks and restores reviewed values', async () => {
  const { amp, writes, systemMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const counts: number[] = []
    const { patches, system } = await device.captureAmpBackup((count) => counts.push(count))
    assert.deepEqual(counts, [1, 2, 3, 4, 5, 6, 7, 8, 9])
    assert.ok(patches[0] && patches[8])
    assert.equal(patchImageName(patches[0]), 'Stored patch 0')
    assert.deepEqual(system.Info, [0, 5])
    for (const { key, size } of backupSystemLayout) {
      assert.equal(system[key]?.length, key === 'SysPwrAdj' ? undefined : size)
    }
    assert.equal(amp.sent.filter((message) => message[7] === 0x12).length, 1) // Enter editor mode.

    patches[0] = renamePatchImage(patches[0], 'Backup Panel')
    patches[8] = renamePatchImage(patches[8], 'Backup slot 8')
    system.Info = [0, 1]
    system['SysEq(1)'][13] = 21
    system.LineoutCustom[0] = 1
    system.System[0x2c] = 45
    system.System[6] = 1
    system.Midi[0] = 4
    system.Midi[28] = 61
    assert.ok(system.GafcSetting)
    system.GafcSetting[4] = 8
    const backup = decodeAmpBackup(encodeAmpBackup(patches, system))
    assert.equal(backup.settings?.globalEq?.[0x3d], -1.5)
    assert.equal(backup.settings?.midi?.[0], 4)
    const progress: Array<string | number> = []
    await device.restoreAmpBackup(backup, await device.channelNames(), (slot) => progress.push(slot), (section) => progress.push(section))
    assert.deepEqual(progress, [0, 1, 2, 3, 4, 5, 6, 7, 8, 'globalEq', 'lineOut', 'powerAmpIn', 'usbAudio', 'midi', 'gafc'])
    const restored = await device.captureAmpBackup(() => {})
    assert.deepEqual(restored.patches, patches)
    assert.deepEqual(restored.system, { ...system, Info: [0, 5] })
    assert.equal(systemMemory[5], 0)
    assert.equal(amp.channel, 5)
    assert.equal(writes().length, 0)

    const sent = amp.sent.filter((message) => message[7] === 0x12)
    assert.ok(sent.some((message) => message[8] === 0x10 && message[9] === 0))
    assert.ok(!sent.some((message) => message[8] === 0 && message[9] === 1))
  } finally {
    device.close()
  }
})

test('full restore validates settings before writes and reports interrupted settings groups', async () => {
  const { amp, systemMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const names = await device.channelNames()
    const patch = renamePatchImage(await device.capturePatch(2), 'Restored tone')
    await assert.rejects(device.restoreAmpBackup({
      patches: [{ slot: 2, image: patch }],
      settings: { powerAmpIn: { 1: 101 } },
    }, names, () => {}), /Unsupported hpf frequency/)
    assert.equal(patchImageName(await device.capturePatch(2)), 'Stored patch 2')

    const progress: Array<string | number> = []
    await assert.rejects(device.restoreAmpBackup({
      patches: [{ slot: 2, image: patch }],
      settings: { globalEq: { 0x3d: -2 }, usbAudio: { 6: 1 }, midi: { 0: 5 } },
    }, names, (slot) => progress.push(slot), (section) => {
      progress.push(section)
      amp.holdWrites = true
    }), /Restore stopped at USB Audio. Verified memory slots: 1. Verified settings sections: 1./)
    assert.deepEqual(progress, [2, 'globalEq'])
    assert.equal(systemMemory[0x3d], 20)
    assert.equal(systemMemory[6], 0)
    assert.equal((await device.settings()).midi[0], 0)
  } finally {
    device.close()
  }
})

test('older All Data Backups keep vacant slots and migrate the first global EQ', () => {
  const legacySystem = Array(0x29).fill('00')
  legacySystem[1] = '14'
  legacySystem[0x12] = '01'
  legacySystem[0x1e] = '14'
  const name = Array.from('Stored tone'.padEnd(16), (char) => char.charCodeAt(0).toString(16))
  const old = {
    device: 'KATANA MkII', formatRev: '0002',
    system: { 'System%System': legacySystem, 'System%Info': ['00', '01'] },
    userPatch: [null, { 'UserPatch%PatchName': name }],
  }
  const backup = decodeAmpBackup(JSON.stringify(old))
  assert.deepEqual(backup.patches.map(({ slot }) => slot), [1])
  assert.equal(backup.settings?.globalEq?.[0x31], 1)
  assert.equal(backup.settings?.globalEq?.[0x3d], -2)
  assert.ok(!backup.settings?.midi)
  assert.throws(() => decodeAmpBackup(JSON.stringify({
    ...old, userPatch: [...Array(9).fill(null), old.userPatch[1]],
  })), /unknown MkII amp slot/)
  assert.throws(() => decodeAmpBackup(JSON.stringify({
    ...old, system: { 'System%LineoutCustom': ['ZZ'] },
  })), /invalid LineoutCustom settings/)
})

test('amp settings verify independent system writes and reject stale sections', async () => {
  const { amp, writes, systemMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const settings = await device.settings()
    const start = amp.sent.length
    amp.channel = 7
    const eq = await device.applySettings('globalEq', { 0x10: 1, 0x2e: 1, 0x50: 1, 0x5d: -3 }, settings.globalEq)
    assert.equal(eq[0x5d], 18)
    assert.equal(eq[0x3d], 24)
    const lineOut = await device.applySettings('lineOut', { 0x90: 1, 0x91: 1, 0x98: 4, 0x99: 10 }, settings.lineOut)
    assert.deepEqual([...lineOut.subarray(0x98)], [4, 10, 6])
    const powerAmp = await device.applySettings('powerAmpIn', { 0: 2, 1: 80, 2: -4 }, settings.powerAmpIn)
    assert.deepEqual([...powerAmp], [2, 79, 16])
    assert.equal(amp.sent.slice(start).some((msg) => msg[9] !== 0 || msg[8] !== 0), false)
    assert.equal(writes().length, 0)
    assert.deepEqual(amp.sent.slice(start).filter((msg) => msg[7] === 0x12), [
      setData(0, [0, 0, 0, 0x50], [1]), setData(0, [0, 0, 0, 0x5d], [18]),
      setData(0, [0, 0, 0, 0x2e], [1]), setData(0, [0, 0, 0, 0x10], [1]),
      setData(0, [0, 0, 1, 0x18], [4]), setData(0, [0, 0, 1, 0x19], [10]),
      setData(0, [0, 0, 1, 0x11], [1]), setData(0, [0, 0, 1, 0x10], [1]),
      setData(0, [0, 0, 0, 0x2c], [79]), setData(0, [0, 0, 0, 0x2d], [16]), setData(0, [0, 0, 0, 0x2b], [2]),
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
    await assert.rejects(session.apply('routing', { 0: 7 }, patch), (error) =>
      error instanceof EditRejectedError && /Unsupported chain pattern/.test(error.message))
    await assert.rejects(session.apply('delay1', { 1: 7, 2: 750 }, patch), (error) =>
      error instanceof EditRejectedError && /Apply the effect type/.test(error.message))
    await assert.rejects(session.apply('amp', { 1: 45 }, patch), (error) => !(error instanceof EditRejectedError))
    assert.equal(writes().length, 0)
    liveMemory[641] = 0
    amp.holdWrites = true
    await assert.rejects(session.apply('delay1', { 2: 500 }, patch), /different value/)
    assert.deepEqual(writes(), [delay1Write])
  } finally {
    session.close()
  }
})

test('Katana-50 MkII uses the four fixed memory IDs across recall, write, and backup', async () => {
  const { amp } = mockAmp(0x05)
  const session = await KatanaSession.connect(() => {})
  try {
    assert.equal(session.model.name, 'Katana-50 MkII')
    const names = await session.channelNames()
    assert.deepEqual(names, ['Panel', 'Stored patch 1', 'Stored patch 2', '', '',
      'Stored patch 5', 'Stored patch 6', '', ''])

    const active = await session.recall(6)
    assert.equal(active.channel, channels[6])
    assert.ok(amp.sent.some((message) => message[7] === 0x12
      && message.slice(8, 14).join(',') === '127,0,1,0,0,6'))
    assert.ok(!amp.sent.some((message) => (message[0] & 0xf0) === 0xc0))
    await assert.rejects(session.recall(3), /Unknown Katana slot/)
    await assert.rejects(session.apply('routing', { 1: 1 }, active), /does not support/)
    await assert.rejects(session.apply('assignments', { 1: 1 }, active), /does not support/)
    await assert.rejects(session.setBlockEnabled('loop', true, active), /does not have an effects loop/)
    const settings = await session.settings()
    await assert.rejects(session.applySettings('midi', { 15: 17 }, settings.midi), /does not support/)
    await assert.rejects(session.applySettings('midi', { 21: 38 }, settings.midi), /does not support/)
    await assert.rejects(session.applySettings('gafc', { 0: 8 }, settings.gafc), /does not support/)

    const tones = await session.captureMemories(() => {})
    assert.deepEqual(tones.map(patchImageName), [names[1], names[2], names[5], names[6]])
    const counts: number[] = []
    const backup = await session.captureAmpBackup((count) => counts.push(count))
    assert.deepEqual(counts, [1, 2, 3, 4, 5])
    backup.system.Midi[8] = 0x7f // Placeholder for an unsupported GA-FC control.
    backup.patches[5] = renamePatchImage(tones[2], 'New B1 name')
    const encoded = encodeAmpBackup(backup.patches, backup.system, backup.model)
    const file = JSON.parse(encoded)
    assert.equal(file.model, 'KATANA-50 Mk II')
    assert.equal(file.system['System%Midi'].length, 21)
    assert.equal(file.system['System%GafcSetting'], undefined)
    assert.equal(file.userPatch.length, 9)
    for (const slot of [3, 4, 7, 8]) assert.equal(file.userPatch[slot], null)
    const restore = decodeAmpBackup(encoded)
    assert.deepEqual(restore.patches.map(({ slot }) => slot), [0, 1, 2, 5, 6])
    assert.equal(restore.settings?.midi?.[8], undefined)

    const sent = amp.sent.length
    await assert.rejects(session.restoreAmpBackup({
      patches: [...restore.patches, { slot: 3, image: tones[2] }],
    }, names, () => assert.fail('Invalid destination was written')), /invalid or repeated/)
    assert.equal(amp.sent.length, sent)
    const restored: number[] = []
    await session.restoreAmpBackup(restore, names, (slot) => restored.push(slot))
    assert.deepEqual(restored, [0, 1, 2, 5, 6])
    assert.equal(patchImageName(await session.capturePatch(5)), 'New B1 name')
    assert.equal(amp.channel, 6)
  } finally {
    session.close()
  }
})

test('Katana-50 MkII EX keeps eight memories and GA-FC support', async () => {
  mockAmp(0x0a)
  const session = await KatanaSession.connect(() => {})
  try {
    assert.equal(session.model.name, 'Katana-50 MkII EX')
    assert.equal(session.model.gaFc, true)
    assert.equal(session.model.effectsLoop, false)
    assert.equal((await session.channelNames())[8], 'Stored patch 8')
  } finally {
    session.close()
  }
})

test('Artist MkII models edit and preserve dedicated Solo Delay and Power Control', async () => {
  for (const modelCode of [0x09, 0x0b]) {
    const { amp, writes } = mockAmp(modelCode)
    const device = await KatanaSession.connect(() => {})
    try {
      let snapshot = await device.snapshot()
      assert.equal(snapshot.patch.soloDelay.length, 12)
      snapshot = await device.setBlockEnabled('soloDelay', true, snapshot)
      snapshot = await device.apply('soloDelay', { 2: 900, 5: 120, 7: 2, 9: 1 }, snapshot)
      assert.equal(snapshot.patch.soloDelay[5], 120)
      assert.deepEqual(writes(), [
        setData(0, [0x60, 0, 0x0f, 0x1a], [1]), setData(0, [0x60, 0, 0x0f, 0x1c], pack7(900, 2)),
        setData(0, [0x60, 0, 0x0f, 0x1f], [120]), setData(0, [0x60, 0, 0x0f, 0x21], [2]),
        setData(0, [0x60, 0, 0x0f, 0x23], [1]),
      ])
      const image = await device.capturePatch()
      const set = { id: 'artist', name: 'Artist', patches: [{ id: 'tone', image }] }
      const file = JSON.parse(exportTsl(set))
      const block = file.data[0][0].paramSet['UserPatch%Patch_Mk2V2']
      assert.equal(block.length, 22)
      block.push('7F')
      const imported = importTsl(JSON.stringify(file), '')
      assert.deepEqual(imported.patches[0].image, image)
      assert.deepEqual(JSON.parse(exportTsl(imported)).data[0][0].paramSet['UserPatch%Patch_Mk2V2'], block)

      const settings = await device.settings()
      assert.deepEqual([...settings.powerControl], [4])
      const start = amp.sent.length
      assert.deepEqual([...await device.applySettings('powerControl', { 0: 2 }, settings.powerControl)], [2])
      assert.deepEqual(amp.sent.slice(start).filter((msg) => msg[7] === 0x12), [setData(0, [0, 0, 0, 0x2f], [2])])
      const backup = await device.captureAmpBackup(() => {})
      const archive = decodeAmpBackup(encodeAmpBackup(backup.patches, backup.system, backup.model))
      assert.equal(archive.settings?.powerControl?.[0], 2)
      assert.deepEqual(archive.patches[0].image.SoloDelay, backup.patches[0]?.SoloDelay)
    } finally {
      device.close()
    }
  }

  const { amp } = mockAmp()
  const other = await KatanaSession.connect(() => {})
  try {
    const snapshot = await other.snapshot()
    const settings = await other.settings()
    await assert.rejects(other.setBlockEnabled('soloDelay', true, snapshot), /requires a Katana-Artist/)
    await assert.rejects(other.apply('soloDelay', { 2: 800 }, snapshot), /does not support/)
    await assert.rejects(other.applySettings('powerControl', { 0: 2 }, settings.powerControl), /does not support/)
    assert.ok(!amp.sent.some((message) => message.slice(8, 12).join(',') === '96,0,15,26'
      || message.slice(8, 12).join(',') === '0,0,0,47'))
  } finally {
    other.close()
  }
})

test('USB session skips secondary Windows ports and explains a busy port', async () => {
  const { access, Port } = mockAmp()
  access.inputs.set('second', Object.assign(new Port(), { name: 'MIDIIN2 (KATANA)' }))
  access.outputs.set('second', Object.assign(new Port(), { name: 'MIDIOUT2 (KATANA)', send() {} }) as never)
  const session = await KatanaSession.connect(() => {})
  assert.equal(session.model.name, 'Katana-100 MkII')
  session.close()

  access.inputs.set('another', Object.assign(new Port(), { name: 'KATANA 2' }))
  await assert.rejects(KatanaSession.connect(() => {}), /Multiple Katana editor ports/)
  access.inputs.delete('another')

  const [editor] = access.inputs.values()
  editor.open = async () => { throw new DOMException('Port is in use', 'InvalidAccessError') }
  await assert.rejects(KatanaSession.connect(() => {}), /Close BOSS Tone Studio/)
})

test('USB session rejects an unrecognized model before enabling editor mode', async () => {
  const { amp } = mockAmp(1)
  await assert.rejects(KatanaSession.connect(() => {}), /Katana model is unsupported/)
  assert.equal(amp.sent.length, 1)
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
    value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) },
  })
  try {
    const oldTone = factoryTones[0]
    const revised = {
      ...oldTone, id: 'new-demo', chainPattern: 6,
      noise: { enabled: true, threshold: 45, release: 25 },
    }
    values.set('tone-relay.library.v1', JSON.stringify([oldTone, revised]))
    assert.deepEqual(demoLibrary.read().items, [oldTone, revised])
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('flags out-of-range patch values and incomplete current backups', () => {
  const image = Object.fromEntries(patchImageLayout.map(({ key }) => [key, mkiiDefaultBytes(key)])) as PatchImage
  assert.deepEqual(unsupportedPatchValues(image), [])
  image.Patch_0 = image.Patch_0.slice()
  image.Patch_0[0x22 - 16] = 121
  assert.deepEqual(unsupportedPatchValues(image), ['Amp gain'])

  const paramSet = Object.fromEntries(patchImageLayout.map(({ key }) => [`UserPatch%${key}`, mkiiDefaultBytes(key).map((byte) => byte.toString(16))]))
  delete paramSet['UserPatch%KnobAsgn']
  const backup = (formatRev: string) => JSON.stringify({ device: 'KATANA MkII', formatRev, system: {}, userPatch: [paramSet] })
  assert.deepEqual(readToneStudioBackup(backup('0003')).patches[0].filled, ['KnobAsgn'])
  assert.deepEqual(readToneStudioBackup(backup('0002')).patches[0].filled, [])
})
