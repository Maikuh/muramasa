import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { EditRejectedError, KatanaSession } from '../src/lib/katana.ts'
import { mk1DeviceOffset, mk1Image, mk1PatchChunks } from '../src/lib/mk1.ts'
import { modelParameters, regions, supportsPatchField } from '../src/lib/mkii.ts'
import { katanaModel } from '../src/lib/katana-model.ts'
import { setData } from '../src/lib/sysex.ts'
import { mockMk1 } from './support/mock-mk1.ts'
import { restoreMidiGlobals } from './support/mock-amp.ts'

restoreMidiGlobals()
const katana100 = katanaModel(0x01)!

test('Mk1 offsets stay inside the ranges its Tone Studio reads', () => {
  for (let offset = 0; offset < 1992; offset++) {
    const device = mk1DeviceOffset(offset)
    if (device === undefined) continue
    assert.ok(
      mk1PatchChunks.some(([from, size]) => device >= from && device < from + size),
      `MkII offset ${offset} maps outside the Mk1 chunks`,
    )
  }
  assert.equal(mk1DeviceOffset(0x21), 81)
})

test('Mk1 hides MkII-only blocks and choices', () => {
  assert.equal(supportsPatchField(katana100, 'eq2', 0), false)
  assert.equal(supportsPatchField(katana100, 'pedal', 0), false)
  assert.equal(supportsPatchField(katana100, 'amp', 0), true)
  const reverb = modelParameters(katana100, 'reverb', new Uint8Array(regions.reverb.length)).find(
    ({ offset }) => offset === 1,
  )!
  assert.deepEqual(
    reverb.options!.map(({ value }) => value),
    [1, 3, 4, 5, 6],
  )
  const chain = modelParameters(katana100, 'routing', new Uint8Array(regions.routing.length)).find(
    ({ offset }) => offset === 0,
  )!
  assert.deepEqual(
    chain.options!.map(({ value }) => value),
    [0, 1, 3],
  )
})

test('Mk1 patch reads convert to MkII layout with MkII defaults elsewhere', () => {
  const device = new Uint8Array(3 * 2048)
  device[mk1DeviceOffset(800)!] = 2
  const image = mk1Image(device)
  assert.equal(image[800], 3)
})

test('USB session edits an original Katana through the MkII layout', async () => {
  const { amp, temporary, notify, writes } = mockMk1()
  const changes: [number | undefined, number[]][] = []
  const session = await KatanaSession.connect(
    () => assert.fail('Unexpected disconnect'),
    (offset, data) => changes.push([offset, Array.from(data)]),
  )
  try {
    assert.equal(session.model.name, 'Katana-100')
    let snapshot = await session.snapshot()
    assert.equal(snapshot.name, 'Mk1 lead')
    assert.equal(snapshot.patch.amp[0], 24)
    assert.equal(snapshot.patch.routing[0], 3)

    snapshot = await session.apply('amp', { 1: 45 }, snapshot)
    assert.equal(temporary[mk1DeviceOffset(0x22)!], 45)
    snapshot = await session.apply('routing', { 0: 1 }, snapshot)
    assert.equal(temporary[mk1DeviceOffset(800)!], 1)
    assert.equal(snapshot.patch.routing[0], 1)
    await assert.rejects(session.apply('routing', { 0: 2 }, snapshot))
    assert.ok(writes().every((message) => message[8] === 0x60))

    notify(setData(0, [0x60, 0, 0, 82], [33]))
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(changes.at(-1), [0x22, [33]])

    snapshot = await session.recall(5, snapshot.slot)
    assert.equal(amp.channel, 5)
  } finally {
    session.close()
  }
})

test('Mk1 memories round-trip and reject MkII-only values', async () => {
  const { stored } = mockMk1()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const [first] = await session.captureMemories(() => {})
    assert.equal(first.Patch_2[0], 0)
    const edited = { ...first, PatchName: Array.from('Copied'.padEnd(16), (letter) => letter.charCodeAt(0)) }
    edited.Patch_2 = [3, ...first.Patch_2.slice(1)]
    edited.Patch_0 = first.Patch_0.slice()
    edited.Patch_0[0x21 - 16] = 9
    await session.writeMemory(1, edited, 'Stored 1')
    assert.equal(stored[1][mk1DeviceOffset(800)!], 2)
    assert.equal(stored[1][mk1DeviceOffset(0x21)!], 9)
    edited.Patch_2 = [2, ...first.Patch_2.slice(1)]
    await assert.rejects(session.writeMemory(1, edited, 'Copied'), EditRejectedError)
  } finally {
    session.close()
  }
})
