import assert from 'node:assert/strict'
import { test } from 'bun:test'
import type { Snapshot } from '../src/lib/katana.ts'
import { katanaModel } from '../src/lib/katana-model.ts'
import { liveBlocks, regions } from '../src/lib/mkii.ts'
import type { Patch } from '../src/lib/mkii.ts'
import { gen3AmpOffsets } from '../src/lib/gen3.ts'
import { planPatchRefresh } from '../src/lib/patch-sync.ts'

const katana100 = katanaModel(0x06)!
const katana50 = katanaModel(0x05)!
const gen3 = katanaModel(0x06, 'gen3')!

function snapshot(): Snapshot {
  const patch = Object.fromEntries(liveBlocks.map((block) => [block, new Uint8Array(regions[block].length)])) as Patch
  patch.amp[0] = 8
  const nameBytes = Uint8Array.from('Clean'.padEnd(16), (letter) => letter.charCodeAt(0))
  return { slot: 1, channel: 'Bank A · CH 1', name: 'Clean', nameBytes, patch }
}

const plan = (bytes: [number, number][], channels: number[] = [], model = katana100) =>
  planPatchRefresh(snapshot(), model, new Set(channels), new Map(bytes))

test('a channel report for another slot rereads the whole patch', () => {
  assert.equal(plan([], [2]), 'snapshot')
  assert.deepEqual(plan([], [1]), [])
})

test('a changed patch name rereads the whole patch', () => {
  assert.equal(plan([[0, 'D'.charCodeAt(0)]]), 'snapshot')
  assert.deepEqual(plan([[0, 'C'.charCodeAt(0)]]), [])
})

test('a changed control rereads only its block', () => {
  assert.deepEqual(plan([[regions.amp.base + 1, 60]]), ['amp'])
  assert.deepEqual(plan([[regions.amp.base + 1, 0]]), [])
  assert.deepEqual(
    plan([
      [regions.amp.base + 1, 60],
      [regions.boost.base + 2, 30],
    ]),
    ['amp', 'boost'],
  )
})

test('a changed amp or effect type rereads the whole patch', () => {
  assert.equal(plan([[regions.amp.base, 11]]), 'snapshot')
  assert.equal(plan([[regions.delay1.base + 1, 7]]), 'snapshot')
})

test('controls the model lacks are ignored', () => {
  assert.deepEqual(plan([[regions.loop.base + 2, 40]], [], katana50), [])
  assert.deepEqual(plan([[regions.loop.base + 2, 40]]), ['loop'])
})

test('Gen 3 amp-only controls refresh the amp block', () => {
  const ampBase = regions.amp.base
  assert.deepEqual(plan([[ampBase + gen3AmpOffsets.resonance, 40]], [], gen3), ['amp'])
  assert.deepEqual(plan([[ampBase + gen3AmpOffsets.powerAmpVariation, 1]], [], gen3), ['amp'])
})
