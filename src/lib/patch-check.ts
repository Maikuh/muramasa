import type { KatanaModel } from './katana-model.ts'
import { liveBlocks, modelParameters, parameters, regions } from './mkii.ts'
import { parameterValue } from './parameter-codec.ts'
import type { LiveBlock } from './mkii.ts'
import { gafcPatchLayout, patchImageLayout, soloDelayLayout } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'

const blockTitles: Record<LiveBlock, string> = {
  boost: 'Booster',
  amp: 'Amp',
  mod: 'Mod',
  fx: 'FX',
  delay1: 'Delay 1',
  delay2: 'Delay 2',
  reverb: 'Reverb',
  ns: 'Noise suppressor',
  eq: 'EQ 1',
  eq2: 'EQ 2',
  pedal: 'Pedal FX',
  loop: 'Effects loop',
  routing: 'Routing',
  colors: 'Effect colors',
  cabinet: 'Cabinet',
  solo: 'Amp Solo',
  soloDelay: 'Solo Delay',
  assignments: 'Assignments',
}
const patchLength = 2048

// Lists controls whose stored value is outside the target amp's range, or the MkII range without a target.
export function unsupportedPatchValues(image: PatchImage, model?: KatanaModel) {
  const bytes = new Uint8Array(patchLength)
  const known = new Uint8Array(patchLength)
  for (const { key, base } of [...patchImageLayout, ...gafcPatchLayout, soloDelayLayout]) {
    const data = image[key]
    if (!data) continue
    bytes.set(data, base)
    known.fill(1, base, base + data.length)
  }
  const problems = new Set<string>()
  for (const block of liveBlocks) {
    const { base } = regions[block]
    // Effect details sit past the region's own length.
    const blockBytes = bytes.subarray(base)
    for (const field of model ? modelParameters(model, block, blockBytes) : parameters(block, blockBytes)) {
      const start = base + field.offset
      if (!known.subarray(start, start + (field.width ?? 1)).every(Boolean)) continue
      const value = parameterValue(blockBytes, field)
      if (
        value < field.min ||
        value > field.max ||
        (field.options && !field.options.some((option) => option.value === value))
      ) {
        problems.add(`${blockTitles[block]} ${field.label.toLowerCase()}`)
      }
    }
  }
  return [...problems]
}
