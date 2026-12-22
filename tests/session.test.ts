import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { decodeAmpBackup, encodeAmpBackup } from '../src/lib/amp-backup.ts'
import { KatanaSession } from '../src/lib/katana.ts'
import { EditRejectedError } from '../src/lib/patch-io.ts'
import { ConnectionCanceledError, usbUnavailableReason } from '../src/lib/midi-ports.ts'
import type { PortRequest } from '../src/lib/midi-ports.ts'
import { channels } from '../src/lib/katana-model.ts'
import { pack7, requestData, setData } from '../src/lib/sysex.ts'
import type { Address } from '../src/lib/sysex.ts'
import { eq2PositionOffset, parameters, visibleModulationFields } from '../src/lib/mkii.ts'
import { parameterValue } from '../src/lib/parameter-codec.ts'
import { signalChain } from '../src/lib/signal-chain.ts'
import type { BypassBlock } from '../src/lib/mkii.ts'
import { isPatchImage, patchImageName, renamePatchImage } from '../src/lib/patch-image.ts'
import { exportTsl, importTsl } from '../src/lib/tsl.ts'
import { applyControls } from './support/controls.ts'
import { mockAmp, restoreMidiGlobals } from './support/mock-amp.ts'
import { delay1, delay1Write, delay2, delay2Write, selectedSlots } from './support/packets.ts'

restoreMidiGlobals()

test('USB patch reads and writes amplifier, both digital delays, and algorithm-specific fields', async () => {
  const { amp, writes } = mockAmp()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    let patch = await session.snapshot()
    assert.equal(patch.name, 'Current patch 5')
    assert.equal(patch.channel, 'Bank B · CH 1')
    assert.equal(patch.patch.amp[0], 8)
    assert.equal(patch.patch.delay1[3], 0x58)
    patch = await applyControls(session, 'amp', { 1: 45 }, patch)
    assert.equal(patch.patch.amp[1], 45)
    patch = await applyControls(session, 'delay1', { 2: 500 }, patch)
    patch = await applyControls(session, 'delay2', { 2: 375 }, patch)
    patch = await applyControls(session, 'mod', { 184: 60 }, patch)
    patch = await applyControls(session, 'fx', { 23: 70 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0, 0x22], [45]),
      delay1Write,
      delay2Write,
      setData(0, [0x60, 0, 2, 0x38], [60]),
      setData(0, [0x60, 0, 3, 0x17], [70]),
    ])
    assert.equal(patch.patch.mod[184], 60)
    assert.equal(patch.patch.fx[23], 70)
  } finally {
    session.close()
  }
  assert.deepEqual(amp.sent.at(-1), setData(0, [0x7f, 0, 0, 1], [0]))
})

test('Mod and FX use their own details and share the Harmonist master key', async () => {
  const { amp, writes } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await applyControls(device, 'mod', { 186: 4.5 }, patch)
    patch = await applyControls(device, 'fx', { 1: 16 }, patch)
    const keyOffset = 753 - 384
    const fields = parameters('fx', patch.patch.fx)
    assert.ok(!visibleModulationFields('fx', patch.patch.fx, fields).some(({ offset }) => offset === 100))
    patch = await applyControls(device, 'fx', { 90: 29, 91: 192, 100: -5, [keyOffset]: 2 }, patch)
    const visible = visibleModulationFields('fx', patch.patch.fx, fields)
    assert.ok(visible.some(({ label, offset }) => label === 'Voice 1 D' && offset === 100))
    assert.ok(!visible.some(({ offset }) => offset === 112))
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 2, 0x3a], [9]),
      setData(0, [0x60, 0, 3, 1], [16]),
      setData(0, [0x60, 0, 3, 90], [29]),
      setData(0, [0x60, 0, 3, 91], pack7(192, 2)),
      setData(0, [0x60, 0, 3, 100], [19]),
      setData(0, [0x60, 0, 5, 0x71], [2]),
    ])
    const prefetches = [requestData(0, [0x60, 0, 0, 0], 964), requestData(0, [0x60, 0, 8, 0], 968)].map(String)
    assert.ok(
      !amp.sent.some(
        (message) =>
          message[7] === 0x11 &&
          message[8] === 0x60 &&
          (message[13] !== 0 || message[14] !== 0) &&
          !prefetches.includes(String(message)),
      ),
    )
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
        patch = await applyControls(device, block, { 1: model }, patch)
        patch = await applyControls(device, block, { 2: 375 + model }, patch)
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
      patch = await applyControls(device, block, { 5: 14 }, patch)
      patch = await applyControls(device, block, { 1: 1 }, patch)
      patch = await applyControls(device, block, { 8: 55 }, patch)
      assert.deepEqual(writes().at(-1), setData(0, [0x60, 0, 5, base + 8], [55]))
      patch = await applyControls(device, block, { 1: 9 }, patch)
      patch = await applyControls(device, block, { 19: 40, 20: 58 }, patch)
      assert.deepEqual(writes().at(-1), setData(0, [0x60, 0, 5, base + 20], [58]))
      patch = await applyControls(device, block, { 1: 10 }, patch)
      patch = await applyControls(device, block, { 21: 1, 22: 1, 23: 1, 24: 1, 25: 1 }, patch)
      assert.deepEqual(
        writes().slice(-5),
        [25, 22, 21, 24, 23].map((offset) => setData(0, [0x60, 0, 5, base + offset], [1])),
      )
      assert.equal(patch.patch[block][19], 40)
      await assert.rejects(applyControls(device, block, { 8: 60 }, patch), /does not support/)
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
    patch = await applyControls(device, 'colors', { 10: 8 }, patch)
    assert.equal(patch.patch.colors[10], 8)
    assert.equal(patch.patch.delay1[1], 0)
    patch = await applyControls(device, 'colors', { 24: 1 }, patch)
    assert.equal(patch.patch.delay1[1], 8)
    assert.equal(patch.patch.delay2[1], 0)
    patch = await applyControls(device, 'colors', { 10: 7 }, patch)
    assert.equal(patch.patch.delay1[1], 7)
    patch = await applyControls(device, 'colors', { 25: 1 }, patch)
    assert.equal(patch.patch.reverb[1], 5)
    assert.equal(patch.patch.delay2[1], 8)
    assert.equal(patch.patch.delay1[1], 7)
    patch = await applyControls(device, 'colors', { 19: 2 }, patch)
    assert.equal(patch.patch.colors[19], 2)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 6, 0x2e], [8]),
      setData(0, [0x60, 0, 6, 0x3c], [1]),
      setData(0, [0x60, 0, 6, 0x2e], [7]),
      setData(0, [0x60, 0, 6, 0x3d], [1]),
      setData(0, [0x60, 0, 6, 0x37], [2]),
    ])
  } finally {
    device.close()
  }
})

test('USB preflight distinguishes insecure pages, missing Web MIDI and denied SysEx', async () => {
  let requested = false
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: false } })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      async requestMIDIAccess(options: MIDIOptions) {
        requested = true
        assert.deepEqual(options, { sysex: true })
        throw new DOMException('Permission denied', 'NotAllowedError')
      },
    },
  })
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /HTTPS or localhost/,
  )
  assert.equal(requested, false)

  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true } })
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /Allow MIDI with SysEx.*Firefox/,
  )
  assert.equal(requested, true)

  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
  assert.match(usbUnavailableReason()!, /needs Web MIDI/)
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /needs Web MIDI/,
  )
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      requestMIDIAccess: async () => ({ sysexEnabled: false }),
    },
  })
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /Allow MIDI with SysEx/,
  )
})

test('unsolicited valid patch updates are distinguished from replies to reads', async () => {
  const { notify } = mockAmp()
  let updates = 0
  const device = await KatanaSession.connect(
    () => {},
    () => {
      updates++
    },
  )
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

const patchReads = (sent: number[][]) => sent.filter((message) => message[7] === 0x11 && message[8] === 0x60)

test('a snapshot reads the whole patch in two long requests', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const before = patchReads(amp.sent).length
    await device.snapshot()
    assert.equal(patchReads(amp.sent).length - before, 2)
  } finally {
    device.close()
  }
})

test('parts of a long read the amp skips are read one by one', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const expected = await device.snapshot()
    amp.droppedChunks.add(241)
    const before = patchReads(amp.sent).length
    assert.deepEqual(await device.snapshot(), expected)
    assert.ok(patchReads(amp.sent).length - before > 2)
  } finally {
    device.close()
  }
})

test('amp-side edits that arrive during a long read are still reported', async () => {
  const { amp, notify } = mockAmp()
  let updates = 0
  const device = await KatanaSession.connect(
    () => {},
    () => {
      updates++
    },
  )
  try {
    amp.beforePatchReply = () => {
      amp.beforePatchReply = undefined
      notify(setData(0, [0x60, 0, 0, 0x22], [42]))
    }
    await device.snapshot()
    assert.equal(updates, 1)
  } finally {
    device.close()
  }
})

test('a reply that arrives after its read timed out is not treated as an amp-side change', async () => {
  const { amp, notify } = mockAmp()
  let updates = 0
  const device = await KatanaSession.connect(
    () => {},
    () => {
      updates++
    },
  )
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

test('USB recalls Panel and all eight named memories by selecting their fixed slots', async () => {
  const { amp, writes } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    const names = await session.channelNames()
    assert.deepEqual(names, ['Panel', ...Array.from({ length: 8 }, (_, index) => `Stored patch ${index + 1}`)])
    for (let slot = 0; slot < channels.length; slot++) {
      const patch = await session.recall(slot)
      assert.equal(patch.slot, slot)
      assert.equal(patch.name, `Current patch ${slot}`)
    }
    assert.deepEqual(selectedSlots(amp.sent), [0, 1, 2, 3, 4, 5, 6, 7, 8])
    assert.ok(!amp.sent.some((message) => (message[0] & 0xf0) === 0xc0))
    assert.equal(writes().length, 0)
    amp.rejectRecall = true
    await assert.rejects(session.recall(2), /did not confirm the channel change/)
  } finally {
    session.close()
  }
})

test('USB audio levels use two-percent steps and MIDI settings write their offsets', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const { midi, usbAudio } = await device.settings()
    const start = amp.sent.length
    await device.applySettings('midi', { 0: 3, 13: 42, 1: 31 }, midi)
    await device.applySettings('usbAudio', { 1: -4, 2: 150, 6: 1 }, usbAudio)
    assert.deepEqual(
      amp.sent.slice(start).filter((message) => message[7] === 0x12),
      [
        setData(0, [0, 2, 0, 0], [3]),
        setData(0, [0, 2, 0, 13], [42]),
        setData(0, [0, 2, 0, 1], [32]),
        setData(0, [0, 0, 0, 1], [16]),
        setData(0, [0, 0, 0, 2], [75]),
        setData(0, [0, 0, 0, 6], [1]),
      ],
    )
    const patch = await device.recall(1)
    assert.equal(patch.slot, 1)
    assert.deepEqual(selectedSlots(amp.sent), [1], 'Recall should ignore the receive channel and program map')
  } finally {
    device.close()
  }
})

test('recall skips the pre-switch channel read when the caller knows a different slot is active', async () => {
  const { amp } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    await session.snapshot()
    const start = amp.sent.length
    const patch = await session.recall(2, amp.channel)
    assert.equal(patch.slot, 2)
    assert.deepEqual(selectedSlots(amp.sent.slice(start, start + 1)), [2], 'The switch should be the first message')

    const again = amp.sent.length
    await session.recall(2, 2)
    assert.deepEqual(selectedSlots(amp.sent.slice(again)), [], 'Recalling the active slot should not reload it')

    const reload = amp.sent.length
    const reloaded = await session.recall(2, 2, true)
    assert.equal(reloaded.slot, 2)
    assert.deepEqual(selectedSlots(amp.sent.slice(reload)), [2], 'A reload should switch to the active slot again')
  } finally {
    session.close()
  }
})

test('bank recall builds the patch from what the amp pushes after the switch', async () => {
  const { amp } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    await session.snapshot()
    const start = amp.sent.length
    const patch = await session.recall(1, amp.channel)
    assert.equal(patch.slot, 1)
    assert.equal(patch.name, 'Current patch 1')
    assert.equal(patch.patch.amp[1], 38)
    assert.deepEqual(selectedSlots(amp.sent.slice(start)), [1])
    assert.deepEqual(patchReads(amp.sent.slice(start)), [], 'The pushed patch should not be read again')
  } finally {
    session.close()
  }
})

test('bank recall does not read while the amp settles after its push', async () => {
  const { amp } = mockAmp()
  amp.readsIgnoredAfterPushMs = 100
  const session = await KatanaSession.connect(() => {})
  try {
    await session.snapshot()
    const started = performance.now()
    const patch = await session.recall(1, amp.channel)
    assert.equal(patch.slot, 1)
    assert.ok(performance.now() - started < 100, 'Recall should finish from the push without waiting on a read')
    const next = await session.snapshot()
    assert.equal(next.slot, 1, 'The next operation should wait for the amp to settle')
  } finally {
    session.close()
  }
})

test('bank recall reads the parts of the patch the amp did not push', async () => {
  const { amp } = mockAmp()
  amp.recallPush = 'partial'
  amp.droppedRecallReads = ['96,0,0,0']
  const session = await KatanaSession.connect(() => {})
  try {
    const patch = await session.recall(1)
    assert.equal(patch.slot, 1)
    assert.equal(patch.name, 'Current patch 1')
    assert.equal(patch.patch.amp[1], 38)
    assert.deepEqual(selectedSlots(amp.sent), [1])
  } finally {
    session.close()
  }
})

test('bank recall polls the channel when the amp does not echo the switch', async () => {
  const { amp } = mockAmp()
  amp.recallPush = 'none'
  amp.droppedRecallReads = ['0,1,0,0']
  const session = await KatanaSession.connect(() => {})
  try {
    const patch = await session.recall(1, amp.channel)
    assert.equal(patch.slot, 1)
    assert.equal(patch.name, 'Current patch 1')
    assert.deepEqual(selectedSlots(amp.sent), [1], 'Polling should not resend the switch')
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
    patch = await applyControls(session, 'ns', { 0: 0, 1: 48, 2: 30 }, patch)
    patch = await applyControls(session, 'routing', { 0: 0, 1: 1, 2: 0, 3: 1 }, patch)
    assert.deepEqual([...patch.patch.ns], [0, 48, 30])
    assert.deepEqual([...patch.patch.routing], [0, 1, 0, 1])
    assert.deepEqual(signalChain(patch.patch.routing), [
      'ns',
      'boost',
      'eq',
      'amp',
      'pedal',
      'mod',
      'fx',
      'delay1',
      'delay2',
      'reverb',
      'loop',
    ])
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 5, 0x66], [0]),
      setData(0, [0x60, 0, 5, 0x67], [48]),
      setData(0, [0x60, 0, 5, 0x68], [30]),
      setData(0, [0x60, 0, 6, 0x20], [0]),
      setData(0, [0x60, 0, 6, 0x21], [1]),
      setData(0, [0x60, 0, 6, 0x22], [0]),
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
    ['boost', [0x60, 0, 0, 0x10]],
    ['mod', [0x60, 0, 1, 0]],
    ['fx', [0x60, 0, 3, 0]],
    ['delay1', [0x60, 0, 5, 0]],
    ['delay2', [0x60, 0, 5, 0x20]],
    ['reverb', [0x60, 0, 5, 0x40]],
    ['ns', [0x60, 0, 5, 0x66]],
    ['eq', [0x60, 0, 0, 0x40]],
    ['eq2', [0x60, 0, 0, 0x60]],
    ['pedal', [0x60, 0, 5, 0x50]],
    ['loop', [0x60, 0, 5, 0x62]],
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
    assert.ok(
      amp.sent
        .slice(start)
        .filter((packet) => packet[7] === 0x11 && packet[8] === 0x60)
        .every(
          (packet) =>
            targets.some(([, address]) => address.every((byte, index) => packet[8 + index] === byte)) &&
            packet[15] === 1,
        ),
    )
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
    patch = await applyControls(device, 'amp', { 0: 18 }, patch)
    patch = await applyControls(device, 'cabinet', { 0: 1, 1: 1, 45: 2, 1186: 0, 1187: -12 }, patch)
    assert.equal(patch.patch.amp[0], 18)
    assert.deepEqual(Array.from(patch.patch.cabinet.slice(1186, 1188)), [0, 38])
    assert.equal(patch.patch.cabinet[1179], 50)
    assert.equal(patch.patch.cabinet[1195], 50)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0, 0x21], [18]),
      setData(0, [0x60, 0, 0x0f, 0x38], [0]),
      setData(0, [0x60, 0, 0x0f, 0x39], [38]),
      setData(0, [0x60, 0, 6, 0x43], [2]),
      setData(0, [0x60, 0, 6, 0x17], [1]),
      setData(0, [0x60, 0, 6, 0x16], [1]),
    ])
    await assert.rejects(applyControls(device, 'amp', { 0: 26 }, patch), /Unsupported amp type/)
  } finally {
    device.close()
  }
})

test('FX loop mode and levels write only the loop and reverb exposes the Spring-only color', async () => {
  const { writes, liveMemory } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    let patch = await device.snapshot()
    patch = await applyControls(device, 'loop', { 1: 1, 2: 65, 3: 55 }, patch)
    assert.deepEqual([...patch.patch.loop], [0, 1, 65, 55])
    await assert.rejects(applyControls(device, 'reverb', { 11: 60 }, patch), /does not support/)
    patch = await applyControls(device, 'reverb', { 1: 5 }, patch)
    assert.equal(patch.patch.reverb[11], 70)
    patch = await applyControls(device, 'reverb', { 5: 3, 6: 14, 11: 60 }, patch)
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
    patch = await applyControls(device, 'eq', { 3: -3 }, patch)
    patch = await applyControls(device, 'eq2', { 1: 1 }, patch)
    patch = await applyControls(device, 'eq2', { 13: -2.5, [eq2PositionOffset]: 0 }, patch)
    const gain = parameters('eq2', patch.patch.eq2).find(({ offset }) => offset === 13)!
    assert.equal(parameterValue(patch.patch.eq2, gain), -2.5)
    const chain = signalChain(patch.patch.routing, patch.patch.eq2[eq2PositionOffset])
    assert.ok(chain.indexOf('eq2') < chain.indexOf('amp'))
    assert.ok(chain.indexOf('eq') > chain.indexOf('amp'))
    assert.equal(liveMemory[0x40 + 13], 24)
    assert.equal(liveMemory[0x60 + 3], 20)
    await assert.rejects(applyControls(device, 'eq2', { 13: -2.25 }, patch), /Unsupported/)
    await assert.rejects(applyControls(device, 'eq2', { 3: -3 }, patch), /does not support/)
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
    patch = await applyControls(device, 'pedal', { 2: 5, 3: 30 }, patch)
    patch = await applyControls(device, 'pedal', { 1: 1 }, patch)
    patch = await applyControls(device, 'pedal', { 8: -12, 9: 65 }, patch)
    await assert.rejects(applyControls(device, 'pedal', { 3: 50 }, patch), /does not support/)
    patch = await applyControls(device, 'pedal', { 1: 2 }, patch)
    patch = await applyControls(device, 'pedal', { 12: 45 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 5, 0x52], [5]),
      setData(0, [0x60, 0, 5, 0x53], [30]),
      setData(0, [0x60, 0, 5, 0x51], [1]),
      setData(0, [0x60, 0, 5, 0x58], [12]),
      setData(0, [0x60, 0, 5, 0x59], [65]),
      setData(0, [0x60, 0, 5, 0x51], [2]),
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
    patch = await applyControls(device, 'solo', { 1: 62, 1148: 1, 1149: 1, 1151: 2.5 }, patch)
    assert.equal(patch.patch.solo[1151], 29)
    assert.equal(liveMemory[0x15], 0)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 6, 0x14], [1]),
      setData(0, [0x60, 0, 6, 0x15], [62]),
      setData(0, [0x60, 0, 0x0f, 0x10], [1]),
      setData(0, [0x60, 0, 0x0f, 0x11], [1]),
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
    patch = await applyControls(device, 'assignments', { 0: 5, 3: 9, 66: 1, 195: 1, 1098: 2 }, patch)
    patch = await applyControls(device, 'assignments', { 244: 250, 246: 1500 }, patch)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 6, 0x3e], [5]),
      setData(0, [0x60, 0, 6, 0x41], [9]),
      setData(0, [0x60, 0, 0x0f, 8], [2]),
      setData(0, [0x60, 0, 7, 0], [1]),
      setData(0, [0x60, 0, 8, 1], [1]),
      setData(0, [0x60, 0, 8, 0x32], pack7(250, 2)),
      setData(0, [0x60, 0, 8, 0x34], pack7(1500, 2)),
    ])
    liveMemory[1025] = 2
    await assert.rejects(applyControls(device, 'assignments', { 244: 300 }, patch), /patch changed/)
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
    current = await applyControls(device, 'assignments', { 1090: 7, 1097: 9, 963: 1 }, current)
    current = await applyControls(device, 'assignments', { 1012: 240, 1014: 1350 }, current)
    assert.deepEqual(writes(), [
      setData(0, [0x60, 0, 0x0f, 0], [7]),
      setData(0, [0x60, 0, 0x0f, 7], [9]),
      setData(0, [0x60, 0, 0x0e, 1], [1]),
      setData(0, [0x60, 0, 0x0e, 0x32], pack7(240, 2)),
      setData(0, [0x60, 0, 0x0e, 0x34], pack7(1350, 2)),
    ])
    assert.deepEqual(Array.from(current.patch.assignments.subarray(1090, 1098)), [7, 0, 2, 1, 1, 2, 6, 9])
    const { gafc, midi } = await device.settings()
    const start = amp.sent.length
    assert.deepEqual([...(await device.applySettings('gafc', { 0: 9 }, gafc))], [9, 1, 2, 4, 5])
    assert.equal((await device.applySettings('midi', { 28: 61 }, midi))[28], 62)
    assert.deepEqual(
      amp.sent.slice(start).filter((msg) => msg[7] === 0x12),
      [setData(0, [0, 0, 1, 0x20], [9]), setData(0, [0, 2, 0, 28], [62])],
    )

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
    assert.deepEqual(selectedSlots(amp.sent), [])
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
    desired.Patch_0 = image.Patch_0.map((byte, offset) => (offset === 0x22 - 16 ? 72 : byte))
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
    assert.ok(
      amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10).every((message) => message[9] === 2),
    )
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
    renamed['Fx(1)'] = renamed['Fx(1)'].map((byte, index) => (index === 3 || index === 219 ? 12 : byte))
    await assert.rejects(device.writeMemory(7, renamed, 'Different name'), /destination changed/)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))
    assert.deepEqual(await device.writeMemory(7, renamed, 'Stored patch 7'), renamed)
    assert.deepEqual(await device.capturePatch(7), renamed)
    assert.equal((await device.channelNames())[7], 'Stage Lead')
    assert.equal(patchImageName(await device.capturePatch(8)), 'Stored patch 8')
    assert.deepEqual(
      amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10),
      [
        setData(0, [0x10, 7, 1, 0], renamed['Fx(1)'].slice(0, 128)),
        setData(0, [0x10, 7, 2, 0], renamed['Fx(1)'].slice(128)),
        setData(0, [0x10, 7, 0, 0], renamed.PatchName),
      ],
    )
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

test('a memory write accepts the bytes an MkII derives from the chain order', async () => {
  const { stored } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const image = await device.capturePatch(7)
    const derived = (bytes: number[]) => bytes.slice(0x40, 0x54)
    const reordered = { ...image, Patch_1: [...image.Patch_1], Patch_2: [...image.Patch_2] }
    reordered.Patch_1[1] = 5
    reordered.Patch_2[0] = 3

    const written = await device.writeMemory(7, reordered, 'Stored patch 7')
    assert.deepEqual(written.Patch_2, reordered.Patch_2)
    assert.equal(written.Patch_1[1], 5)
    assert.notDeepEqual(derived(written.Patch_1), derived(reordered.Patch_1))
    assert.deepEqual(written.Patch_1, Array.from(stored[7].slice(704, 795)))
  } finally {
    device.close()
  }
})

test('a memory write sends bytes an MkII derives even when nothing else differs', async () => {
  const { amp } = mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const image = await device.capturePatch(7)
    const stale = { ...image, Patch_1: image.Patch_1.map((byte, index) => (index === 0x40 ? byte ^ 1 : byte)) }
    assert.deepEqual(await device.writeMemory(7, stale, 'Stored patch 7'), image)
    assert.deepEqual(
      amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10),
      [setData(0, [0x10, 7, 5, 64], stale.Patch_1)],
    )
  } finally {
    device.close()
  }
})

test('a memory write still rejects mismatches next to the bytes an MkII derives', async () => {
  for (const index of [0x3f, 0x54]) {
    const { amp, stored } = mockAmp()
    const device = await KatanaSession.connect(() => {})
    try {
      const image = await device.capturePatch(7)
      const changed = { ...image, Patch_1: image.Patch_1.map((byte, at) => (at === index ? byte ^ 1 : byte)) }
      amp.onWrite = (address) => {
        if (address[0] === 0x10) stored[7][704 + index] = image.Patch_1[index]
      }
      await assert.rejects(device.writeMemory(7, changed, 'Stored patch 7'), /may be incomplete/)
    } finally {
      device.close()
    }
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
    assert.deepEqual(
      amp.sent.slice(start).filter((message) => message[7] === 0x12),
      [setData(0, [0x10, 5, 0, 0], renamed.PatchName)],
    )

    amp.holdWrites = true
    await assert.rejects(device.renameMemory(5, 'Unchanged', 'Lead'), /different patch name/)
    assert.deepEqual(await device.capturePatch(5), renamed)
  } finally {
    device.close()
  }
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
    assert.equal(
      amp.sent.slice(start).some((msg) => msg[9] !== 0 || msg[8] !== 0),
      false,
    )
    assert.equal(writes().length, 0)
    assert.deepEqual(
      amp.sent.slice(start).filter((msg) => msg[7] === 0x12),
      [
        setData(0, [0, 0, 0, 0x50], [1]),
        setData(0, [0, 0, 0, 0x5d], [18]),
        setData(0, [0, 0, 0, 0x2e], [1]),
        setData(0, [0, 0, 0, 0x10], [1]),
        setData(0, [0, 0, 1, 0x18], [4]),
        setData(0, [0, 0, 1, 0x19], [10]),
        setData(0, [0, 0, 1, 0x11], [1]),
        setData(0, [0, 0, 1, 0x10], [1]),
        setData(0, [0, 0, 0, 0x2c], [79]),
        setData(0, [0, 0, 0, 0x2d], [16]),
        setData(0, [0, 0, 0, 0x2b], [2]),
      ],
    )
    systemMemory[0x29] = 2
    const before = amp.sent.filter((msg) => msg[7] === 0x12).length
    await assert.rejects(device.applySettings('lineOut', { 0x92: 1 }, lineOut), /settings changed/)
    await assert.rejects(device.applySettings('globalEq', { 0x29: 1 }, eq), /support that control/)
    assert.equal(amp.sent.filter((msg) => msg[7] === 0x12).length, before)
  } finally {
    device.close()
  }
})

test('USB rejects stale channels, changed algorithms, and writes without readback', async () => {
  const { amp, liveMemory, writes } = mockAmp()
  const session = await KatanaSession.connect(() => {})
  try {
    const patch = await session.snapshot()
    amp.channel = 6
    await assert.rejects(applyControls(session, 'delay1', { 2: 500 }, patch), /changed channels/)
    amp.channel = 5
    liveMemory[641] = 7
    await assert.rejects(applyControls(session, 'delay1', { 2: 500 }, patch), /patch changed/)
    liveMemory[0x22] = 55
    await assert.rejects(applyControls(session, 'amp', { 1: 45 }, patch), /patch changed/)
    await assert.rejects(
      applyControls(session, 'routing', { 0: 7 }, patch),
      (error) => error instanceof EditRejectedError && /Unsupported chain pattern/.test(error.message),
    )
    await assert.rejects(
      applyControls(session, 'amp', { 1: 45 }, patch),
      (error) => !(error instanceof EditRejectedError),
    )
    assert.equal(writes().length, 0)
    liveMemory[641] = 0
    amp.holdWrites = true
    await assert.rejects(applyControls(session, 'delay1', { 2: 500 }, patch), /different value/)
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
    assert.deepEqual(names, [
      'Panel',
      'Stored patch 1',
      'Stored patch 2',
      '',
      '',
      'Stored patch 5',
      'Stored patch 6',
      '',
      '',
    ])

    const active = await session.recall(6)
    assert.equal(active.channel, channels[6])
    assert.deepEqual(selectedSlots(amp.sent), [6])
    await assert.rejects(session.recall(3), /Unknown Katana slot/)
    await assert.rejects(applyControls(session, 'routing', { 1: 1 }, active), /does not support/)
    await assert.rejects(applyControls(session, 'assignments', { 1: 1 }, active), /does not support/)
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
    backup.system.Midi![8] = 0x7f // Placeholder for an unsupported GA-FC control.
    backup.patches[5] = renamePatchImage(tones[2], 'New B1 name')
    const encoded = encodeAmpBackup(backup.patches, backup.system, backup.model)
    const file = JSON.parse(encoded)
    assert.equal(file.model, 'KATANA-50 Mk II')
    assert.equal(file.system['System%Midi'].length, 21)
    assert.equal(file.system['System%GafcSetting'], undefined)
    assert.equal(file.userPatch.length, 9)
    for (const slot of [3, 4, 7, 8]) assert.equal(file.userPatch[slot], null)
    const restore = decodeAmpBackup(encoded)
    assert.deepEqual(
      restore.patches.map(({ slot }) => slot),
      [0, 1, 2, 5, 6],
    )
    assert.equal(restore.settings?.midi?.[8], undefined)

    const sent = amp.sent.length
    await assert.rejects(
      session.restoreAmpBackup(
        {
          patches: [...restore.patches, { slot: 3, image: tones[2] }],
        },
        names,
        () => assert.fail('Invalid destination was written'),
      ),
      /invalid or repeated/,
    )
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
      snapshot = await applyControls(device, 'soloDelay', { 2: 900, 5: 120, 7: 2, 9: 1 }, snapshot)
      assert.equal(snapshot.patch.soloDelay[5], 120)
      assert.deepEqual(writes(), [
        setData(0, [0x60, 0, 0x0f, 0x1a], [1]),
        setData(0, [0x60, 0, 0x0f, 0x1c], pack7(900, 2)),
        setData(0, [0x60, 0, 0x0f, 0x1f], [120]),
        setData(0, [0x60, 0, 0x0f, 0x21], [2]),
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
      assert.deepEqual([...(await device.applySettings('powerControl', { 0: 2 }, settings.powerControl))], [2])
      assert.deepEqual(
        amp.sent.slice(start).filter((msg) => msg[7] === 0x12),
        [setData(0, [0, 0, 0, 0x2f], [2])],
      )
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
    await assert.rejects(applyControls(other, 'soloDelay', { 2: 800 }, snapshot), /does not support/)
    await assert.rejects(other.applySettings('powerControl', { 0: 2 }, settings.powerControl), /does not support/)
    assert.ok(
      !amp.sent.some(
        (message) => message.slice(8, 12).join(',') === '96,0,15,26' || message.slice(8, 12).join(',') === '0,0,0,47',
      ),
    )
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
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /Multiple Katana editor ports/,
  )
  access.inputs.delete('another')

  const [editor] = access.inputs.values()
  editor.open = async () => {
    throw new DOMException('Port is in use', 'InvalidAccessError')
  }
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /Close BOSS Tone Studio/,
  )
})

test('USB session rejects an unrecognized model before enabling editor mode', async () => {
  const { amp } = mockAmp(0x20)
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /Katana model is unsupported/,
  )
  assert.equal(amp.sent.length, 1)
})

test('USB session stops on a different protocol and handles unplug', async () => {
  const { amp, writes, unplug } = mockAmp()
  amp.version = 5
  await assert.rejects(
    KatanaSession.connect(() => {}),
    /protocol \(08\)/,
  )
  assert.equal(writes().length, 0)
  amp.version = 8
  let disconnected = false
  const session = await KatanaSession.connect(() => {
    disconnected = true
  })
  const reading = session.snapshot()
  unplug()
  await assert.rejects(reading, /disconnected/)
  assert.equal(disconnected, true)
})

test('asks which MIDI ports to use when no port is named for a Katana', async () => {
  const { access } = mockAmp()
  const [editor, control] = access.inputs.values()
  const [output] = access.outputs.values()
  Object.assign(editor, { id: 'in-1', name: 'USB MIDI Interface' })
  Object.assign(control, { id: 'in-2', name: 'USB MIDI Interface 2' })
  Object.assign(output, { id: 'out-1', name: 'USB MIDI Interface' })
  const requests: PortRequest[] = []

  await assert.rejects(
    KatanaSession.connect(() => {}),
    /No Katana editor port found/,
  )
  await assert.rejects(
    KatanaSession.connect(
      () => {},
      undefined,
      undefined,
      async (request) => {
        requests.push(request)
        return undefined
      },
    ),
    ConnectionCanceledError,
  )
  const session = await KatanaSession.connect(
    () => {},
    undefined,
    undefined,
    async () => ({ input: 'in-1', output: 'out-1' }),
  )
  try {
    assert.equal(session.model.name, 'Katana-100 MkII')
  } finally {
    session.close()
  }
  assert.deepEqual(requests, [
    {
      reason: 'none',
      inputs: [
        { id: 'in-1', name: 'USB MIDI Interface' },
        { id: 'in-2', name: 'USB MIDI Interface 2' },
      ],
      outputs: [{ id: 'out-1', name: 'USB MIDI Interface' }],
    },
  ])
})

test('asks which Katana to use when more than one is connected', async () => {
  const { access, Port } = mockAmp()
  const [output] = access.outputs.values()
  Object.assign(output, { id: 'out-1' })
  access.outputs.set('second', Object.assign(new Port(), { id: 'out-2' }) as never)
  Object.assign(access.inputs.get('editor')!, { id: 'in-1' })
  let reason: string | undefined
  const session = await KatanaSession.connect(
    () => {},
    undefined,
    undefined,
    async (request) => {
      reason = request.reason
      return { input: 'in-1', output: 'out-1' }
    },
  )
  session.close()
  assert.equal(reason, 'multiple')
})
