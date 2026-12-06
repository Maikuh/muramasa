const blockIds = ['boost', 'amp', 'mod', 'fx', 'delay1', 'delay2', 'reverb'] as const
export type BlockId = (typeof blockIds)[number]
export type DelayId = 'delay1' | 'delay2'

export const blocks: Record<BlockId, { label: string; symbol: string }> = {
  boost: { label: 'Booster', symbol: '↗' },
  amp: { label: 'Amplifier', symbol: '▤' },
  mod: { label: 'Modulation', symbol: '∿' },
  fx: { label: 'FX', symbol: '✳' },
  delay1: { label: 'Delay 1', symbol: '≋' },
  delay2: { label: 'Delay 2', symbol: '≋' },
  reverb: { label: 'Reverb', symbol: '⌁' },
}
