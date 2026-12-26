import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { katanaBackupModel } from '../src/lib/katana-model.ts'
import { visibleSystemFields } from '../src/lib/system-settings.ts'

test('Effect output shows its gain on MkII and Mk1 only', () => {
  const readouts = (name: string) =>
    visibleSystemFields('usbAudio', katanaBackupModel(name)!, () => 0).flatMap(({ label, readout }) =>
      readout ? [[label, ...[0, 50, 100, 150, 200].map(readout)]] : [],
    )
  const effectOutput = [['Effect output', 'Silent', 'Gain −6.0 dB', 'Gain 0.0 dB', 'Gain +3.5 dB', 'Gain +6.0 dB']]
  assert.deepEqual(readouts('KATANA-100 Mk II'), effectOutput)
  assert.deepEqual(readouts('KATANA-100 Mk1'), effectOutput)
  assert.deepEqual(readouts('KATANA-100 GEN 3'), [])
})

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
