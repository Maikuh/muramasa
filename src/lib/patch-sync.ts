import type { Snapshot } from './katana.ts'
import type { KatanaModel } from './katana-model.ts'
import { controlNeedsFullPatch, liveBlocks, modelParameters, regions } from './mkii.ts'
import type { LiveBlock } from './mkii.ts'
import { decodePatchName } from './patch-image.ts'

export function planPatchRefresh(
  snapshot: Snapshot,
  model: KatanaModel,
  channels: ReadonlySet<number>,
  bytes: ReadonlyMap<number, number>,
): 'snapshot' | LiveBlock[] {
  // A matching channel report confirms the slot. Patch bytes determine what changed within it.
  for (const slot of channels) {
    if (slot !== snapshot.slot) return 'snapshot'
  }
  if (!bytes.size) return []

  const nameBytes = snapshot.nameBytes.map((value, offset) => bytes.get(offset) ?? value)
  if ((decodePatchName(nameBytes) || snapshot.channel) !== snapshot.name) return 'snapshot'

  const blocks: LiveBlock[] = []
  for (const block of liveBlocks) {
    const current = snapshot.patch[block]
    const base = regions[block].base
    // Model fields include controls only some families have, such as Gen 3 amp resonance.
    for (const field of modelParameters(model, block, current)) {
      let changed = false
      for (let offset = field.offset; offset < field.offset + (field.width ?? 1); offset++) {
        const reported = bytes.get(base + offset)
        if (reported !== undefined && reported !== current[offset]) {
          changed = true
          break
        }
      }
      if (!changed) continue
      if (controlNeedsFullPatch(block, field.offset)) return 'snapshot'
      if (!blocks.includes(block)) blocks.push(block)
    }
  }
  return blocks
}
