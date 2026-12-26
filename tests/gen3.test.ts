import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { KatanaSession } from '../src/lib/katana.ts'
import { EditRejectedError } from '../src/lib/patch-io.ts'
import { gen3Image, gen3PatchAddress, gen3PatchImage, gen3ReadRanges, gen3Writes } from '../src/lib/gen3.ts'
import { liveSetLibrary } from '../src/lib/live-sets.ts'
import { exportTsl, importTsl } from '../src/lib/tsl.ts'
import { effectColorLayout, modelParameters, regions, supportsPatchField } from '../src/lib/mkii.ts'
import { gen3SystemOffsets, systemFields } from '../src/lib/system-settings.ts'
import { katanaModel } from '../src/lib/katana-model.ts'
import { gen3ModelId, setData } from '../src/lib/sysex.ts'
import { decodeAmpBackup, encodeAmpBackup } from '../src/lib/amp-backup.ts'
import { unsupportedPatchValues } from '../src/lib/patch-check.ts'
import { gen3PatchSize, patchImageName, renamePatchImage } from '../src/lib/patch-image.ts'
import type { PatchImage } from '../src/lib/patch-image.ts'
import { applyControls } from './support/controls.ts'
import { gen3Patch, mockGen3 } from './support/mock-gen3.ts'
import { restoreMidiGlobals } from './support/mock-amp.ts'

restoreMidiGlobals()
const katana100 = katanaModel(0x06, 'gen3')!

test('Gen 3 patch addresses follow PATCH(slot + 1)', () => {
  assert.deepEqual(gen3PatchAddress(0), [0x20, 0, 0, 0])
  assert.deepEqual(gen3PatchAddress(3584 + 2), [0x20, 0, 0x1c, 2])
  assert.deepEqual(gen3PatchAddress(0, 0), [0x20, 0x10, 0, 0])
  assert.deepEqual(gen3PatchAddress(0, 7), [0x21, 0, 0, 0])
  assert.deepEqual(gen3PatchAddress(0, 8), [0x21, 0x10, 0, 0])
})

test('Gen 3 patches convert to MkII layout for the active colors', () => {
  const image = gen3Image(gen3Patch('Gen 3 lead'))
  assert.equal(image[0x21], 31) // Lead variation.
  assert.equal(image[0x22], 70)
  assert.equal(image[0x28], 60)
  assert.equal(image[0x21 + 2], 40) // Resonance.
  assert.equal(image[129], 29) // Mod red: Chorus.
  assert.equal(image[641], 8) // Tape Echo.
  assert.deepEqual([image[642], image[643]], [3, 116]) // 500 ms.
  assert.equal(image[705], 5) // Spring.
  assert.deepEqual([image[790], image[791]], [1, 1])
  assert.deepEqual(
    gen3ReadRanges(129, 131, [0, 1, 0, 0, 0]).map(([from]) => from),
    [2304, 3840],
  )
})

test('Gen 3 writes reject MkII-only values and keep Contour consistent', () => {
  const device = gen3Patch('x')
  assert.equal(gen3Writes(0x21, [0], device), undefined) // Natural Clean is a MkII Sneaky Amp.
  assert.equal(gen3Writes(705, [3], device), undefined) // Hall 2.
  assert.deepEqual(gen3Writes(791, [0], device), [{ offset: 8192, bytes: [1] }])
  device[8192] = 0
  assert.equal(gen3Writes(791, [2], device), undefined)
  assert.deepEqual(gen3Writes(790, [1], device), [{ offset: 8192, bytes: [1] }])
})

test('Gen 3 hides MkII-only fields and choices', () => {
  assert.equal(supportsPatchField(katana100, 'amp', 8), false)
  assert.equal(supportsPatchField(katana100, 'amp', 2), true)
  const amp = modelParameters(katana100, 'amp', new Uint8Array(regions.amp.length))
  assert.equal(amp.find(({ offset }) => offset === 1)!.max, 100)
  assert.ok(amp.some(({ label }) => label === 'Power amp variation'))
  // The Gen 3 has no Sneaky Amps, only its five voices and their variations.
  assert.deepEqual(
    amp.find(({ offset }) => offset === 0)!.options!.map(({ value }) => value),
    [1, 8, 11, 24, 23, 28, 29, 30, 31, 32],
  )
  const reverb = modelParameters(katana100, 'reverb', new Uint8Array(regions.reverb.length)).find(
    ({ offset }) => offset === 1,
  )!
  assert.deepEqual(
    reverb.options!.map(({ value }) => value),
    [1, 2, 4, 5, 6],
  )
})

test('USB session edits a Katana Gen 3 through the MkII layout', async () => {
  const { amp, temporary, notify, writes } = mockGen3()
  const changes: [number | undefined, number[]][] = []
  const session = await KatanaSession.connect(
    () => assert.fail('Unexpected disconnect'),
    (offset, data) => changes.push([offset, Array.from(data)]),
  )
  try {
    assert.equal(session.model.name, 'Katana-100 Gen 3')
    let snapshot = await session.snapshot()
    assert.equal(snapshot.name, 'Gen 3 lead')
    assert.equal(snapshot.patch.amp[0], 31)
    assert.equal(snapshot.patch.mod[1], 29)

    snapshot = await applyControls(session, 'amp', { 1: 45 }, snapshot)
    assert.equal(temporary[768], 45)
    snapshot = await applyControls(session, 'amp', { 0: 8 }, snapshot)
    assert.deepEqual([temporary[775], temporary[777]], [1, 0])
    snapshot = await applyControls(session, 'delay1', { 2: 1000 }, snapshot)
    assert.deepEqual(Array.from(temporary.subarray(5121, 5125)), [0, 3, 14, 8])
    // Mod red edits FX_DETAIL(2), not the green block.
    const field = modelParameters(katana100, 'mod', snapshot.patch.mod).find(
      ({ offset, options }) => offset > 1 && !options,
    )!
    const [write] = gen3Writes(regions.mod.base + field.offset, [33], temporary)!
    assert.ok(write.offset >= 3840 && write.offset < 4096)
    snapshot = await session.applyControl('mod', field.offset, 33, snapshot)
    assert.equal(temporary[write.offset], 33)
    await assert.rejects(applyControls(session, 'reverb', { 1: 0 }, snapshot), EditRejectedError)
    assert.ok(writes().every((message) => message[7] === 0x20 && message[8] === 0))

    notify(setData(0, [0x20, 0, 6, 0], [55], gen3ModelId))
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(changes.at(-1), [0x22, [55]])

    const reported = changes.length
    notify(setData(0, [0x10, 0, 2, 0], [1], gen3ModelId))
    notify(setData(0, [0, 0, 0, 0], [0, 3], gen3ModelId))
    // A color switch reports only the selector. Patch sync rereads the whole patch for it.
    notify(setData(0, [0x20, 0, 4, 1], [0], gen3ModelId))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const [channel, ...color] = changes.slice(reported)
    assert.deepEqual(channel, [undefined, [0, 3]], 'A system report should be ignored and a channel report passed on')
    assert.deepEqual(color, [[regions.colors.base + effectColorLayout.mod.selector, [0]]])

    const beforeRecall = changes.length
    snapshot = await session.recall(5, snapshot.slot)
    assert.equal(amp.channel, 5)
    assert.equal(snapshot.slot, 5)
    assert.equal(snapshot.name, 'Stored 5')
    assert.equal(changes.length, beforeRecall, 'The pushed patch is part of the recall, not an amp-side edit')
  } finally {
    session.close()
  }
})

test('Gen 3 memories read names and write at PATCH(slot + 1)', async () => {
  const { stored } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const names = await session.channelNames()
    assert.equal(names[1], 'Stored 1')
    const [first] = await session.captureMemories(() => {})
    assert.equal(first.Gen3Patch?.length, gen3PatchSize)

    // A tone from another Katana has no Gen 3 blocks, so its MkII bytes are translated.
    const { Gen3Patch: _, ...translated } = first
    const edited = { ...translated, PatchName: Array.from('Copied'.padEnd(16), (letter) => letter.charCodeAt(0)) }
    edited.Patch_0 = first.Patch_0.slice()
    edited.Patch_0[0x22 - 16] = 12
    await session.writeMemory(1, edited, 'Stored 1')
    assert.equal(stored[1][768], 12)
    assert.equal(String.fromCharCode(...stored[1].subarray(0, 6)), 'Copied')

    // A Gen 3 tone keeps every color, including inactive ones, and takes its name from PatchName.
    stored[1][3584 + 5] = 77 // FX_DETAIL(1): mod green, inactive in this patch.
    const [copied] = await session.captureMemories(() => {})
    await session.writeMemory(2, renamePatchImage(copied, 'Clone'), names[2])
    assert.equal(stored[2][3584 + 5], 77)
    assert.equal(stored[2][768], 12)
    assert.equal(String.fromCharCode(...stored[2].subarray(0, 5)), 'Clone')
  } finally {
    session.close()
  }
})

// The mock's stored tones select mod red and Contour 2.
const modColor = 826 - 800
const contourSwitch = 790 - 704

async function translatedTone(session: KatanaSession) {
  const { Gen3Patch: _, ...tone } = await session.capturePatch(1)
  return tone as PatchImage
}

test('a MkII tone with other effect colors writes to the colors it selects', async () => {
  const { stored, temporary } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const tone = await translatedTone(session)
    tone.Patch_2[modColor] = 0
    tone.Patch_2[807 - 800] = tone['Fx(1)'][1]
    tone['Fx(1)'][20] = 5
    const red = stored[2].slice(3840, 3840 + 225)
    await session.writeMemory(2, tone, 'Stored 2')
    assert.equal(stored[2][513], 0)
    assert.equal(stored[2][3584 + 18], 5)
    assert.deepEqual(stored[2].slice(3840, 3840 + 225), red, 'The unselected color should keep its settings')

    await session.previewPatch(tone, 1)
    assert.equal(temporary[3584 + 18], 5)
  } finally {
    session.close()
  }
})

test('a MkII tone sets Contour whatever the destination had', async () => {
  const { stored } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const tone = await translatedTone(session)
    for (const [enabled, preset, before, after] of [
      [1, 2, 0, 3],
      [0, 0, 2, 0],
      [0, 1, 2, 0],
      [0, 1, 0, 0],
    ]) {
      stored[2][8192] = before
      tone.Patch_1.splice(contourSwitch, 2, enabled, preset)
      await session.writeMemory(2, tone, String.fromCharCode(...stored[2].subarray(0, 16)).trim())
      assert.equal(stored[2][8192], after)
    }
  } finally {
    session.close()
  }
})

test('a MkII tone the Gen 3 cannot play is refused before anything is written', async () => {
  const { writes } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const tone = await translatedTone(session)
    tone.Patch_1[1] = 3 // Hall 2.
    await assert.rejects(session.writeMemory(2, tone, 'Stored 2'), EditRejectedError)
    assert.equal(writes().length, 0)
  } finally {
    session.close()
  }
})

test('an edit the Gen 3 cannot store is rejected without asking for a reread', async () => {
  const { temporary, writes } = mockGen3()
  temporary[8192] = 0
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const snapshot = await session.snapshot()
    await assert.rejects(session.applyControl('cabinet', 1, 1, snapshot), EditRejectedError)
    assert.equal(writes().length, 0)
  } finally {
    session.close()
  }
})

test('MkII gain above the Gen 3 range is flagged and lowered to its maximum', async () => {
  const { stored } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const tone = await translatedTone(session)
    tone.Patch_0[0x22 - 16] = 120
    assert.ok(!unsupportedPatchValues(tone).includes('Amp gain'))
    assert.ok(unsupportedPatchValues(tone, katana100).includes('Amp gain'))
    await session.writeMemory(2, tone, 'Stored 2')
    assert.equal(stored[2][768], 100)
  } finally {
    session.close()
  }
})

test('Gen 3 amp settings read and write in SYSTEM blocks', async () => {
  const { system } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const settings = await session.settings()
    assert.equal(settings.globalEq[gen3SystemOffsets.eqPreset], 1)
    assert.equal(settings.globalEq[gen3SystemOffsets.eqGraphic[1] + 2], 30)
    assert.equal(settings.lineOut[gen3SystemOffsets.mics[1] + 3], 20)
    assert.equal(settings.usbAudio[1], 50)
    assert.equal(settings.midi[0], 3)
    const ccs = systemFields('midi', katana100).filter(({ offset }) => offset >= 256 && offset < 512)
    assert.equal(ccs.length, 19)
    await session.applySettings('lineOut', { [gen3SystemOffsets.airFeel]: 2 }, settings.lineOut)
    assert.equal(system[3073], 2)
    await session.applySettings('midi', { 256: 40 }, settings.midi)
    assert.equal(system[4864], 40)
    await session.applySettings('powerAmpIn', { 2: 5 }, settings.powerAmpIn)
    assert.equal(system[3842], 25)
  } finally {
    session.close()
  }
})

test('Gen 3 amp backups keep Gen 3 settings', async () => {
  const { system } = mockGen3()
  const session = await KatanaSession.connect(() => assert.fail('Unexpected disconnect'))
  try {
    const image = await session.captureAmpBackup(() => {})
    assert.deepEqual(image.system.LINEOUT_COM, [1, 1, 1])
    image.system.LINEOUT_COM![1] = 0
    const encoded = encodeAmpBackup(image.patches, image.system, image.model)
    const file = JSON.parse(encoded)
    assert.equal(file.device, 'KATANA Gen3')
    assert.equal(file.model, 'KATANA3')
    assert.deepEqual(file.system['SYSTEM%LINEOUT_COM'], ['01', '00', '01'])
    assert.equal(file.userPatch[0]['PATCH%COM'].length, 16)
    assert.equal(file.userPatch[0]['PATCH%FX_DETAIL(1)'].length, 225)
    assert.equal(Object.keys(file.userPatch[0]).length, 78)
    const backup = decodeAmpBackup(encoded)
    assert.equal(backup.family, 'gen3')
    assert.deepEqual(backup.patches[0].image.Gen3Patch, image.patches[0]!.Gen3Patch)
    assert.equal(backup.settings?.lineOut?.[gen3SystemOffsets.airFeel], 0)
    await session.restoreAmpBackup(backup, await session.channelNames(), () => {})
    assert.equal(system[3073], 0)
  } finally {
    session.close()
  }
})

test('Gen 3 assignments map functions, parameters and pedal ranges', () => {
  const device = gen3Patch('x')
  device[47 * 256] = 2 // Expression pedal: Pedal FX.
  device[46 * 256 + 3] = 9 // Chorus knob: crossover frequency.
  device.set([0, 5, 13, 12], 49 * 256 + 1) // Delay heel: 1500 ms.
  device[50 * 256 + 9] = 90 // Chorus toe.
  const image = gen3Image(device)
  const base = regions.assignments.base
  assert.equal(image[base], 9)
  assert.equal(image[base + 66 + 3], 10)
  assert.deepEqual([image[base + 242 + 2], image[base + 242 + 3]], [11, 92])
  assert.equal(image[base + 242 + 10 + 1], 90)
  assert.deepEqual(gen3Writes(base + 66 + 3, [5], device), [{ offset: 46 * 256 + 3, bytes: [10] }])
  assert.deepEqual(gen3Writes(base, [2], device), [{ offset: 47 * 256, bytes: [3] }])
  assert.equal(supportsPatchField(katana100, 'assignments', 0), true)
  assert.equal(supportsPatchField(katana100, 'assignments', 1098), true)
})

test('Gen 3 Live Sets use the Gen 3 Tone Studio format', () => {
  const tone = gen3PatchImage(gen3Patch('Lead'))
  const set = { id: 'set', name: 'Gig', patches: [{ id: 'p', image: renamePatchImage(tone, 'Solo') }] }
  const file = JSON.parse(exportTsl(set, 'gen3'))
  assert.equal(file.device, 'KATANA Gen3')
  assert.equal(file.formatRev, '0000')
  assert.equal(
    String.fromCharCode(...file.data[0][0].paramSet['PATCH%COM'].slice(0, 4).map((b: string) => parseInt(b, 16))),
    'Solo',
  )

  const imported = importTsl(JSON.stringify(file), 'fallback')
  assert.equal(imported.name, 'Gig')
  assert.equal(patchImageName(imported.patches[0].image), 'Solo')
  assert.deepEqual(imported.patches[0].image.Gen3Patch!.slice(16), tone.Gen3Patch!.slice(16))

  const mkii = JSON.parse(exportTsl(set))
  assert.equal(mkii.device, 'KATANA MkII')
  assert.ok(!Object.keys(mkii.data[0][0].paramSet).some((key) => key.includes('Gen3')))
  const { Gen3Patch: _, ...translated } = tone
  assert.throws(() => exportTsl({ ...set, patches: [{ id: 'p', image: translated }] }, 'gen3'), /not captured/)
})

test('Live Sets store patch blocks as base64 and read older number lists', async () => {
  const storage = new Map<string, string>()
  const globals = globalThis as unknown as Record<string, unknown>
  const previous = { localStorage: globals.localStorage, locks: Object.getOwnPropertyDescriptor(navigator, 'locks') }
  globals.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  }
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: (_: string, task: () => unknown) => Promise.resolve(task()) },
  })
  try {
    const tone = gen3PatchImage(gen3Patch('Lead'))
    const set = { id: 'set', name: 'Gig', patches: [{ id: 'p', image: tone }] }
    await liveSetLibrary.save(liveSetLibrary.read(), [set])
    const raw = storage.get('muramasa.live-sets.v1')!
    assert.equal(typeof JSON.parse(raw)[0].patches[0].image.Gen3Patch, 'string')
    assert.ok(raw.length < 8000)
    assert.deepEqual(liveSetLibrary.read().items[0].patches[0].image.Gen3Patch, tone.Gen3Patch)

    const mkii = JSON.parse(raw)[0].patches[0].image
    assert.ok(
      Object.entries(mkii).every(([, bytes]) => typeof bytes === 'string'),
      'Every block should be base64',
    )

    const legacy = JSON.parse(raw)
    legacy[0].patches[0].image = Object.fromEntries(
      Object.entries(tone).map(([key, bytes]) => [key, Array.from(bytes as number[])]),
    )
    storage.set('muramasa.live-sets.v1', JSON.stringify(legacy))
    assert.deepEqual(liveSetLibrary.read().items[0].patches[0].image, tone, 'Older number-list saves should still load')
  } finally {
    globals.localStorage = previous.localStorage
    if (previous.locks) Object.defineProperty(navigator, 'locks', previous.locks)
    else delete (navigator as unknown as Record<string, unknown>).locks
  }
})
