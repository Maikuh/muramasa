<script lang="ts">
  import { onMount } from 'svelte'
  import Dialog from './Dialog.svelte'
  import type { PendingPortRequest } from './lib/usb-connection.svelte.ts'
  import { suggestPorts } from './lib/midi-ports.ts'

  let { request }: { request: PendingPortRequest } = $props()
  let dialog: Dialog
  let input = $state('')
  let output = $state('')

  onMount(() => {
    const chosen = suggestPorts(request, request.remembered)
    input = chosen.input
    output = chosen.output
    dialog.show()
  })
</script>

<Dialog
  bind:this={dialog}
  title="Choose the Katana’s MIDI ports"
  confirm="Connect"
  onconfirm={() => request.resolve({ input, output })}
  onclose={(confirmed) => {
    if (!confirmed) request.resolve(undefined)
  }}
>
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
</Dialog>
