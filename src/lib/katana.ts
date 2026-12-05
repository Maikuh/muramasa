import { identityRequest, katanaIdentity, parseData, requestData, setData, unpack7 } from './sysex.ts'
import type { Address } from './sysex.ts'
import { algorithmParameters, liveBlocks, modelOffset, parameterBytes, parameters, parameterValue, patchAddress, regions } from './mkii.ts'
import type { LiveBlock, Parameter, Patch } from './mkii.ts'

const editorMode = [0x7f, 0, 0, 1] as const
const protocolVersion = [0x7f, 0, 0, 0] as const
const channelAddress = [0, 1, 0, 0] as const
const nameAddress = [0x60, 0, 0, 0] as const
const parameterWriteIntervalMs = 25
const midiPermissionMessage = 'Allow MIDI with SysEx for this site, then try again. In Firefox, approve the site permission add-on if prompted.'

export function usbUnavailableReason() {
  if (!window.isSecureContext) return 'USB editing requires HTTPS or localhost.'
  if (typeof navigator.requestMIDIAccess !== 'function') {
    return 'USB editing needs Web MIDI. Use desktop Chrome, Edge, or Firefox to connect your Katana.'
  }
}

class KatanaReplyTimeout extends Error {
  constructor() {
    super('The Katana did not reply. Check USB and close other amp editors.')
  }
}

export const channels = ['Panel', 'Bank A · CH 1', 'Bank A · CH 2', 'Bank A · CH 3', 'Bank A · CH 4',
  'Bank B · CH 1', 'Bank B · CH 2', 'Bank B · CH 3', 'Bank B · CH 4']

export interface Snapshot {
  slot: number
  channel: string
  name: string
  patch: Patch
}

function patchName(bytes: Uint8Array) {
  return String.fromCharCode(...bytes).replace(/[\x00-\x1f\x7f]/g, '').trim()
}

export class KatanaSession {
  private readonly access: MIDIAccess
  private readonly input: MIDIInput
  private readonly output: MIDIOutput
  private readonly disconnected: () => void
  private device?: number
  private editorEnabled = false
  private closed = false
  private queue = Promise.resolve()
  private lastParameterWrite = -Infinity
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
    const unavailable = usbUnavailableReason()
    if (unavailable) throw new Error(unavailable)

    const access = await navigator.requestMIDIAccess({ sysex: true }).catch((error: unknown) => {
      if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        throw new Error(midiPermissionMessage, { cause: error })
      }
      throw error
    })
    if (!access.sysexEnabled) throw new Error(midiPermissionMessage)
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

  private enqueue<T>(operation: () => Promise<T>) {
    const result = this.queue.then(() => {
      if (this.closed) throw new Error('The Katana disconnected.')
      return operation()
    })
    this.queue = result.then(() => {}, () => {})
    return result
  }

  private exchange<T>(message: number[], match: (response: Uint8Array) => T | undefined, timeoutMs = 1200) {
    if (this.closed || this.pending) throw new Error('The MIDI connection is unavailable.')
    return new Promise<T>((resolve, reject) => {
      const fail = (error: Error) => {
        clearTimeout(timer)
        this.pending = undefined
        reject(error)
      }
      const timer = setTimeout(() => fail(new KatanaReplyTimeout()), timeoutMs)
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

  private read(address: Address, size: number, timeoutMs?: number) {
    const device = this.device!
    return this.exchange(requestData(device, address, size), (message) => parseData(message, device, address, size), timeoutMs)
  }

  private async readChannel(timeoutMs?: number) {
    const slot = unpack7(await this.read(channelAddress, 2, timeoutMs))
    if (slot >= channels.length) throw new Error('The amp reported an unknown channel.')
    return slot
  }

  private async requireChannel(slot: number) {
    if (await this.readChannel() !== slot) throw new Error('The amp changed channels. Read the patch again.')
  }

  private async readBlock(block: LiveBlock) {
    const { base, length } = regions[block]
    const header = await this.read(patchAddress(base), length)
    const details = algorithmParameters(block, header)
    if (!details.length) return header

    const start = Math.min(...details.map(({ offset }) => offset))
    const end = Math.max(...details.map(({ offset, width = 1 }) => offset + width))
    const bytes = new Uint8Array(end)
    bytes.set(header)
    bytes.set(await this.read(patchAddress(base + start), end - start), start)
    return bytes
  }

  private async writeParameter(address: Address, field: Parameter, bytes: number[], value: number, slot?: number) {
    const wait = this.lastParameterWrite + parameterWriteIntervalMs - performance.now()
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, Math.ceil(wait)))
    if (this.closed) throw new Error('The Katana disconnected.')
    if (slot !== undefined) await this.requireChannel(slot)
    this.output.send(setData(this.device!, address, bytes))
    this.lastParameterWrite = performance.now()
    const reply = await this.read(address, bytes.length)
    if (unpack7(reply) - (field.bias ?? 0) !== value) {
      throw new Error('The amp returned a different value.')
    }
  }

  channelNames() {
    return this.enqueue(async () => {
      const names = ['Panel']
      for (let slot = 1; slot < channels.length; slot++) {
        names.push(patchName(await this.read([0x10, slot, 0, 0], 16)) || channels[slot])
      }
      return names
    })
  }

  snapshot() {
    return this.enqueue(() => this.readSnapshot())
  }

  private async readSnapshot(): Promise<Snapshot> {
    const slot = await this.readChannel()
    const name = patchName(await this.read(nameAddress, 16))
    const patch = {} as Patch
    for (const block of liveBlocks) patch[block] = await this.readBlock(block)
    await this.requireChannel(slot)
    return { slot, name: name || channels[slot], channel: channels[slot], patch }
  }

  recall(slot: number, midiChannel = 1) {
    return this.enqueue(() => this.recallChannel(slot, midiChannel))
  }

  private async recallChannel(slot: number, midiChannel: number) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= channels.length
      || !Number.isInteger(midiChannel) || midiChannel < 1 || midiChannel > 16) {
      throw new RangeError('Unknown Katana slot or MIDI channel.')
    }
    if (await this.readChannel() === slot) return this.readSnapshot()

    const program = slot === 0 ? 4 : slot <= 4 ? slot - 1 : slot
    this.output.send([0xc0 | (midiChannel - 1), program])
    const retryUntil = performance.now() + 1800
    let confirmed = false
    for (let attempt = 0; attempt < 8 && performance.now() < retryUntil; attempt++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 50))
      try {
        if (await this.readChannel(150) !== slot) continue
        confirmed = true
        const current = await this.readSnapshot()
        if (current.slot === slot) return current
        break
      } catch (error) {
        // The MkII streams the recalled patch over USB and can drop read requests during that transfer.
        if (!(error instanceof KatanaReplyTimeout)) throw error
      }
    }
    if (confirmed) throw new Error('The Katana switched channels, but the patch could not be read. Select Read patch to refresh.')
    throw new Error('The Katana did not confirm the channel change. Check the MIDI receive channel and read the patch.')
  }

  apply(block: LiveBlock, draft: Record<number, number>, expected: Snapshot) {
    return this.enqueue(() => this.writePatch(block, draft, expected))
  }

  private async writePatch(block: LiveBlock, draft: Record<number, number>, expected: Snapshot) {
    const base = regions[block].base
    const previous = expected.patch[block]
    const fields = parameters(block, previous)
    const edits = Object.entries(draft).map(([key, value]) => {
      const field = fields.find(({ offset }) => offset === Number(key))
      if (!field) throw new Error('The selected effect does not support that control.')
      return { field, value, bytes: parameterBytes(field, value) }
    }).filter(({ field, value }) => parameterValue(previous, field) !== value)

    const typeOffset = modelOffset(block)
    if (typeOffset !== undefined && edits.length > 1 && edits.some(({ field }) => field.offset === typeOffset)) {
      throw new Error('Apply the effect type before changing its parameters.')
    }

    let sent = 0
    try {
      for (const { field, value, bytes } of edits) {
        await this.requireChannel(expected.slot)
        const current = await this.readBlock(block)
        if ((typeOffset !== undefined && current[typeOffset] !== previous[typeOffset])
          || parameterValue(current, field) !== parameterValue(previous, field)) {
          throw new Error('The patch changed on the amp. Read the patch again.')
        }
        const address = patchAddress(base + field.offset)
        sent++
        await this.writeParameter(address, field, bytes, value, expected.slot)
      }
      const verified = await this.readSnapshot()
      if (verified.slot !== expected.slot
        || edits.some(({ field, value }) => parameterValue(verified.patch[block], field) !== value)) {
        throw new Error('The amp settings changed during verification.')
      }
      return verified
    } catch (error) {
      if (sent === 0) throw error
      const message = error instanceof Error ? error.message : 'The amp did not confirm the edit.'
      throw new Error(`${message} Read the current patch to see which changes took effect.`, { cause: error })
    }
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
