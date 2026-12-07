<script lang="ts">
  import { channels, memoryChannelLabel } from './lib/katana-model.ts'
  import type { KatanaModel } from './lib/katana-model.ts'

  interface Props {
    model: KatanaModel
    active?: number
    pending?: number
    names: string[]
    busy: boolean
    onrecall: (slot: number, midiChannel?: number) => void
  }

  let { model, active, pending, names, busy, onrecall }: Props = $props()
  let midiChannel = $state(0)
  const busyTitle = $derived(busy ? 'Wait for the current amp operation to finish' : undefined)
  const banks = $derived([
    { label: 'A', slots: model.memorySlots.filter((slot) => slot < 5) },
    { label: 'B', slots: model.memorySlots.filter((slot) => slot >= 5) },
  ])
</script>

<section class="sidebar-group amp-channels" aria-labelledby="channel-title">
  <h2 id="channel-title">Amp channels</h2>
  <button
    class="channel-button panel-channel"
    class:chosen={active === 0}
    class:pending={pending === 0}
    aria-busy={pending === 0 || undefined}
    aria-current={active === 0 ? 'true' : undefined}
    aria-disabled={busy}
    title={busyTitle}
    onclick={() => {
      if (!busy) onrecall(0, midiChannel || undefined)
    }}>Panel</button
  >
  <div class="amp-banks">
    {#each banks as bank (bank.label)}
      <div class="channel-bank" role="group" aria-label={`Bank ${bank.label}`}>
        <span class="bank-label" aria-hidden="true">Bank {bank.label}</span>
        {#each bank.slots as slot (slot)}
          <button
            class="channel-button"
            class:chosen={active === slot}
            class:pending={pending === slot}
            aria-busy={pending === slot || undefined}
            aria-label={names[slot] ? `${channels[slot]}: ${names[slot]}` : channels[slot]}
            aria-current={active === slot ? 'true' : undefined}
            aria-disabled={busy}
            title={busyTitle}
            onclick={() => {
              if (!busy) onrecall(slot, midiChannel || undefined)
            }}
          >
            <strong>{memoryChannelLabel(slot)}</strong>
            <span title={names[slot]}>{names[slot] || 'Memory'}</span>
          </button>
        {/each}
      </div>
    {/each}
  </div>
  {#if !model.directRecall}
    <details class="recall-settings">
      <summary>Recall settings</summary>
      <label
        >Send MIDI on
        <select bind:value={midiChannel} disabled={busy}>
          <option value={0}>Amp’s channel</option>
          {#each Array.from({ length: 16 }, (_, index) => index + 1) as channel (channel)}
            <option value={channel}>{channel}</option>
          {/each}
        </select>
      </label>
    </details>
  {/if}
</section>
