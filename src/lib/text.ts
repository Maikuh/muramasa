export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export function hexByte(byte: number) {
  return byte.toString(16).padStart(2, '0').toUpperCase()
}

// Tone Studio stores each seven-bit byte as one or two hex digits.
function isHexByte(value: unknown): value is string {
  return typeof value === 'string' && /^[0-7]?[0-9a-f]$/i.test(value)
}

/** Up to the first `size` hex digits of a Tone Studio block as bytes, or `undefined` when any is invalid. */
export function parseHexBytes(value: unknown, size: number) {
  if (!Array.isArray(value)) return undefined
  const digits: unknown[] = value.slice(0, size)
  return digits.every(isHexByte) ? digits.map((digit) => Number.parseInt(digit, 16)) : undefined
}
