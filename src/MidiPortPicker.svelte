<script lang="ts">
  import { onMount } from 'svelte'
  import type { PendingPortRequest } from './lib/usb-connection.svelte.ts'
  import type { MidiPortOption } from './lib/midi-ports.ts'

  let { request }: { request: PendingPortRequest } = $props()
  let dialog: HTMLDialogElement
  let input = $state('')
  let output = $state('')

  function suggestion(inputs: MidiPortOption[], outputs: MidiPortOption[]) {
    const remembered = request.remembered
    const byName = (list: MidiPortOption[], name?: string) => list.find((port) => port.name === name)?.id
    const katana = (list: MidiPortOption[]) => list.find(({ name }) => /katana/i.test(name))?.id
    const paired = inputs.find(({ name }) => outputs.some((port) => port.name === name))
    return {
      input: byName(inputs, remembered?.input) ?? katana(inputs) ?? paired?.id ?? inputs[0]?.id ?? '',
      output:
        byName(outputs, remembered?.output) ?? katana(outputs) ?? byName(outputs, paired?.name) ?? outputs[0]?.id ?? '',
    }
  }

  onMount(() => {
    const chosen = suggestion(request.inputs, request.outputs)
    input = chosen.input
    output = chosen.output
    dialog.showModal()
  })

  function connect(event: SubmitEvent) {
    event.preventDefault()
    if (!input || !output) return
    dialog.close('connect')
    request.resolve({ input, output })
  }
</script>

<dialog
  bind:this={dialog}
  class="channel-patch-dialog"
  aria-labelledby="midi-port-title"
  onclose={() => {
    if (dialog.returnValue !== 'connect') request.resolve(undefined)
  }}
>
  <h2 id="midi-port-title">Choose the Katana’s MIDI ports</h2>
  <form onsubmit={connect}>
    <p class="hint">
      {request.reason === 'multiple'
        ? 'More than one Katana is connected. Choose the amp to edit.'
        : 'No MIDI port is named for a Katana. Choose the ports your amp uses.'}
      {request.reason === 'multiple' ? 'Muramasa suggests this choice next time.' : 'Muramasa remembers this choice.'}
    </p>
    <label class="type-select">
      <span>From the amp (input)</span>
      <select name="input" bind:value={input} required>
        {#each request.inputs as port (port.id)}<option value={port.id}>{port.name}</option>{/each}
      </select>
    </label>
    <label class="type-select">
      <span>To the amp (output)</span>
      <select name="output" bind:value={output} required>
        {#each request.outputs as port (port.id)}<option value={port.id}>{port.name}</option>{/each}
      </select>
    </label>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => dialog.close()}>Cancel</button>
      <button class="button primary" type="submit">Connect</button>
    </div>
  </form>
</dialog>
