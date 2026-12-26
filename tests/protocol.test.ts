import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { delay1, delay1Write, delay2, delay2Write } from './support/packets.ts'
import { gen3ModelId, katanaIdentity, pack7, parseData, requestData, setData } from '../src/lib/sysex.ts'
import { katanaModel } from '../src/lib/katana-model.ts'
import { delayFor, tapTempo } from '../src/lib/tempo.ts'
import { algorithmParameters, effectColorLayout } from '../src/lib/mkii.ts'
import { canMoveChainBlock, moveChainBlock, signalChain } from '../src/lib/signal-chain.ts'
import { readToneStudioBackup } from '../src/lib/tsl.ts'
import { unsupportedPatchValues } from '../src/lib/patch-check.ts'
import { mkiiDefaultBytes } from '../src/lib/original-katana-layout.ts'
import { patchImageLayout } from '../src/lib/patch-image.ts'
import type { PatchImage } from '../src/lib/patch-image.ts'

test('Roland frames match workspace bench packets and reject malformed data', () => {
  assert.deepEqual(setData(0, delay1, pack7(500, 2)), delay1Write)
  assert.deepEqual(setData(0, delay2, pack7(375, 2)), delay2Write)
  assert.deepEqual(
    requestData(0, delay1, 2),
    [0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x11, 0x60, 0, 5, 2, 0, 0, 0, 2, 0x17, 0xf7],
  )
  assert.deepEqual(parseData(Uint8Array.from(delay2Write), 0, delay2, 2), Uint8Array.of(2, 0x77))
  assert.equal(parseData(Uint8Array.from(delay2Write), 1, delay2, 2), undefined)
  assert.equal(parseData(Uint8Array.from(delay2Write), 0, delay1, 2), undefined)
  assert.equal(parseData(Uint8Array.from(delay2Write.slice(0, -1)), 0, delay2, 2), undefined)
  const corrupt = Uint8Array.from(delay2Write)
  corrupt[12]++
  assert.equal(parseData(corrupt, 0, delay2, 2), undefined)
})

test('Gen 3 frames use its three-byte model ID', () => {
  // Gen 3 Tone Studio writes PATCH SELECT as 00 nn after F0 41 10 01 05 07 12.
  const select = setData(0x10, [0x7f, 0, 1, 0], [0, 5], gen3ModelId)
  assert.deepEqual(select, [0xf0, 0x41, 0x10, 1, 5, 7, 0x12, 0x7f, 0, 1, 0, 0, 5, 0x7b, 0xf7])
  assert.deepEqual(parseData(Uint8Array.from(select), 0x10, [0x7f, 0, 1, 0], 2, gen3ModelId), Uint8Array.of(0, 5))
  assert.equal(parseData(Uint8Array.from(select), 0x10, [0x7f, 0, 1, 0], 2), undefined)
})

test('identity replies name the family and model', () => {
  const reply = (family: [number, number], code: number) =>
    Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...family, 0, 0, code, 0, 0, 0, 0xf7])
  const mk1 = katanaIdentity(reply([0x33, 3], 0))!
  assert.deepEqual(mk1, { device: 0x10, family: 'boss', modelCode: 0 })
  assert.equal(katanaModel(mk1.modelCode, mk1.family)?.name, 'Katana-50')
  assert.equal(katanaModel(6, 'boss')?.name, 'Katana-100 MkII')
  // Gen 3 Tone Studio expects F0 7E 10 06 02 41 07 05.
  const gen3 = katanaIdentity(reply([0x07, 5], 5))!
  assert.deepEqual(gen3, { device: 0x10, family: 'gen3', modelCode: 5 })
  assert.equal(katanaModel(gen3.modelCode, gen3.family)?.name, 'Katana-50 Gen 3')
  assert.equal(katanaModel(6, 'gen3')?.name, 'Katana-100 Gen 3')
  assert.equal(katanaIdentity(reply([0x07, 3], 6)), undefined)
  assert.equal(katanaIdentity(reply([0x33, 5], 6)), undefined)
  assert.equal(katanaIdentity(reply([0x12, 3], 6)), undefined)
})

test('tempo derives both delays and rejects out-of-range taps', () => {
  assert.equal(delayFor(120, 1), 500)
  assert.equal(delayFor(120, 0.75), 375)
  assert.equal(delayFor(30, 2), 4000)
  assert.equal(tapTempo([490, 500, 510, 85]), 120)
  assert.equal(tapTempo([65, 8000]), undefined)
})

test('all Mod and FX models have unique, bounded parameter maps', () => {
  for (const block of ['mod', 'fx'] as const) {
    for (const model of effectColorLayout[block].models) {
      const fields = algorithmParameters(block, Uint8Array.from([1, model.value]))
      assert.ok(fields.length > 0, model.label)
      const addresses = fields.flatMap(({ offset, width = 1 }) => (width === 2 ? [offset, offset + 1] : [offset]))
      assert.equal(addresses.length, new Set(addresses).size, model.label)
    }
  }
})

test('only firmware-supported arrangements result from drag reordering', () => {
  assert.equal(moveChainBlock([0, 0, 0, 0], 'mod', 'amp'), 1)
  assert.equal(moveChainBlock([0, 0, 0, 0], 'amp', 'fx'), 2)
  assert.equal(moveChainBlock([0, 0, 0, 0], 'boost', 'delay1'), undefined)
  assert.equal(moveChainBlock([0, 0, 0, 0], 'delay2', 'amp'), undefined)
  assert.deepEqual(signalChain([127, 0, 0, 0]), [])
  const routing = [0, 0, 0, 0]
  assert.deepEqual(
    signalChain(routing).filter((node) => canMoveChainBlock(routing, node)),
    ['amp', 'mod'],
  )
  assert.equal(canMoveChainBlock([127, 0, 0, 0], 'amp'), false)
})

test('flags out-of-range patch values and incomplete current backups', () => {
  const image = Object.fromEntries(patchImageLayout.map(({ key }) => [key, mkiiDefaultBytes(key)])) as PatchImage
  assert.deepEqual(unsupportedPatchValues(image), [])
  image.Patch_0 = image.Patch_0.slice()
  image.Patch_0[0x22 - 16] = 121
  assert.deepEqual(unsupportedPatchValues(image), ['Amp gain'])

  const dc30 = { ...image, Patch_0: mkiiDefaultBytes('Patch_0'), 'Fx(1)': mkiiDefaultBytes('Fx(1)') }
  dc30['Fx(1)'][1] = 38
  assert.deepEqual(unsupportedPatchValues(dc30), [], 'Effect details should be read from the patch')
  dc30['Fx(1)'][218 - 7] = 101
  assert.deepEqual(unsupportedPatchValues(dc30), ['Mod chorus intensity'])

  const paramSet = Object.fromEntries(
    patchImageLayout.map(({ key }) => [`UserPatch%${key}`, mkiiDefaultBytes(key).map((byte) => byte.toString(16))]),
  )
  delete paramSet['UserPatch%KnobAsgn']
  const backup = (formatRev: string) =>
    JSON.stringify({ device: 'KATANA MkII', formatRev, system: {}, userPatch: [paramSet] })
  assert.deepEqual(readToneStudioBackup(backup('0003')).patches[0].filled, ['KnobAsgn'])
  assert.deepEqual(readToneStudioBackup(backup('0002')).patches[0].filled, [])
})
