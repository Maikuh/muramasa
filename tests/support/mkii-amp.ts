import { pack7, setData, unpack7 } from '../../src/lib/sysex.ts'
import type { Address } from '../../src/lib/sysex.ts'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

/** MkII recalculates 20 bytes of Patch_1 from the chain order. The values here are made up. */
function deriveChainBytes(patch: Uint8Array) {
  for (let index = 0; index < 20; index++) patch[768 + index] = patch[800 + (index % 4)]
}

/** A simulated MkII. `blank` clears the sound and settings so tests start from known zeros. */
export function mkiiAmp(modelCode = 0x06, blank = false) {
  class Port extends EventTarget {
    name = 'KATANA'
    state = 'connected'
    async open() {
      return this
    }
    async close() {
      return this
    }
  }

  const amp = {
    channel: 5,
    version: 8,
    holdWrites: false,
    rejectRecall: false,
    // What the amp pushes after a switch: hardware sends the PATCH NUM echo, then the whole patch.
    recallPush: 'full' as 'full' | 'partial' | 'none',
    // Hardware ignores requests for a moment after its push ends.
    readsIgnoredAfterPushMs: 0,
    droppedRecallReads: [] as string[],
    droppedReads: new Set<string>(),
    sent: [] as number[][],
    sentAt: [] as number[],
    droppedChunks: new Set<number>(),
    beforePatchReply: undefined as (() => void) | undefined,
    // Return true to take over a request. `resume` handles it later.
    holdSwitch: undefined as ((slot: number, resume: () => void) => boolean) | undefined,
    holdRead: undefined as ((address: Address, size: number, resume: () => void) => boolean) | undefined,
    onSwitch: undefined as ((slot: number) => void) | undefined,
    afterPush: undefined as (() => void) | undefined,
    onWrite: undefined as ((address: Address, payload: number[]) => void) | undefined,
  }
  const liveMemory = new Uint8Array(1992)
  const systemMemory = new Uint8Array(165)
  const midiMemory = Uint8Array.from([
    0, 16, 17, 18, 19, 20, 21, 48, 49, 50, 51, 52, 4, 0, 1, 2, 3, 5, 6, 7, 8, 53, 54, 55, 56, 57, 58, 59, 60,
  ])
  liveMemory.set([0, 11, 50, 50, 50, 0, 50, 60, 0], 0x10)
  liveMemory.set([8, 38, 10, 56, 48, 62, 42, 64], 0x21)
  for (const base of [0x40, 0x60]) {
    liveMemory.set([0, 0, 0, 20, 14, 1, 20, 23, 1, 20, 20, 14, 20], base)
    liveMemory.fill(24, base + 13, base + 24)
  }
  liveMemory.set([1, 29], 128)
  liveMemory.set([45, 50, 2, 55, 48, 52, 2, 60, 90], 128 + 184)
  liveMemory.set([0, 3], 384)
  liveMemory.set([50, 55, 50, 65], 384 + 23)
  liveMemory.set([1, 0, 3, 0x58, 32, 8, 40, 100], 640)
  liveMemory.set([1, 0, 2, 0x60, 28, 8, 32, 100], 672)
  liveMemory.set([1, 4, 29, 0, 0, 14, 8, 8, 38, 100], 704)
  liveMemory[715] = 70
  liveMemory.set([0, 0, 0, 100, 0, 100, 100, 0, 36, 50, 100, 0, 100, 0, 100, 100, 0], 720)
  liveMemory.set([0, 0, 50, 50], 738)
  liveMemory.set([1, 37, 0], 742)
  liveMemory[793] = 1
  liveMemory.set([1, 0, 1, 0], 800)
  liveMemory.set([11, 13, 14, 29, 19, 20, 3, 0, 21, 0, 7, 8, 4, 5, 3, 0, 8, 10, 2, 1, 0, 0, 0, 0, 0, 0], 804)
  liveMemory[835] = 1
  liveMemory.set([0, 50], 788)
  liveMemory.set([0, 0, 0, 24, 13, 1, 24, 24, 14, 24], 1936)
  liveMemory.set([0, 1, ...pack7(400, 2), 22, 50, 100, 0, 10, 0, 40, 55], 1946)
  liveMemory.set([1, 0, 2, 1, 1, 2, 6, 5], 1920)
  liveMemory.set([1, 50], 1968)
  liveMemory.set([2, 50], 1976)
  liveMemory.set([3, 50], 1984)
  systemMemory[0x29] = 1
  systemMemory.set([20, 50, 25, 1, 0, 0, 50], 1)
  systemMemory.set([0, 0, 20], 0x2b)
  systemMemory[0x2f] = 4
  for (const base of [0x30, 0x50, 0x70]) {
    systemMemory.set([0, 1, 4, 20, 12, 2, 18, 23, 1, 20, 20, 14, 20], base)
    systemMemory.fill(24, base + 13, base + 24)
  }
  systemMemory.set([2, 3, 4], 0x92)
  systemMemory.set([2, 4, 6], 0x98)
  systemMemory.set([6, 1, 2, 4, 5], 0xa0)

  if (blank) {
    liveMemory.fill(0)
    systemMemory.fill(0)
  }
  deriveChainBytes(liveMemory)

  const input = new Port()
  const output = new Port()

  const reply = (bytes: number[]) =>
    queueMicrotask(() => {
      const event = new Event('midimessage')
      Object.defineProperty(event, 'data', { value: Uint8Array.from(bytes) })
      input.dispatchEvent(event)
    })

  const encodedName = (name: string) => Array.from(name.padEnd(16).slice(0, 16), (letter) => letter.charCodeAt(0))
  const stored = Array.from({ length: 9 }, (_, slot) => {
    const bytes = liveMemory.slice()
    bytes.set(encodedName(`Stored patch ${slot}`))
    return bytes
  })
  // Like the amp, split patch replies into 241-byte messages and skip unmapped addresses.
  const replyPatch = ([high, middle]: Address, source: Uint8Array, linear: number, size: number) => {
    const end = Math.min(linear + size, 1992)
    amp.beforePatchReply?.()
    for (let start = linear; start < end;) {
      if (start >= 964 && start < 1024) {
        start = 1024
        continue
      }
      const stop = Math.min(start + 241, end, start < 964 ? 964 : end)
      if (size <= 241 || !amp.droppedChunks.has(start)) {
        reply(setData(0, [high, middle, Math.floor(start / 128), start % 128], Array.from(source.slice(start, stop))))
      }
      start = stop
    }
  }
  const currentPatch = () => {
    const live = liveMemory.slice()
    live.set(temporaryName ?? encodedName(`Current patch ${amp.channel}`))
    return live
  }
  let pushedAt = -Infinity
  let dropReads = new Set<string>()
  let temporaryName: number[] | undefined
  const pushPatch = () => {
    reply(setData(0, [0, 1, 0, 0], [0, amp.channel]))
    replyPatch([0x60, 0, 0, 0], currentPatch(), 0, 1992)
    pushedAt = performance.now()
  }
  const switchTo = (slot: number) => {
    if (amp.rejectRecall) return
    amp.channel = slot
    temporaryName = undefined
    dropReads = new Set(amp.droppedRecallReads)
    amp.onSwitch?.(slot)
    if (amp.recallPush === 'full') pushPatch()
    if (amp.recallPush === 'partial') {
      reply(setData(0, [0, 1, 0, 0], [0, amp.channel]))
      reply(setData(0, [0x60, 0, 0, 0], Array.from(currentPatch().subarray(0, 241))))
    }
    amp.afterPush?.()
  }
  const answer = (address: Address, linear: number, size: number) => {
    const [high, middle] = address
    let data: number[] | undefined
    if (high === 0x7f) data = [amp.version]
    else if (high === 0 && middle === 1) data = [0, amp.channel]
    else if (high === 0 && middle === 0) data = Array.from(systemMemory.slice(linear, linear + size))
    else if (high === 0 && middle === 2) data = Array.from(midiMemory.slice(linear, linear + size))
    else if (high === 0x10) return replyPatch(address, stored[middle], linear, size)
    else if (high === 0x60) return replyPatch(address, currentPatch(), linear, size)
    check(data, `Unexpected read at ${address}`)
    reply(setData(0, address, data))
  }
  const send = (bytes: number[]) => {
    amp.sent.push(bytes)
    amp.sentAt.push(performance.now())
    if (bytes[1] === 0x7e) {
      reply([0xf0, 0x7e, 0, 6, 2, 0x41, 0x33, 3, 0, 0, modelCode, 0, 0, 0, 0xf7])
      return
    }
    const [high, middle, low, offset] = bytes.slice(8, 12)
    const address: Address = [high, middle, low, offset]
    const payload = bytes.slice(12, -2)
    const linear = low * 128 + offset
    if (modelCode === 0x05 && high === 0x10) {
      check([0, 1, 2, 5, 6].includes(middle), `The Katana-50 MkII has no slot ${middle}`)
    }
    if (bytes[7] === 0x11) {
      if (performance.now() - pushedAt < amp.readsIgnoredAfterPushMs) return
      if (dropReads.delete(address.join(',')) || amp.droppedReads.delete(address.join(','))) return
      const size = unpack7(Uint8Array.from(payload))
      if (!amp.holdRead?.(address, size, () => answer(address, linear, size))) answer(address, linear, size)
    } else if (high === 0 && middle === 1 && low === 0 && offset === 0) {
      if (modelCode === 0x05)
        check([0, 1, 2, 5, 6].includes(payload[1]), `The Katana-50 MkII has no slot ${payload[1]}`)
      if (!amp.holdSwitch?.(payload[1], () => switchTo(payload[1]))) switchTo(payload[1])
    } else if (high === 0x10 && !amp.holdWrites) {
      stored[middle].set(payload, linear)
      deriveChainBytes(stored[middle])
    } else if (high === 0x60 && !amp.holdWrites) {
      liveMemory.set(payload, linear)
      if (linear === 0) temporaryName = payload
      // MkII color commands load the selected model into the effect block.
      if (payload.length === 1) {
        const colorGroups = [
          [825, 804, 0x10],
          [826, 807, 128],
          [827, 810, 384],
          [828, 813, 640],
          [829, 816, 704],
          [829, 819, 672],
        ]
        for (const [selector, assignments, base] of colorGroups) {
          const assigned = assignments + liveMemory[selector]
          if (linear === selector || linear === assigned) liveMemory[base + 1] = liveMemory[assigned]
          if (linear === base + 1) liveMemory[assigned] = payload[0]
        }
      }
    } else if (high === 0 && middle === 0 && !amp.holdWrites) {
      systemMemory.set(payload, linear)
    } else if (high === 0 && middle === 2 && !amp.holdWrites) {
      midiMemory.set(payload, linear)
    }
    if (bytes[7] === 0x12) amp.onWrite?.(address, payload)
  }

  const access = Object.assign(new EventTarget(), {
    sysexEnabled: true,
    inputs: new Map([
      ['editor', input],
      ['control', Object.assign(new Port(), { name: 'KATANA CTRL' })],
    ]),
    outputs: new Map([['editor', Object.assign(output, { send })]]),
  })
  return {
    amp,
    liveMemory,
    systemMemory,
    access,
    Port,
    stored,
    pushPatch,
    notify: reply,
    writes: () => amp.sent.filter((message) => message[7] === 0x12 && message[8] === 0x60),
    unplug() {
      input.state = 'disconnected'
      output.state = 'disconnected'
      access.dispatchEvent(new Event('statechange'))
    },
  }
}
