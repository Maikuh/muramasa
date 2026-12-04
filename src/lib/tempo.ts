export interface TempoSettings {
  bpm: number | undefined
  divisions: { delay1: number; delay2: number }
}

export const MIN_BPM = 30
export const MAX_BPM = 300
export const MIN_DELAY = 1
export const MAX_DELAY = 2000

export const divisions = [
  { label: 'Half note', multiplier: 2 },
  { label: 'Quarter note', multiplier: 1 },
  { label: 'Dotted eighth', multiplier: 0.75 },
  { label: 'Eighth note', multiplier: 0.5 },
  { label: 'Eighth-note triplet', multiplier: 1 / 3 },
  { label: 'Sixteenth note', multiplier: 0.25 },
]

export function delayFor(bpm: number, multiplier: number) {
  return Math.round(60_000 * multiplier / bpm)
}

export function tapTempo(intervals: number[]) {
  const valid = intervals.slice(-4).filter(
    (interval) => interval >= 60_000 / MAX_BPM && interval <= 60_000 / MIN_BPM,
  )
  if (!valid.length) return undefined
  return Math.round(60_000 * valid.length / valid.reduce((total, interval) => total + interval, 0))
}
