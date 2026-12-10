import { gen3PatchAddress } from './gen3.ts'
import type { KatanaFamily } from './katana-model.ts'
import { patchAddress, systemAddress } from './parameter-codec.ts'
import { pack7, unpack7 } from './sysex.ts'
import type { Address } from './sysex.ts'

/** Addresses and encodings that differ between Katana families but not the patch layout. */
export interface FamilyProtocol {
  /** The USB editor protocol version the amp reports when it runs a supported system program. */
  editorProtocol: number
  /** Where the amp reports its current channel. */
  channelAddress: Address
  decodeChannel: (bytes: Uint8Array) => number
  /** The write that switches channels the way Tone Studio does. */
  channelSelect: (slot: number) => { address: Address; data: number[] }
  systemAddress: (offset: number) => Address
  /** MkII-layout patch address in the temporary patch, or in stored `slot`. */
  patchAddress: (base: number, slot?: number) => Address
}

const channelAddress: Address = [0, 1, 0, 0]

function rolandPatchAddress(base: number, slot?: number): Address {
  const temporary = patchAddress(base)
  return slot === undefined ? temporary : [0x10, slot, temporary[2], temporary[3]]
}

const roland: Omit<FamilyProtocol, 'editorProtocol'> = {
  channelAddress,
  decodeChannel: unpack7,
  channelSelect: (slot) => ({ address: channelAddress, data: pack7(slot, 2) }),
  systemAddress,
  patchAddress: rolandPatchAddress,
}

export const familyProtocols: Record<KatanaFamily, FamilyProtocol> = {
  mk1: { ...roland, editorProtocol: 0x05 },
  mkii: { ...roland, editorProtocol: 0x08 },
  gen3: {
    editorProtocol: 0x01,
    channelAddress: [0, 0, 0, 0],
    // Gen 3 reports the patch number in two 4-bit bytes.
    decodeChannel: (bytes) => bytes[0] * 16 + bytes[1],
    channelSelect: (slot) => ({ address: [0x7f, 0, 1, 0], data: [0, slot] }),
    systemAddress: (offset) => {
      const [, high, middle, low] = systemAddress(offset)
      return [0x10, high, middle, low]
    },
    patchAddress: gen3PatchAddress,
  },
}
