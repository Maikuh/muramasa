import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { UsbConnection } from '../src/lib/usb-connection.svelte.ts'
import { setData } from '../src/lib/sysex.ts'
import { mockAmp, restoreMidiGlobals } from './support/mock-amp.ts'

restoreMidiGlobals()

const gainAddress = [0x60, 0, 0, 0x22]
const until = async (condition: () => boolean) => {
  for (let tries = 0; !condition(); tries++) {
    assert.ok(tries < 200, 'Timed out waiting for the USB connection')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function connected() {
  const mock = mockAmp()
  Object.assign(window, { setTimeout, clearTimeout })
  const usb = new UsbConnection(() => {})
  await usb.connect()
  assert.ok(usb.session && usb.snapshot, usb.notices.alerts[0]?.message)
  return { ...mock, usb }
}

test('rapid edits to one control send the first and the latest value only', async () => {
  const { usb, writes } = await connected()
  try {
    const sent = () =>
      writes()
        .filter((message) => message.slice(8, 12).join() === gainAddress.join())
        .map((message) => message[12])
    for (const value of [50, 51, 52, 53]) usb.enqueueControl({ kind: 'patch', block: 'amp', offset: 1, value })
    assert.ok(usb.edited)
    await until(() => !usb.busy)
    assert.deepEqual(sent(), [50, 53])
    assert.equal(usb.snapshot!.patch.amp[1], 53)
    assert.equal(usb.notices.status?.message, 'Changes verified on the amp.')
  } finally {
    usb.disconnect()
  }
})

test('edits to different controls keep their order', async () => {
  const { usb, writes } = await connected()
  try {
    usb.enqueueControl({ kind: 'patch', block: 'amp', offset: 1, value: 40 })
    usb.enqueueControl({ kind: 'patch', block: 'amp', offset: 3, value: 41 })
    usb.enqueueControl({ kind: 'patch', block: 'amp', offset: 1, value: 42 })
    await until(() => !usb.busy)
    const amp = writes()
      .filter((message) => message[9] === 0 && message[10] === 0 && [0x22, 0x24].includes(message[11]))
      .map((message) => [message[11], message[12]])
    assert.deepEqual(amp, [
      [0x22, 40],
      [0x24, 41],
      [0x22, 42],
    ])
  } finally {
    usb.disconnect()
  }
})

test('a rejected edit keeps the readback and reports why', async () => {
  const { usb, writes } = await connected()
  try {
    const before = writes().length
    // Gain stops at 120.
    usb.enqueueControl({ kind: 'patch', block: 'amp', offset: 1, value: 300 })
    await until(() => !usb.busy)
    assert.equal(writes().length, before)
    assert.equal(usb.needsRead, false)
    assert.deepEqual(
      usb.notices.alerts.map(({ key, kind }) => [key, kind]),
      [['edit', 'error']],
    )
  } finally {
    usb.disconnect()
  }
})

test('amp-side changes refresh the changed block', async () => {
  const { usb, notify, liveMemory } = await connected()
  try {
    liveMemory[0x22] = 77
    notify([0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x12, 0x60, 0, 0, 0x22, 77, (128 - ((0x60 + 0x22 + 77) % 128)) % 128, 0xf7])
    await until(() => usb.snapshot!.patch.amp[1] === 77)
  } finally {
    usb.disconnect()
  }
})

const settle = async (usb: UsbConnection) => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await until(() => !usb.busy)
}

test('amp-wide settings edits do not mark the sound as edited', async () => {
  const { usb } = await connected()
  try {
    await usb.readSettings()
    usb.enqueueControl({ kind: 'settings', block: 'lineOut', offset: 0x29, value: 2 })
    await settle(usb)
    assert.equal(usb.settings!.lineOut[0x29], 2)
    assert.equal(usb.edited, false)
  } finally {
    usb.disconnect()
  }
})

test('amp-side changes mark a stored channel as edited until it is selected again', async () => {
  const { usb, notify, liveMemory } = await connected()
  const turnGain = async (value: number, reselected = false) => {
    liveMemory[0x22] = value
    if (reselected) notify(setData(0, [0, 1, 0, 0], [0, 5]))
    notify(setData(0, [0x60, 0, 0, 0x22], [value]))
    await until(() => usb.snapshot!.patch.amp[1] === value)
    await settle(usb)
  }
  try {
    await turnGain(77)
    assert.equal(usb.edited, true)
    await turnGain(38, true)
    assert.equal(usb.edited, false)
  } finally {
    usb.disconnect()
  }
})

test('knobs turned on Panel are not unsaved edits', async () => {
  const { usb, amp, notify, liveMemory } = await connected()
  try {
    await usb.recall(0)
    assert.equal(amp.channel, 0)
    liveMemory[0x22] = 77
    notify(setData(0, [0x60, 0, 0, 0x22], [77]))
    await until(() => usb.snapshot!.patch.amp[1] === 77)
    assert.equal(usb.edited, false)
  } finally {
    usb.disconnect()
  }
})

function useStorage() {
  const storage = new Map<string, string>()
  const globals = globalThis as unknown as Record<string, unknown>
  const previous = globals.localStorage
  globals.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  }
  return { storage, restore: () => (globals.localStorage = previous) }
}

test('several connected Katanas always ask, and a uniquely named interface is reused', async () => {
  const { restore } = useStorage()
  try {
    for (const [name, asksAgain] of [
      ['KATANA', true],
      ['USB MIDI Interface', false],
    ] as const) {
      const { access, Port } = mockAmp()
      Object.assign(window, { setTimeout, clearTimeout })
      access.inputs.delete('control')
      access.inputs.set('second', new Port())
      access.outputs.set('second', Object.assign(new Port(), { send: () => assert.fail('Wrong amp') }) as never)
      for (const ports of [access.inputs, access.outputs])
        for (const [id, port] of ports) Object.assign(port, { id, name: id === 'editor' || asksAgain ? name : 'Other' })
      const usb = new UsbConnection(() => {})
      for (const asks of [true, asksAgain]) {
        const connecting = usb.connect()
        if (asks) {
          await until(() => !!usb.portRequest)
          usb.portRequest!.resolve({ input: 'editor', output: 'editor' })
        }
        await connecting
        assert.ok(usb.session, usb.notices.alerts[0]?.message)
        usb.disconnect()
      }
    }
  } finally {
    restore()
  }
})

test('a picked port pair is remembered only once the Katana answers', async () => {
  const { storage, restore } = useStorage()
  try {
    for (const answers of [false, true]) {
      storage.clear()
      const { access, amp, Port } = mockAmp()
      Object.assign(window, { setTimeout, clearTimeout })
      access.inputs.set('second', new Port())
      for (const ports of [access.inputs, access.outputs]) for (const [id, port] of ports) Object.assign(port, { id })
      if (!answers) amp.droppedReads.add('96,0,0,0')
      const usb = new UsbConnection(() => {})
      const connecting = usb.connect()
      await until(() => !!usb.portRequest)
      usb.portRequest!.resolve({ input: 'editor', output: 'editor' })
      await connecting
      assert.equal(!!usb.session, answers)
      assert.equal(storage.has('muramasa.midi-ports.v1'), answers, usb.notices.alerts[0]?.message)
      usb.disconnect()
    }
  } finally {
    restore()
  }
})
