export type Address = readonly [number, number, number, number]

export const identityRequest = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]
/** Model ID in Roland SysEx headers. Mk1 and MkII share one; Gen 3 uses a shorter one. */
export type ModelId = readonly number[]
export const bossModelId: ModelId = [0, 0, 0, 0x33]
export const gen3ModelId: ModelId = [1, 5, 7]
// Identity replies name the device family in the two bytes after the Roland ID.
const identityFamilies = [
  { code: [0x33, 0x03], family: 'boss' },
  { code: [0x07, 0x05], family: 'gen3' },
] as const

export function isDataByte(byte: number) {
  return Number.isInteger(byte) && byte >= 0 && byte < 128
}

export function unpack7(bytes: Uint8Array) {
  return bytes.reduce((value, byte) => value * 128 + byte, 0)
}

export function pack7(value: number, width: number) {
  if (!Number.isInteger(value) || value < 0 || value >= 128 ** width) {
    throw new RangeError('Value does not fit in this SysEx field.')
  }
  return Array.from({ length: width }, (_, index) => Math.floor(value / 128 ** (width - index - 1)) % 128)
}

export function packAddress(linear: number): Address {
  const [first, second, third, fourth] = pack7(linear, 4)
  return [first, second, third, fourth]
}

/** Linear offset held in an address's last two bytes. */
export function pageOffset(address: Address) {
  return address[2] * 128 + address[3]
}

function checksum(body: number[] | Uint8Array) {
  let sum = 0
  for (const byte of body) sum += byte
  return (128 - (sum % 128)) % 128
}

function frame(device: number, command: number, address: Address, data: number[], modelId: ModelId) {
  const body = [...address, ...data]
  if (!isDataByte(device) || !body.every(isDataByte)) throw new RangeError('Invalid SysEx data byte.')
  return [0xf0, 0x41, device, ...modelId, command, ...body, checksum(body), 0xf7]
}

export function requestData(device: number, address: Address, size: number, modelId = bossModelId) {
  return frame(device, 0x11, address, pack7(size, 4), modelId)
}

export function setData(device: number, address: Address, data: number[], modelId = bossModelId) {
  return frame(device, 0x12, address, data, modelId)
}

/** Bytes before a DT1 address: F0, Roland ID, device ID, model ID and command. */
export function headerLength(modelId = bossModelId) {
  return 4 + modelId.length
}

/** Address and payload size of a DT1 message, without checking it. */
export function messageAddress(message: Uint8Array, modelId = bossModelId) {
  const start = headerLength(modelId)
  const address = [message[start], message[start + 1], message[start + 2], message[start + 3]] as const
  return { address, size: message.length - start - 6 }
}

export function katanaIdentity(message: Uint8Array) {
  const family = identityFamilies.find(({ code }) => code[0] === message[6] && code[1] === message[7])?.family
  if (
    message.length !== 15 ||
    message[0] !== 0xf0 ||
    message[1] !== 0x7e ||
    message[3] !== 0x06 ||
    message[4] !== 0x02 ||
    message[5] !== 0x41 ||
    !family ||
    message[14] !== 0xf7 ||
    !message.subarray(2, 14).every(isDataByte)
  )
    return undefined
  return { device: message[2], family, modelCode: message[10] }
}

export function parseData(message: Uint8Array, device: number, address: Address, size: number, modelId = bossModelId) {
  const start = headerLength(modelId)
  if (
    message.length !== size + start + 6 ||
    message[0] !== 0xf0 ||
    message[1] !== 0x41 ||
    message[2] !== device ||
    message[start - 1] !== 0x12 ||
    message.at(-1) !== 0xf7 ||
    !modelId.every((byte, index) => message[index + 3] === byte) ||
    !address.every((byte, index) => message[index + start] === byte) ||
    !message.subarray(2, -1).every(isDataByte) ||
    checksum(message.subarray(start, -2)) !== message.at(-2)
  )
    return undefined
  return message.slice(start + 4, -2)
}
