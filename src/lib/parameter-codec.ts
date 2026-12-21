import type { Parameter } from './mkii.ts'
import { pack7, unpack7 } from './sysex.ts'
import type { Address } from './sysex.ts'

export function patchAddress(offset: number): Address {
  const [, , page, byte] = systemAddress(offset)
  return [0x60, 0, page, byte]
}

export function systemAddress(offset: number): Address {
  return [0, Math.floor(offset / 128 ** 2), Math.floor(offset / 128) % 128, offset % 128]
}

export function parameterValue(bytes: Uint8Array, field: Parameter) {
  const raw = unpack7(bytes.subarray(field.offset, field.offset + (field.width ?? 1)))
  return (raw - (field.bias ?? 0)) * (field.step ?? 1)
}

export function isParameterValue(field: Parameter, value: number) {
  return (
    Number.isInteger(value / (field.step ?? 1)) &&
    value >= field.min &&
    value <= field.max &&
    (!field.options || field.options.some((option) => option.value === value))
  )
}

export function parameterBytes(field: Parameter, value: number) {
  if (!isParameterValue(field, value)) throw new RangeError(`Unsupported ${field.label.toLowerCase()} value.`)
  return pack7(value / (field.step ?? 1) + (field.bias ?? 0), field.width ?? 1)
}
