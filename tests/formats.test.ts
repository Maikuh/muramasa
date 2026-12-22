import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { backupSystemLayout, decodeAmpBackup, encodeAmpBackup } from '../src/lib/amp-backup.ts'
import { KatanaSession } from '../src/lib/katana.ts'
import { decodeMemoryBackup, patchImageName, renamePatchImage } from '../src/lib/patch-image.ts'
import type { PatchImage } from '../src/lib/patch-image.ts'
import { exportTsl, importToneStudioBackup, importTsl } from '../src/lib/tsl.ts'
import { mockAmp, restoreMidiGlobals } from './support/mock-amp.ts'

restoreMidiGlobals()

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
    patch.paramSet['UserPatch%Patch_1'] = [
      ...patch.paramSet['UserPatch%Patch_1'].slice(0, 50),
      ...Array(46).fill('00'),
      ...independent,
    ]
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

test('current Live Sets fill blocks stored at older lengths but reject absent blocks', () => {
  const name = Array.from('Older blocks'.padEnd(16), (char) => char.charCodeAt(0).toString(16))
  const backup = { device: 'KATANA MkII', formatRev: '0001', system: {}, userPatch: [{ 'UserPatch%PatchName': name }] }
  const full = importToneStudioBackup(JSON.stringify(backup), 'Set')
  const file = JSON.parse(exportTsl(full))
  assert.equal(file.formatRev, '0002')
  const { paramSet } = file.data[0][0]
  const olderLengths = {
    'Fx(1)': 221,
    'Fx(2)': 221,
    KnobAsgn: 33,
    ExpPedalAsgn: 33,
    ExpPedalAsgnMinMax: 76,
    GafcExp1Asgn: 33,
    GafcExp1AsgnMinMax: 76,
    GafcExp2Asgn: 33,
    GafcExp2AsgnMinMax: 76,
  }
  for (const [key, length] of Object.entries(olderLengths)) paramSet[`UserPatch%${key}`].length = length
  paramSet['UserPatch%Fx(1)'][220] = '01'

  const { image } = importTsl(JSON.stringify(file), '').patches[0]
  assert.deepEqual(image['Fx(1)'].slice(-5), [1, 36, 50, 100, 0])
  assert.deepEqual({ ...image, 'Fx(1)': full.patches[0].image['Fx(1)'] }, full.patches[0].image)

  for (const absent of [undefined, []]) {
    const damaged = structuredClone(file)
    damaged.data[0][0].paramSet['UserPatch%Contour(3)'] = absent
    assert.throws(() => importTsl(JSON.stringify(damaged), ''), /missing or invalid Contour\(3\)/)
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
          chain_ptn: '1',
          preamp_a_gain: '72',
          delay_delay_time_h: 3,
          delay_delay_time_l: 116,
          fxbox_sel_fx2b: 2,
          fxbox_asgn_fx2b_y: 2,
          fx2_on_off: 1,
          fx2_sub_wah_type: 1,
          fx2_sub_wah_pedal_pos: 71,
          fx2_sub_wah_effect_level: 83,
          gafc_exp2_assign_delay_max_h: 3,
          gafc_exp2_assign_delay_max_l: 100,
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
  assert.ok(lead.source)
  assert.equal((lead.source.memo as { note: string }).note, 'Rock solo')
  const exported = exportTsl(set)
  assert.equal(JSON.parse(exported).device, 'KATANA MkII')
  assert.deepEqual(
    importTsl(exported, '').patches.map(({ image }) => image),
    set.patches.map(({ image }) => image),
  )
  assert.throws(() => importTsl(JSON.stringify({ ...source, version: '2.0.0' }), ''), /format 1.0.0/)
  assert.throws(
    () =>
      importTsl(
        JSON.stringify({
          ...source,
          patchList: [{ params: { preamp_a_gain: 'anything' } }],
        }),
        '',
      ),
    /invalid preamp_a_gain/,
  )
})

test('recovers tones from a Tone Studio backup and skips empty memory entries', () => {
  const name = (text: string) => Array.from(text.padEnd(16), (char) => char.charCodeAt(0).toString(16))
  const backup = {
    device: 'KATANA MkII',
    formatRev: '0003',
    system: { 'System%System': ['32'] },
    userPatch: [
      { 'UserPatch%PatchName': name('Panel'), 'UserPatch%Patch_0': ['01', '0B'] },
      null,
      { 'UserPatch%PatchName': name('Second tone') },
    ],
  }
  const set = importToneStudioBackup(JSON.stringify(backup), 'User backup')
  assert.equal(set.name, 'User backup')
  assert.deepEqual(
    set.patches.map(({ image }) => patchImageName(image)),
    ['Panel', 'Second tone'],
  )
  assert.deepEqual(set.patches[0].image.Patch_0.slice(0, 4), [1, 11, 50, 60])
  assert.deepEqual(set.patches[1].image['Contour(1)'], [0, 50])
  assert.ok(!exportTsl(set).includes('System%System'))
  assert.throws(() => importToneStudioBackup(JSON.stringify({ ...backup, userPatch: [null] }), ''), /contains no tones/)
  assert.throws(
    () => importToneStudioBackup(JSON.stringify({ ...backup, userPatch: [false] }), ''),
    /invalid PatchName/,
  )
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
    const encode = (memories: PatchImage[]) =>
      JSON.stringify({ format: 'muramasa-katana-mkii-memories', version: 1, memories })
    assert.deepEqual(decodeMemoryBackup(encode(original)), original)
    assert.throws(() => decodeMemoryBackup(encode(original.slice(1))), /all eight/)
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))
    const images = original.map((image, index) => renamePatchImage(image, `Backup tone ${index + 1}`))
    const backup = { patches: images.map((image, index) => ({ slot: slots[index], image })) }
    const names = await device.channelNames()
    await assert.rejects(
      device.restoreAmpBackup(backup, [...names.slice(0, 8), 'Stale'], () => {}),
      /since confirmation/,
    )
    assert.ok(!amp.sent.some((message) => message[7] === 0x12 && message[8] === 0x10))

    progress.length = 0
    await assert.rejects(
      device.restoreAmpBackup(backup, names, (slot) => {
        progress.push(slot)
        if (slot === 2) amp.holdWrites = true
      }),
      /Restore stopped at Bank A · CH 3. 2 earlier slots were verified/,
    )
    assert.deepEqual(progress, [1, 2])
    const written = amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x10)
    assert.deepEqual(
      written.map((message) => message[9]),
      [1, 2, 3],
    )

    amp.holdWrites = false
    progress.length = 0
    await device.restoreAmpBackup(backup, await device.channelNames(), (slot) => progress.push(slot))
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
    system['SysEq(1)']![13] = 21
    system.LineoutCustom![0] = 1
    system.System![0x2c] = 45
    system.System![6] = 1
    system.Midi![0] = 4
    system.Midi![28] = 61
    assert.ok(system.GafcSetting)
    system.GafcSetting[4] = 8
    const backup = decodeAmpBackup(encodeAmpBackup(patches, system))
    assert.equal(backup.settings?.globalEq?.[0x3d], -1.5)
    assert.equal(backup.settings?.midi?.[0], 4)
    const progress: Array<string | number> = []
    await device.restoreAmpBackup(
      backup,
      await device.channelNames(),
      (slot) => progress.push(slot),
      (section) => progress.push(section),
    )
    assert.deepEqual(progress, [
      0,
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
      'globalEq',
      'lineOut',
      'powerAmpIn',
      'usbAudio',
      'midi',
      'gafc',
    ])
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
    await assert.rejects(
      device.restoreAmpBackup(
        {
          patches: [{ slot: 2, image: patch }],
          settings: { powerAmpIn: { 1: 101 } },
        },
        names,
        () => {},
      ),
      /Unsupported hpf frequency/,
    )
    assert.equal(patchImageName(await device.capturePatch(2)), 'Stored patch 2')

    const progress: Array<string | number> = []
    await assert.rejects(
      device.restoreAmpBackup(
        {
          patches: [{ slot: 2, image: patch }],
          settings: { globalEq: { 0x3d: -2 }, usbAudio: { 6: 1 }, midi: { 0: 5 } },
        },
        names,
        (slot) => progress.push(slot),
        (section) => {
          progress.push(section)
          amp.holdWrites = true
        },
      ),
      /Restore stopped at USB Audio. Verified memory slots: 1. Verified settings sections: 1./,
    )
    assert.deepEqual(progress, [2, 'globalEq'])
    assert.equal(systemMemory[0x3d], 20)
    assert.equal(systemMemory[6], 0)
    assert.equal((await device.settings()).midi[0], 0)
  } finally {
    device.close()
  }
})

test('a backup with an unsupported setting still opens and lists what it skips', async () => {
  mockAmp()
  const device = await KatanaSession.connect(() => {})
  try {
    const { patches, system, model } = await device.captureAmpBackup(() => {})
    system.Midi![1] = 0
    const backup = decodeAmpBackup(encodeAmpBackup(patches, system, model))
    assert.equal(backup.patches.length, 9)
    assert.deepEqual(backup.skipped, ['MIDI: Booster CC'])
    assert.equal(backup.settings?.midi?.[1], undefined)
    assert.equal(backup.settings?.midi?.[2], 16)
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
    device: 'KATANA MkII',
    formatRev: '0002',
    system: { 'System%System': legacySystem, 'System%Info': ['00', '01'] },
    userPatch: [null, { 'UserPatch%PatchName': name }],
  }
  const backup = decodeAmpBackup(JSON.stringify(old))
  assert.deepEqual(
    backup.patches.map(({ slot }) => slot),
    [1],
  )
  assert.equal(backup.settings?.globalEq?.[0x31], 1)
  assert.equal(backup.settings?.globalEq?.[0x3d], -2)
  assert.ok(!backup.settings?.midi)
  assert.throws(
    () =>
      decodeAmpBackup(
        JSON.stringify({
          ...old,
          userPatch: [...Array(9).fill(null), old.userPatch[1]],
        }),
      ),
    /unknown MkII amp slot/,
  )
  assert.throws(
    () =>
      decodeAmpBackup(
        JSON.stringify({
          ...old,
          system: { 'System%LineoutCustom': ['ZZ'] },
        }),
      ),
    /invalid LineoutCustom settings/,
  )
})
