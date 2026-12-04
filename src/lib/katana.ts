import { identityRequest, katanaIdentity, pack7, parseData, requestData, setData, unpack7 } from './sysex.ts'
import type { Address } from './sysex.ts'
import { MAX_DELAY, MIN_DELAY } from './tempo.ts'
import type { DelayId } from './tones.ts'

const editorMode = [0x7f, 0, 0, 1] as const
const protocolVersion = [0x7f, 0, 0, 0] as const
const channelAddress = [0, 1, 0, 0] as const
const nameAddress = [0x60, 0, 0, 0] as const
const ampBase = 0x21
const ampAddress = [0x60, 0, 0, ampBase] as const

export const mkiiAmpControls = {
  type: { label: 'Amp type', offset: 0, max: 32 },
  gain: { label: 'Gain', offset: 1, max: 120 },
  bass: { label: 'Bass', offset: 3, max: 100 },
  middle: { label: 'Middle', offset: 4, max: 100 },
  treble: { label: 'Treble', offset: 5, max: 100 },
  presence: { label: 'Presence', offset: 6, max: 100 },
  volume: { label: 'Volume', offset: 7, max: 100 },
} as const
export type AmpControl = keyof typeof mkiiAmpControls
type Amp = Record<AmpControl, number>

export const mkiiVoices = [
  { name: 'Acoustic', code: 1 }, { name: 'Clean', code: 8 }, { name: 'Crunch', code: 11 },
  { name: 'Lead', code: 24 }, { name: 'Brown', code: 23 },
  { name: 'Acoustic variation', code: 28 }, { name: 'Clean variation', code: 29 },
  { name: 'Crunch variation', code: 30 }, { name: 'Lead variation', code: 31 },
  { name: 'Brown variation', code: 32 },
]

const delayAddresses = {
  delay1: { block: [0x60, 0, 5, 0], time: [0x60, 0, 5, 2] },
  delay2: { block: [0x60, 0, 5, 0x20], time: [0x60, 0, 5, 0x22] },
} as const
const channels = ['Panel', 'Bank A · CH 1', 'Bank A · CH 2', 'Bank A · CH 3', 'Bank A · CH 4',
  'Bank B · CH 1', 'Bank B · CH 2', 'Bank B · CH 3', 'Bank B · CH 4']
const delayTypes = ['Digital', 'Pan', 'Stereo', 'Dual Series', 'Dual Parallel', 'Dual L/R',
  'Reverse', 'Analog', 'Tape Echo', 'Modulate', 'SDE-3000']

interface Delay {
  type: number
  label: string
  enabled: boolean
  time: number
}

export interface Snapshot {
  slot: number
  channel: string
  name: string
  amp: Amp
  delays: Record<DelayId, Delay>
}

export class KatanaSession {
  private readonly access: MIDIAccess
  private readonly input: MIDIInput
  private readonly output: MIDIOutput
  private readonly disconnected: () => void
  private device?: number
  private editorEnabled = false
  private closed = false
  private pending?: {
    receive: (message: Uint8Array) => void
    reject: (error: Error) => void
  }

  private constructor(
    access: MIDIAccess,
    input: MIDIInput,
    output: MIDIOutput,
    disconnected: () => void,
  ) {
    this.access = access
    this.input = input
    this.output = output
    this.disconnected = disconnected
    input.addEventListener('midimessage', this.onMessage)
    access.addEventListener('statechange', this.onStateChange)
  }

  static async connect(disconnected: () => void) {
    if (!window.isSecureContext || !navigator.requestMIDIAccess) {
      throw new Error('USB editing needs a desktop browser with Web MIDI, such as Chrome or Edge, on localhost or HTTPS.')
    }

    const access = await navigator.requestMIDIAccess({ sysex: true })
    if (!access.sysexEnabled) throw new Error('Allow System Exclusive MIDI access to connect.')
    const isEditorPort = (port: MIDIPort) => port.state === 'connected'
      && /katana/i.test(port.name ?? '') && !/ctrl|daw|control/i.test(port.name ?? '')
    const inputs = [...access.inputs.values()].filter(isEditorPort)
    const outputs = [...access.outputs.values()].filter(isEditorPort)
    if (!inputs.length || !outputs.length) {
      throw new Error('No Katana editor port found. Connect the powered amp over USB and close Tone Studio.')
    }
    if (inputs.length !== 1 || outputs.length !== 1) {
      throw new Error('Multiple Katana editor ports found. Connect one amp and try again.')
    }
    const [input] = inputs
    const [output] = outputs
    const session = new KatanaSession(access, input, output, disconnected)

    try {
      await input.open()
      await output.open()
      session.device = await session.exchange(identityRequest, katanaIdentity)
      session.output.send(setData(session.device, editorMode, [1]))
      session.editorEnabled = true
      const [version] = await session.read(protocolVersion, 1)
      if (version !== 0x08) {
        throw new Error('This editor supports the Katana MkII v2.00 USB protocol (08).')
      }
      return session
    } catch (error) {
      session.close()
      throw error
    }
  }

  private onMessage = (event: MIDIMessageEvent) => {
    if (event.data) this.pending?.receive(event.data)
  }

  private onStateChange = () => {
    if (this.input.state === 'disconnected' || this.output.state === 'disconnected') {
      this.close()
      this.disconnected()
    }
  }

  private exchange<T>(message: number[], match: (response: Uint8Array) => T | undefined) {
    if (this.closed || this.pending) throw new Error('The MIDI connection is unavailable.')
    return new Promise<T>((resolve, reject) => {
      const fail = (error: Error) => {
        clearTimeout(timer)
        this.pending = undefined
        reject(error)
      }
      const timer = setTimeout(() => fail(new Error('The Katana did not reply. Check USB and close other amp editors.')), 1200)
      this.pending = {
        reject: fail,
        receive: (data) => {
          const response = match(data)
          if (response === undefined) return
          clearTimeout(timer)
          this.pending = undefined
          resolve(response)
        },
      }
      try {
        this.output.send(message)
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Could not send MIDI.'))
      }
    })
  }

  private read(address: Address, size: number) {
    const device = this.device!
    return this.exchange(requestData(device, address, size), (message) => parseData(message, device, address, size))
  }

  private async readChannel() {
    const slot = unpack7(await this.read(channelAddress, 2))
    if (slot >= channels.length) throw new Error('The amp reported an unknown channel.')
    return slot
  }

  private async requireChannel(slot: number) {
    if (await this.readChannel() !== slot) throw new Error('The amp changed channels. Read the patch again.')
  }

  private async readAmp(): Promise<Amp> {
    const bytes = await this.read(ampAddress, 8)
    return {
      type: bytes[mkiiAmpControls.type.offset], gain: bytes[mkiiAmpControls.gain.offset],
      bass: bytes[mkiiAmpControls.bass.offset], middle: bytes[mkiiAmpControls.middle.offset],
      treble: bytes[mkiiAmpControls.treble.offset], presence: bytes[mkiiAmpControls.presence.offset],
      volume: bytes[mkiiAmpControls.volume.offset],
    }
  }

  private async readDelay(id: DelayId): Promise<Delay> {
    const bytes = await this.read(delayAddresses[id].block, 4)
    return {
      type: bytes[1], label: delayTypes[bytes[1]] ?? 'Unknown algorithm',
      enabled: bytes[0] === 1, time: unpack7(bytes.subarray(2)),
    }
  }

  async snapshot(): Promise<Snapshot> {
    const slot = await this.readChannel()
    const name = String.fromCharCode(...await this.read(nameAddress, 16)).replace(/[\x00-\x1f\x7f]/g, '').trim()
    const amp = await this.readAmp()
    const delay1 = await this.readDelay('delay1')
    const delay2 = await this.readDelay('delay2')
    await this.requireChannel(slot)
    return { slot, name: name || channels[slot], channel: channels[slot], amp, delays: { delay1, delay2 } }
  }

  async applyAmp(control: AmpControl, value: number, expected: Snapshot) {
    const parameter = mkiiAmpControls[control]
    if (!Number.isInteger(value) || value < 0 || value > parameter.max
      || (control === 'type' && !mkiiVoices.some((voice) => voice.code === value))) {
      throw new RangeError('Unsupported amp setting.')
    }

    await this.requireChannel(expected.slot)
    const amp = await this.readAmp()
    if (amp.type !== expected.amp.type || amp[control] !== expected.amp[control]) {
      throw new Error('The amp settings changed. Read the patch again.')
    }
    await this.requireChannel(expected.slot)

    this.output.send(setData(this.device!, [0x60, 0, 0, ampBase + parameter.offset], [value]))
    const verified = await this.snapshot()
    if (verified.slot !== expected.slot || verified.amp[control] !== value) {
      throw new Error('The write could not be verified. Read the patch again to see the current amp settings.')
    }
    return verified
  }

  async applyDelay(id: DelayId, time: number, expected: Snapshot) {
    if (!Number.isInteger(time) || time < MIN_DELAY || time > MAX_DELAY) {
      throw new RangeError('Delay time must be between 1 and 2000 ms.')
    }
    await this.requireChannel(expected.slot)
    const delay = await this.readDelay(id)
    if (delay.type !== 0) throw new Error('Select the Digital delay algorithm on the amp before applying a time.')
    if (delay.time !== expected.delays[id].time) {
      throw new Error('The patch changed on the amp. Read the patch again.')
    }

    await this.requireChannel(expected.slot)

    const address = delayAddresses[id].time
    this.output.send(setData(this.device!, address, pack7(time, 2)))
    const verified = await this.snapshot()
    if (verified.slot !== expected.slot || verified.delays[id].type !== 0 || verified.delays[id].time !== time) {
      throw new Error('The write could not be verified. Read the patch again to see the current amp settings.')
    }
    return verified
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.access.removeEventListener('statechange', this.onStateChange)
    this.input.removeEventListener('midimessage', this.onMessage)
    this.pending?.reject(new Error('The Katana disconnected.'))
    try {
      if (this.editorEnabled && this.output.state === 'connected') {
        this.output.send(setData(this.device!, editorMode, [0]))
      }
    } catch (error) {
      // The output can disappear between the state check and send.
      if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error
    } finally {
      void this.input.close().catch(() => {})
      void this.output.close().catch(() => {})
    }
  }
}
