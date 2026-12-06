export type Address = readonly [number, number, number, number]

export const identityRequest = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]
const katanaModel = [0, 0, 0, 0x33]

function isDataByte(byte: number) {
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

function checksum(body: number[] | Uint8Array) {
  let sum = 0
  for (const byte of body) sum += byte
  return (128 - (sum % 128)) % 128
}

function frame(device: number, command: number, address: Address, data: number[]) {
  const body = [...address, ...data]
  if (!isDataByte(device) || !body.every(isDataByte)) throw new RangeError('Invalid SysEx data byte.')
  return [0xf0, 0x41, device, ...katanaModel, command, ...body, checksum(body), 0xf7]
}

export function requestData(device: number, address: Address, size: number) {
  return frame(device, 0x11, address, pack7(size, 4))
}

export function setData(device: number, address: Address, data: number[]) {
  return frame(device, 0x12, address, data)
}

export function katanaIdentity(message: Uint8Array) {
  if (
    message.length !== 15 ||
    message[0] !== 0xf0 ||
    message[1] !== 0x7e ||
    message[3] !== 0x06 ||
    message[4] !== 0x02 ||
    message[5] !== 0x41 ||
    message[6] !== 0x33 ||
    message[7] !== 0x03 ||
    message[14] !== 0xf7 ||
    !message.subarray(2, 14).every(isDataByte)
  )
    return undefined
  return { device: message[2], modelCode: message[10] }
}

export function parseData(message: Uint8Array, device: number, address: Address, size: number) {
  if (
    message.length !== size + 14 ||
    message[0] !== 0xf0 ||
    message[1] !== 0x41 ||
    message[2] !== device ||
    message[7] !== 0x12 ||
    message.at(-1) !== 0xf7 ||
    !katanaModel.every((byte, index) => message[index + 3] === byte) ||
    !address.every((byte, index) => message[index + 8] === byte) ||
    !message.subarray(2, -1).every(isDataByte) ||
    checksum(message.subarray(8, -2)) !== message.at(-2)
  )
    return undefined
  return message.slice(12, -2)
}
