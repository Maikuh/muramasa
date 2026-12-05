<script lang="ts">
  import { channels } from './lib/katana.ts'

  interface Props {
    active?: number
    names: string[]
    busy: boolean
    onrecall: (slot: number, midiChannel?: number) => void
  }

  let { active, names, busy, onrecall }: Props = $props()
  let midiChannel = $state(0)
  const banks = [
    { label: 'A', slots: [1, 2, 3, 4] },
    { label: 'B', slots: [5, 6, 7, 8] },
  ]
</script>

<section class="sidebar-group amp-channels" aria-labelledby="channel-title">
  <h2 id="channel-title">Amp channels</h2>
  <button class="channel-button panel-channel" class:chosen={active === 0}
    aria-current={active === 0 ? 'true' : undefined} aria-disabled={busy}
    onclick={() => { if (!busy) onrecall(0, midiChannel || undefined) }}>Panel</button>
  <div class="amp-banks">
    {#each banks as bank (bank.label)}
      <div class="channel-bank" role="group" aria-label={`Bank ${bank.label}`}>
        <span class="bank-label" aria-hidden="true">Bank {bank.label}</span>
        {#each bank.slots as slot, index (slot)}
          <button class="channel-button" class:chosen={active === slot}
            aria-label={names[slot] ? `${channels[slot]}: ${names[slot]}` : channels[slot]}
            aria-current={active === slot ? 'true' : undefined} aria-disabled={busy}
            onclick={() => { if (!busy) onrecall(slot, midiChannel || undefined) }}>
            <strong>{bank.label}{index + 1}</strong>
            <span title={names[slot]}>{names[slot] || 'Memory'}</span>
          </button>
        {/each}
      </div>
    {/each}
  </div>
  <details class="recall-settings">
    <summary>Recall settings</summary>
    <label>Send MIDI on
      <select bind:value={midiChannel} disabled={busy}>
        <option value={0}>Amp’s receive channel</option>
        {#each Array.from({ length: 16 }, (_, index) => index + 1) as channel (channel)}
          <option value={channel}>{channel}</option>
        {/each}
      </select>
    </label>
  </details>
</section>
