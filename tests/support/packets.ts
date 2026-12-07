// Bench-captured Delay 1 and Delay 2 time writes on a Katana-100 MkII.
export const delay1 = [0x60, 0, 5, 2] as const
export const delay2 = [0x60, 0, 5, 0x22] as const
export const delay1Write = [0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x12, 0x60, 0, 5, 2, 3, 0x74, 0x22, 0xf7]
export const delay2Write = [0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x12, 0x60, 0, 5, 0x22, 2, 0x77, 0, 0xf7]

export function selectedSlots(sent: number[][]) {
  return sent
    .filter((message) => message[7] === 0x12 && message.slice(8, 12).join(',') === '0,1,0,0')
    .map((message) => message[13])
}
