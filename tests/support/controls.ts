import type { KatanaSession, Snapshot } from '../../src/lib/katana.ts'
import { modelParameters } from '../../src/lib/mkii.ts'
import type { LiveBlock } from '../../src/lib/mkii.ts'

/** Applies controls one at a time, as the editor does, in the block's field order. */
export async function applyControls(
  session: KatanaSession,
  block: LiveBlock,
  draft: Record<number, number>,
  snapshot: Snapshot,
) {
  const order = modelParameters(session.model, block, snapshot.patch[block]).map(({ offset }) => offset)
  const offsets = Object.keys(draft).map(Number)
  offsets.sort((first, second) => order.indexOf(first) - order.indexOf(second))
  let current = snapshot
  for (const offset of offsets) current = await session.applyControl(block, offset, draft[offset], current)
  return current
}
