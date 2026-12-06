import type { ChainNode } from './mkii.ts'
import type { BlockId } from './blocks.ts'

const patterns: BlockId[][] = [
  ['boost', 'amp', 'mod', 'fx', 'delay1'],
  ['boost', 'mod', 'amp', 'fx', 'delay1'],
  ['boost', 'mod', 'fx', 'amp', 'delay1'],
  ['boost', 'mod', 'fx', 'delay1', 'amp'],
  ['mod', 'boost', 'amp', 'fx', 'delay1'],
  ['mod', 'boost', 'fx', 'amp', 'delay1'],
  ['mod', 'boost', 'fx', 'delay1', 'amp'],
]

export function signalChain(routing: ArrayLike<number>, eq2Position?: number): ChainNode[] {
  const pattern = patterns[routing[0]]
  if (!pattern) return []
  const nodes: ChainNode[] = ['ns']
  if (routing[3] === 0) nodes.push('pedal')
  for (const node of pattern) {
    if (node !== 'amp') {
      nodes.push(node)
      continue
    }
    if (routing[2] === 0) nodes.push('eq')
    if (eq2Position === 0) nodes.push('eq2')
    nodes.push('amp')
    if (routing[2] === 1) nodes.push('eq')
    if (eq2Position === 1) nodes.push('eq2')
    if (routing[3] === 1) nodes.push('pedal')
    if (routing[1] === 0) nodes.push('loop')
  }
  nodes.push('delay2', 'reverb')
  if (routing[1] === 1) nodes.push('loop')
  return nodes
}

export function moveChainBlock(routing: ArrayLike<number>, from: ChainNode, to: ChainNode) {
  const current = patterns[routing[0]]
  if (!current || from === to) return undefined
  const source = current.findIndex((id) => id === from)
  const destination = current.findIndex((id) => id === to)
  if (source < 0 || destination < 0) return undefined
  const requested = current.filter((id) => id !== from)
  requested.splice(destination, 0, current[source])
  const pattern = patterns.findIndex((order) => order.every((id, index) => requested[index] === id))
  return pattern < 0 ? undefined : pattern
}

export function canMoveChainBlock(routing: ArrayLike<number>, node: ChainNode): node is BlockId {
  const pattern = patterns[routing[0]]
  return !!pattern && pattern.some((target) => moveChainBlock(routing, node, target) !== undefined)
}
