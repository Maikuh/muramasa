import type { Parameter } from './mkii.ts'

export const valueOptions = (entries: [number, string][]) => entries.map(([value, label]) => ({ value, label }))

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
