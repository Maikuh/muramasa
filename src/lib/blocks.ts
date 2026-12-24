import type { ChainNode } from './mkii.ts'

const blockIds = ['boost', 'amp', 'mod', 'fx', 'delay1', 'delay2', 'reverb'] as const
export type BlockId = (typeof blockIds)[number]
export type DelayId = 'delay1' | 'delay2'

export const chainNodes: Record<ChainNode, { label: string; short: string; symbol: string }> = {
  boost: { label: 'Booster', short: 'Booster', symbol: '↗' },
  amp: { label: 'Amplifier', short: 'Amp', symbol: '▤' },
  mod: { label: 'Modulation', short: 'Mod', symbol: '∿' },
  fx: { label: 'FX', short: 'FX', symbol: '✳' },
  delay1: { label: 'Delay 1', short: 'Delay 1', symbol: '≋' },
  delay2: { label: 'Delay 2', short: 'Delay 2', symbol: '≋' },
  reverb: { label: 'Reverb', short: 'Reverb', symbol: '⌁' },
  ns: { label: 'Noise suppressor', short: 'NS', symbol: '⊣' },
  eq: { label: 'EQ 1', short: 'EQ 1', symbol: '≡' },
  eq2: { label: 'EQ 2', short: 'EQ 2', symbol: '≡' },
  pedal: { label: 'Pedal FX', short: 'Pedal FX', symbol: '∠' },
  loop: { label: 'Effects loop', short: 'Loop', symbol: '↻' },
}
