// Served by the Vite dev server so browser tests reuse the Bun amp mocks.
import { setData } from '../../src/lib/sysex.ts'
import { mkiiAmp } from './mkii-amp.ts'
import { gen3Amp } from './mock-gen3.ts'
import { mk1Amp } from './mock-mk1.ts'

export interface BrowserAmpOptions {
  family?: 'mk1' | 'mkii' | 'gen3'
  modelCode?: number
  holdFirstSystemRead?: boolean
}

export function midiAccess({ family = 'mkii', modelCode, holdFirstSystemRead = true }: BrowserAmpOptions = {}) {
  if (family === 'gen3') return gen3Amp().access
  if (family === 'mk1') return mk1Amp().access
  return scriptedMkii(modelCode, holdFirstSystemRead)
}

const nameBytes = (name: string) => Array.from(name.padEnd(16), (letter) => letter.charCodeAt(0))

/** A blank MkII that tests steer with document events and observe through counters on the root element. */
function scriptedMkii(modelCode: number | undefined, holdSystemRead: boolean) {
  const mock = mkiiAmp(modelCode, true)
  const { amp, liveMemory, stored, notify, pushPatch, unplug } = mock
  const counters = document.documentElement.dataset
  const count = (name: string) => (counters[name] = String(Number(counters[name] ?? 0) + 1))
  const on = (event: string, action: () => void) => document.addEventListener(event, action)
  const once = (event: string, action: () => void) => document.addEventListener(event, action, { once: true })
  const reportGain = (value: number) => {
    liveMemory[0x22] = value
    notify(setData(0, [0x60, 0, 0, 0x22], [value]))
  }
  const fxColor = 804 + 23

  let holdControlReply = false
  let changeAfterPush = false
  on('hold-control-reply', () => (holdControlReply = true))
  on('change-during-recall-read', () => (changeAfterPush = true))
  on('fail-name-refresh', () => amp.droppedReads.add('16,1,0,0'))
  on('rename-memory-externally', () => stored[5].set(nameBytes('External B1')))
  on('repeat-recalled-patch', pushPatch)
  on('change-panel-gain', () => reportGain(78))
  on('change-gain-in-shared-stream', () => {
    liveMemory[0x22] = 79
    pushPatch()
  })
  on('change-model-and-gain', () => {
    liveMemory[0x21] = 1
    reportGain(80)
  })
  on('change-amp-channel', () => {
    amp.channel = 6
    notify(setData(0, [0, 1, 0, 0], [0, 6]))
  })
  on('unplug', unplug)
  on('hold-recall', () => {
    amp.holdSwitch = (_, resume) => {
      amp.holdSwitch = undefined
      once('release-recall', resume)
      return true
    }
  })

  amp.onSwitch = (slot) => {
    liveMemory.set(stored[slot])
    count('recalls')
  }
  amp.afterPush = () => {
    if (!changeAfterPush) return
    changeAfterPush = false
    reportGain(68)
  }
  amp.holdRead = ([high, middle, low, offset], size, resume) => {
    const linear = low * 128 + offset
    if (high === 0x10 && linear === 0 && size === 16) count('storedNameReads')
    if (high === 0x60 && linear === 0 && size >= 16) count('snapshotReads')
    if (high === 0x60 && linear === 0x22 && holdControlReply) {
      holdControlReply = false
      once('release-control-reply', resume)
      return true
    }
    if (high === 0 && middle === 0 && holdSystemRead) {
      holdSystemRead = false
      once('release-backup', resume)
      return true
    }
    return false
  }
  amp.onWrite = ([high, middle, low, offset], payload) => {
    const linear = low * 128 + offset
    if (high === 0x10) {
      counters.storedWriteSlot = String(middle)
      counters.storedGain = String(stored[middle][0x22])
    } else if (high === 0x60 && linear === fxColor) {
      count('colorWrites')
      // Switching color also changes the active model and may emit both updates.
      liveMemory[384 + 1] = 3
      notify(setData(0, [0x60, 0, low, offset], payload))
      notify(setData(0, [0x60, 0, 3, 0], [liveMemory[384], 3]))
    } else if (high === 0x60) count('patchWrites')
    else if (high === 0 && middle !== 1) counters.systemWrite = String(payload[0])
  }
  return mock.access
}
