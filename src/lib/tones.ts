import { MAX_DELAY, MIN_DELAY } from './tempo.ts'

export const blockIds = ['boost', 'amp', 'mod', 'fx', 'delay1', 'delay2', 'reverb'] as const
export type BlockId = (typeof blockIds)[number]
export type DelayId = 'delay1' | 'delay2'

interface Control {
  key: string
  label: string
  min: number
  max: number
  unit?: string
}

function level(key: string, label: string): Control {
  return { key, label, min: 0, max: 100 }
}

export const delayTime: Control = {
  key: 'time', label: 'Delay time', min: MIN_DELAY, max: MAX_DELAY, unit: 'ms',
}

export const blocks: Record<BlockId, { label: string; symbol: string; types: string[]; controls: Control[] }> = {
  boost: {
    label: 'Booster', symbol: '↗', types: ['Overdrive', 'Clean Boost', 'Distortion', 'Fuzz'],
    controls: [level('drive', 'Drive'), level('tone', 'Tone'), level('level', 'Effect level')],
  },
  amp: {
    label: 'Amplifier', symbol: '▤', types: ['Acoustic', 'Clean', 'Crunch', 'Lead', 'Brown'],
    controls: [
      { key: 'gain', label: 'Gain', min: 0, max: 120 }, level('volume', 'Volume'), level('bass', 'Bass'),
      level('middle', 'Middle'), level('treble', 'Treble'), level('presence', 'Presence'),
    ],
  },
  mod: {
    label: 'Modulation', symbol: '∿', types: ['Chorus', 'Phaser', 'Flanger', 'Tremolo'],
    controls: [level('rate', 'Rate'), level('depth', 'Depth'), level('level', 'Effect level')],
  },
  fx: {
    label: 'FX', symbol: '✳', types: ['Compressor', 'Limiter'],
    controls: [level('sustain', 'Sustain'), level('attack', 'Attack'), level('level', 'Effect level')],
  },
  delay1: {
    label: 'Delay 1', symbol: '≋', types: ['Digital', 'Analog', 'Tape Echo'],
    controls: [delayTime, level('feedback', 'Feedback'), level('level', 'Effect level')],
  },
  delay2: {
    label: 'Delay 2', symbol: '≋', types: ['Digital', 'Analog', 'Tape Echo'],
    controls: [delayTime, level('feedback', 'Feedback'), level('level', 'Effect level')],
  },
  reverb: {
    label: 'Reverb', symbol: '⌁', types: ['Plate', 'Room', 'Hall', 'Spring'],
    controls: [level('level', 'Effect level')],
  },
}

export interface BlockSettings {
  type: string
  enabled: boolean
  values: Record<string, number>
}

export interface Tone {
  id: string
  name: string
  chainPattern?: number
  noise?: { enabled: boolean; threshold: number; release: number }
  blocks: Record<BlockId, BlockSettings>
}

const defaultBlocks: Tone['blocks'] = {
  boost: { type: 'Overdrive', enabled: false, values: { drive: 30, tone: 50, level: 50 } },
  amp: { type: 'Clean', enabled: true, values: { gain: 38, volume: 64, bass: 56, middle: 48, treble: 62, presence: 42 } },
  mod: { type: 'Chorus', enabled: false, values: { rate: 30, depth: 55, level: 50 } },
  fx: { type: 'Compressor', enabled: false, values: { sustain: 45, attack: 50, level: 50 } },
  delay1: { type: 'Digital', enabled: true, values: { time: 480, feedback: 32, level: 28 } },
  delay2: { type: 'Digital', enabled: false, values: { time: 360, feedback: 24, level: 20 } },
  reverb: { type: 'Plate', enabled: true, values: { level: 28 } },
}

export const factoryTones: Tone[] = [
  { id: 'clean', name: 'Glass & Air', blocks: defaultBlocks },
  {
    id: 'crunch', name: 'Copper Drive',
    blocks: {
      ...defaultBlocks,
      amp: { ...defaultBlocks.amp, type: 'Crunch', values: { ...defaultBlocks.amp.values, gain: 60, middle: 63 } },
      boost: { ...defaultBlocks.boost, enabled: true },
      delay1: { ...defaultBlocks.delay1, enabled: false },
      reverb: { type: 'Room', enabled: true, values: { level: 16 } },
    },
  },
  {
    id: 'lead', name: 'After Hours',
    blocks: {
      ...defaultBlocks,
      amp: { ...defaultBlocks.amp, type: 'Lead', values: { ...defaultBlocks.amp.values, gain: 72, treble: 48 } },
      delay1: { ...defaultBlocks.delay1, type: 'Tape Echo' },
      reverb: { type: 'Hall', enabled: true, values: { level: 32 } },
    },
  },
  {
    id: 'ambient', name: 'Slow Motion',
    blocks: {
      ...defaultBlocks,
      mod: { ...defaultBlocks.mod, enabled: true },
      delay2: { ...defaultBlocks.delay2, enabled: true },
      reverb: { type: 'Hall', enabled: true, values: { level: 60 } },
    },
  },
]

export const defaultNoise = { enabled: false, threshold: 5, release: 50 }

// Keep the original storage key so existing presets survive the rename.
const libraryKey = 'tone-relay.library.v1'

function isTone(value: unknown): value is Tone {
  if (!value || typeof value !== 'object') return false
  const tone = value as Tone
  const controlValue = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100
  return typeof tone.id === 'string' && typeof tone.name === 'string'
    && (tone.chainPattern === undefined || (Number.isInteger(tone.chainPattern) && tone.chainPattern >= 0 && tone.chainPattern <= 6))
    && (tone.noise === undefined || (tone.noise && typeof tone.noise.enabled === 'boolean'
      && controlValue(tone.noise.threshold) && controlValue(tone.noise.release)))
    && blockIds.every((id) => {
      const block = tone.blocks?.[id]
      return block && typeof block.enabled === 'boolean' && blocks[id].types.includes(block.type)
        && blocks[id].controls.every(({ key, min, max }) => {
          const setting = block.values?.[key]
          return Number.isInteger(setting) && setting >= min && setting <= max
        })
    })
}

export function loadLibrary(): Tone[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(libraryKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter(isTone) : []
  } catch {
    return []
  }
}

export function saveLibrary(tones: Tone[]) {
  localStorage.setItem(libraryKey, JSON.stringify(tones))
}
