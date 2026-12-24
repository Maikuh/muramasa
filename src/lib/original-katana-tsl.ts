import {
  mkiiDefaultBytes,
  originalAmpFields,
  originalAssignmentFields,
  originalDelayFields,
  originalEffectFields,
  secondEffectUnmappedOffsets,
  originalRangeFields,
  originalRoutingFields,
  originalUtilityFields,
} from './original-katana-layout.ts'
import { asciiPatchName, patchImageLayout } from './patch-image.ts'
import type { PatchImage, PatchRegion } from './patch-image.ts'
import { mkiiFileDevice, mkiiLiveSetRevision } from './mkii-files.ts'
import { isDataByte } from './sysex.ts'
import { hexByte } from './text.ts'

interface OriginalPatch {
  name?: unknown
  note?: unknown
  logPatchName?: unknown
  params?: unknown
}

const chainPatterns = [0, 1, 3]
const nameFields = Array.from({ length: 16 }, (_, index) => `patch_name${index + 1}`)
const secondaryEffectFields = originalEffectFields.map((field, offset) =>
  secondEffectUnmappedOffsets.includes(offset) ? '-' : field,
)
const assignmentGroups = [
  ['ExpPedalAsgn', 'ExpPedalAsgnMinMax', 'exp_pedal_assign_'],
  ['GafcExp1Asgn', 'GafcExp1AsgnMinMax', 'gafc_exp1_assign_'],
  ['GafcExp2Asgn', 'GafcExp2AsgnMinMax', 'gafc_exp2_assign_'],
] as const

function copyWahToPedalFx(image: PatchImage) {
  const routing = image.Patch_2
  const pedal = image.Patch_1
  const copied = new Set<number>()
  let enabled = false
  for (const [group, effects, color] of [
    ['Fx(1)', 7, routing[26]],
    ['Fx(2)', 10, routing[27]],
  ] as const) {
    for (const index of [color, ...[0, 1, 2].filter((index) => index !== color)]) {
      if (index > 2) continue
      const model = routing[effects + index]
      if ((model !== 2 && model !== 37) || copied.has(model)) continue
      copied.add(model)
      const fx = image[group]
      const [start, length, destination] = model === 2 ? [16, 6, 18] : [204, 5, 28]
      pedal.splice(destination, length, ...fx.slice(start, start + length))
      if (index !== color || enabled) continue
      enabled = true
      fx[0] = 0
      pedal[16] = 1
      pedal[17] = model === 2 ? 0 : 2
      routing[3] = Number(routing[0] === 0 || (routing[0] === 1 && group === 'Fx(2)'))
    }
  }
}

function convertOriginalPatch(patch: OriginalPatch, index: number) {
  const { params } = patch
  if (params !== undefined && (!params || typeof params !== 'object' || Array.isArray(params))) {
    throw new Error(`Original Katana patch ${index + 1} contains invalid parameters.`)
  }
  const fields = (params ?? {}) as Record<string, unknown>
  const image = Object.fromEntries(patchImageLayout.map(({ key }) => [key, mkiiDefaultBytes(key)])) as PatchImage

  function transfer(block: PatchRegion, names: string[], prefix = '') {
    names.forEach((name, offset) => {
      const key = prefix + name
      if (name === '-' || !Object.hasOwn(fields, key)) return
      const value = fields[key]
      const raw =
        typeof value === 'number'
          ? value
          : typeof value === 'string' && /^\d+$/.test(value.trim())
            ? Number(value)
            : NaN
      const byte = key === 'chain_ptn' ? chainPatterns[raw] : raw
      if (!isDataByte(byte)) {
        throw new Error(`Original Katana patch ${index + 1} has an invalid ${key} value.`)
      }
      image[block][offset] = byte
    })
  }

  if (typeof patch.name === 'string' && !nameFields.some((field) => Object.hasOwn(fields, field))) {
    const name = asciiPatchName(patch.name, '?').padEnd(16)
    image.PatchName = Array.from(name, (character) => character.charCodeAt(0))
  }
  transfer('PatchName', nameFields)
  transfer('Patch_0', originalAmpFields)
  transfer('Fx(1)', originalEffectFields, 'fx1_')
  transfer('Fx(2)', secondaryEffectFields, 'fx2_')
  transfer('Delay(1)', originalDelayFields, 'delay_')
  transfer('Delay(2)', originalDelayFields, 'delay2_')
  transfer('Patch_1', originalUtilityFields)
  transfer('Patch_2', originalRoutingFields)
  transfer('KnobAsgn', originalAssignmentFields, 'knob_assign_')
  for (const [assignment, range, prefix] of assignmentGroups) {
    transfer(assignment, originalAssignmentFields, prefix)
    transfer(range, originalRangeFields, prefix)
  }
  copyWahToPedalFx(image)

  const memo = {
    memo: '',
    isToneCentralPatch: false,
    ...(typeof patch.note === 'string' && patch.note ? { note: patch.note } : {}),
    ...(typeof patch.logPatchName === 'string' && patch.logPatchName ? { logPatchName: patch.logPatchName } : {}),
  }
  const paramSet = Object.fromEntries(patchImageLayout.map(({ key }) => [`UserPatch%${key}`, image[key].map(hexByte)]))
  return { memo, paramSet }
}

export function convertOriginalTsl(source: Record<string, unknown>) {
  const { liveSetData, patchList } = source
  if (source.version !== '1.0.0' || !Array.isArray(patchList) || !patchList.length) {
    throw new Error('Choose an original Katana Live Set in Tone Studio format 1.0.0.')
  }
  const name = liveSetData && typeof liveSetData === 'object' && 'name' in liveSetData ? liveSetData.name : undefined
  const patches = patchList.map((patch, index) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error(`Original Katana patch ${index + 1} is invalid.`)
    }
    return convertOriginalPatch(patch, index)
  })
  return { name, device: mkiiFileDevice, formatRev: mkiiLiveSetRevision, data: [patches] }
}
