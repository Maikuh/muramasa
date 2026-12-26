import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { katanaBackupModel } from '../src/lib/katana-model.ts'
import { visibleSystemFields } from '../src/lib/system-settings.ts'

for (const [name, primary, secondary] of [
  ['KATANA-100 Mk1', [2, 3, 6], [1, 7]],
  ['KATANA-100 Mk II', [2, 3, 6], [1, 7]],
  ['KATANA-100 GEN 3', [1, 2, 3], [0, 4]],
] as const)
  test(`${name} lists its USB controls by stream`, () => {
    const fields = visibleSystemFields('usbAudio', katanaBackupModel(name)!, () => 0)
    assert.deepEqual(
      fields.map(({ group, label, offset }) => [group, label, offset]),
      [
        ['Primary stream (processed sound)', 'Effect output', primary[0]],
        ['Primary stream (processed sound)', 'Mix level', primary[1]],
        ['Primary stream (processed sound)', 'USB loopback', primary[2]],
        ['Secondary stream (dry guitar)', 'To effects', secondary[0]],
        ['Secondary stream (dry guitar)', 'Dry output', secondary[1]],
      ],
    )
  })
