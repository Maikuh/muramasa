export interface Option {
  value: number
  label: string
  group?: string
}

export interface Parameter {
  label: string
  offset: number
  min: number
  max: number
  width?: number
  bias?: number
  step?: number
  unit?: string
  hint?: string
  readout?: (value: number) => string
  group?: string
  options?: Option[]
}

export interface Region {
  base: number
  length: number
  fields: Parameter[]
  spans?: ReadonlyArray<readonly [offset: number, length: number]>
}

export const dial = (label: string, offset: number, max = 100): Parameter => ({ label, offset, min: 0, max })
export const menu = (label: string, offset: number, options: Option[]): Parameter => ({
  label,
  offset,
  min: 0,
  max: Math.max(...options.map(({ value }) => value)),
  options,
})
export const options = (labels: string[]): Option[] =>
  labels.flatMap((label, value) => (label ? [{ label, value }] : []))
export const signedDial = (label: string, offset: number): Parameter => ({ label, offset, min: -50, max: 50, bias: 50 })
export const semitones = (label: string, offset: number): Parameter => ({
  label,
  offset,
  min: -24,
  max: 24,
  bias: 24,
  unit: 'semitones',
})
export const preDelay = (label: string, offset: number): Parameter => ({
  label,
  offset,
  min: 0,
  max: 300,
  width: 2,
  unit: 'ms',
})
export const switchOptions = options(['Off', 'On'])
export const db = (label: string, offset: number, limit: number, step = 1): Parameter => ({
  label,
  offset,
  min: -limit,
  max: limit,
  bias: limit / step,
  step,
  unit: 'dB',
})

export const oneOf = (values: readonly number[]) => (value: number) => values.includes(value)

/** Narrows a MkII menu to the values another family accepts, optionally relabelling some. */
export function restrictField(
  field: Parameter,
  allowed: (value: number) => boolean,
  labels: Record<number, string> = {},
) {
  const kept = field.options!.filter(({ value }) => allowed(value))
  return {
    ...field,
    max: Math.max(...kept.map(({ value }) => value)),
    options: kept.map((option) => (labels[option.value] ? { ...option, label: labels[option.value] } : option)),
  }
}
