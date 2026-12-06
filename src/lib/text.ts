export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export function hexByte(byte: number) {
  return byte.toString(16).padStart(2, '0').toUpperCase()
}

// Tone Studio stores each seven-bit byte as one or two hex digits.
export function isHexByte(value: unknown): value is string {
  return typeof value === 'string' && /^[0-7]?[0-9a-f]$/i.test(value)
}
