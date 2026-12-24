const midiPermissionMessage =
  'Allow MIDI with SysEx for this site, then try again. In Firefox, approve the site permission add-on if prompted.'

const portBusyMessage =
  'Could not open the Katana MIDI port. Close BOSS Tone Studio and other MIDI apps, then try again.'

// Windows class drivers expose a second port per USB device as "MIDIIN2 (KATANA)" / "MIDIOUT2 (KATANA)".
const secondaryPortName = /^MIDI(IN|OUT)\d+ \(/i

export interface MidiPortOption {
  id: string
  name: string
}

export interface PortRequest {
  /** `none`: no port is named for a Katana. `multiple`: more than one Katana is connected. */
  reason: 'none' | 'multiple'
  inputs: MidiPortOption[]
  outputs: MidiPortOption[]
}

export interface PortChoice {
  input: string
  output: string
}

/** Port names from the last picked pair. */
export interface RememberedPorts {
  input: string
  output: string
}

export type ChoosePorts = (request: PortRequest) => Promise<PortChoice | undefined>

export class ConnectionCanceledError extends Error {
  constructor() {
    super('Connection canceled.')
  }
}

function connectedPorts<T extends MIDIPort>(ports: Iterable<T>) {
  return [...ports].filter((port) => port.state === 'connected')
}

function portOption(port: MIDIPort): MidiPortOption {
  return { id: port.id, name: port.name || port.id }
}

function editorPorts<T extends MIDIPort>(ports: T[]) {
  const named = ports.filter(
    (port) =>
      port.state === 'connected' && /katana/i.test(port.name ?? '') && !/ctrl|daw|control/i.test(port.name ?? ''),
  )
  const primary = named.filter((port) => !secondaryPortName.test(port.name ?? ''))
  return primary.length ? primary : named
}

/** The pair to preselect in the picker: remembered ports, then ones named for a Katana, then a matching pair. */
export function suggestPorts({ inputs, outputs }: PortRequest, remembered?: RememberedPorts): PortChoice {
  const byName = (list: MidiPortOption[], name?: string) => list.find((port) => port.name === name)?.id
  const katana = (list: MidiPortOption[]) => list.find(({ name }) => /katana/i.test(name))?.id
  const paired = inputs.find(({ name }) => outputs.some((port) => port.name === name))
  return {
    input: byName(inputs, remembered?.input) ?? katana(inputs) ?? paired?.id ?? inputs[0]?.id ?? '',
    output:
      byName(outputs, remembered?.output) ?? katana(outputs) ?? byName(outputs, paired?.name) ?? outputs[0]?.id ?? '',
  }
}

export function usbUnavailableReason() {
  if (!window.isSecureContext) return 'USB editing requires HTTPS or localhost.'
  if (typeof navigator.requestMIDIAccess !== 'function') {
    return 'USB editing needs Web MIDI. Use desktop Chrome, Edge, or Firefox to connect your Katana.'
  }
}

/** The Katana editor ports, or the pair the user picks when they can't be told apart. */
export async function chooseEditorPorts(access: MIDIAccess, choose?: ChoosePorts) {
  const inputs = editorPorts([...access.inputs.values()])
  const outputs = editorPorts([...access.outputs.values()])
  if (inputs.length === 1 && outputs.length === 1) return { input: inputs[0], output: outputs[0] }
  const reason = inputs.length && outputs.length ? 'multiple' : 'none'
  const allInputs = connectedPorts(access.inputs.values())
  const allOutputs = connectedPorts(access.outputs.values())
  if (!choose || !allInputs.length || !allOutputs.length) {
    throw new Error(
      reason === 'none'
        ? 'No Katana editor port found. Connect the powered amp over USB and close Tone Studio.'
        : 'Multiple Katana editor ports found. Connect one amp and try again.',
    )
  }
  const choice = await choose({
    reason,
    inputs: allInputs.map(portOption),
    outputs: allOutputs.map(portOption),
  })
  if (!choice) throw new ConnectionCanceledError()
  const input = connectedPorts(access.inputs.values()).find(({ id }) => id === choice.input)
  const output = connectedPorts(access.outputs.values()).find(({ id }) => id === choice.output)
  if (!input || !output) throw new Error('The chosen MIDI port disconnected. Select Connect USB to try again.')
  return { input, output }
}

export async function requestMidiAccess() {
  const unavailable = usbUnavailableReason()
  if (unavailable) throw new Error(unavailable)
  const access = await navigator.requestMIDIAccess({ sysex: true }).catch((error: unknown) => {
    if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
      throw new Error(midiPermissionMessage, { cause: error })
    }
    throw error
  })
  if (!access.sysexEnabled) throw new Error(midiPermissionMessage)
  return access
}

export async function openPorts(input: MIDIInput, output: MIDIOutput) {
  await Promise.all([input.open(), output.open()]).catch((error: unknown) => {
    throw new Error(portBusyMessage, { cause: error })
  })
}
