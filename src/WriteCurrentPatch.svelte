<script lang="ts">
  import { memoryWriteKey } from './lib/notices.svelte.ts'
  import type { Report } from './lib/notices.svelte.ts'
  import { errorMessage } from './lib/text.ts'
  import type { Snapshot } from './lib/katana.ts'
  import { channels, memoryChannelLabel } from './lib/katana-model.ts'
  import type { KatanaModel } from './lib/katana-model.ts'
  import { asciiPatchName } from './lib/patch-image.ts'
  import Dialog from './Dialog.svelte'
  import ExperimentalConsent from './ExperimentalConsent.svelte'

  let {
    model,
    source,
    slots,
    names,
    disabled,
    onwrite,
    report,
  }: {
    model: KatanaModel
    source: Snapshot
    slots: readonly number[]
    names: string[]
    disabled: boolean
    onwrite: (sourceSlot: number, slot: number, name: string, expectedName: string) => Promise<void>
    report: Report
  } = $props()

  let dialog: Dialog
  let sourceSlot = $state(0)
  let destination = $state(0)
  let destinationNames = $state.raw<string[]>([])
  let name = $state('')
  const channel = $derived(destination ? memoryChannelLabel(destination) : '')

  function open() {
    if (disabled) return
    sourceSlot = source.slot
    destination = slots.includes(sourceSlot) ? sourceSlot : 0
    destinationNames = [...names]
    name = asciiPatchName(source.name.trim(), ' ').trim() || 'Untitled'
    void dialog.show({ focusCancel: true })
  }

  async function write() {
    const slot = destination
    if (disabled || !slots.includes(slot)) return
    if (source.slot !== sourceSlot) {
      dialog.close()
      report(
        memoryWriteKey(slot),
        'warning',
        'The amp changed channels. Open Write to amp again from the sound you want to save.',
      )
      return
    }
    const patchName = name.trim()
    const label = memoryChannelLabel(slot)
    dialog.close()
    report(memoryWriteKey(slot), 'status', `Writing to ${label}…`)
    try {
      await onwrite(sourceSlot, slot, patchName, destinationNames[slot] || channels[slot])
      report(memoryWriteKey(slot), 'success', `Saved “${patchName}” to ${label} and verified it on the amp.`)
    } catch (error) {
      report(memoryWriteKey(slot), 'error', errorMessage(error, 'Could not save the current sound to the amp.'))
    }
  }
</script>

<button class="button primary" type="button" {disabled} onclick={open}>Write to amp</button>

<Dialog
  bind:this={dialog}
  class="channel-patch-dialog"
  title="Write current sound to amp"
  confirm={destination ? `Overwrite ${channel}` : 'Overwrite memory'}
  confirmDisabled={disabled || !destination}
  danger
  onconfirm={() => void write()}
>
  <label class="type-select">
    <span>Destination channel</span>
    <select name="destination" bind:value={destination} required>
      <option value={0} disabled>Choose a channel</option>
      {#each slots as slot (slot)}
        <option value={slot}>{memoryChannelLabel(slot)} · {destinationNames[slot] || 'Memory'}</option>
      {/each}
    </select>
  </label>
  <label class="type-select">
    <span>Patch name</span>
    <input
      name="patch-name"
      bind:value={name}
      maxlength="16"
      required
      pattern={'[ -~]*[!-~][ -~]*'}
      aria-describedby="write-current-name-hint"
    />
  </label>
  <p class="hint" id="write-current-name-hint">Use up to 16 printable ASCII characters.</p>
  {#if destination}
    <p class="hint warning">This replaces “{destinationNames[destination] || 'the stored tone'}” in {channel}.</p>
  {/if}
  <ExperimentalConsent {model} />
</Dialog>
