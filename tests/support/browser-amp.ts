// Served by the Vite dev server so browser tests reuse the Bun amp mocks.
import { gen3Amp } from './mock-gen3.ts'
import { mk1Amp } from './mock-mk1.ts'

export function midiAccess(family: 'mk1' | 'gen3') {
  return (family === 'gen3' ? gen3Amp() : mk1Amp()).access
}
