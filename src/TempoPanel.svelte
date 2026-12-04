<script lang="ts">
  import { delayFor, divisions, MAX_BPM, MAX_DELAY, MIN_BPM, tapTempo } from './lib/tempo.ts'
  import type { DelayId } from './lib/tones.ts'

  interface Props {
    live: boolean
    available: Record<DelayId, boolean>
    onchange: (target: DelayId, time: number) => void
  }

  let { live, available, onchange }: Props = $props()
  let bpm = $state<number | undefined>(120)
  let targets: DelayId[] = ['delay1', 'delay2']
  let division = $state<Record<DelayId, number>>({ delay1: 1, delay2: 0.75 })
  let lastTap = 0
  let intervals: number[] = []
  const valid = $derived(bpm !== undefined && bpm >= MIN_BPM && bpm <= MAX_BPM && Number.isInteger(bpm))
  const id = $props.id()

  function tap() {
    const now = performance.now()
    const interval = now - lastTap
    if (!lastTap || interval > 60_000 / MIN_BPM) intervals = []
    else if (interval >= 60_000 / MAX_BPM) {
      intervals = [...intervals.slice(-3), interval]
      bpm = tapTempo(intervals) ?? bpm
    } else return
    lastTap = now
  }
</script>

<aside class="tempo-panel" aria-labelledby={`${id}-heading`}>
  <div class="tempo-heading">
    <h2 id={`${id}-heading`}>Delay tempo</h2>
  </div>
  <div class="tempo-body">
    <div class="tempo-input">
      <label for={id}>BPM</label>
      <div class="bpm-row">
        <input id={id} type="number" min={MIN_BPM} max={MAX_BPM} step="1" bind:value={bpm} aria-invalid={!valid} />
        <button class="button" onclick={tap}>Tap tempo</button>
      </div>
      {#if !valid}<small class="hint">Enter a whole number from {MIN_BPM} to {MAX_BPM}.</small>{/if}
    </div>
    {#each targets as target, index (target)}
      {@const time = valid ? delayFor(bpm!, division[target]) : undefined}
      <div class="division-row">
        <label for={`${id}-${target}`}>Delay {index + 1} division</label>
        <div class="division-value">
          <select id={`${id}-${target}`} bind:value={division[target]}>
            {#each divisions as item (item.multiplier)}
              <option value={item.multiplier}>{item.label}</option>
            {/each}
          </select>
          <span class="tempo-result">{time ?? '—'} <small>ms</small></span>
        </div>
        {#if time !== undefined && time > MAX_DELAY}
          <small class="hint">Exceeds the {MAX_DELAY} ms delay limit.</small>
        {/if}
        <button
          class="button tempo-use"
          disabled={time === undefined || time > MAX_DELAY || !available[target]}
          aria-label={`${live ? 'Stage time' : 'Use time'} for Delay ${index + 1}`}
          onclick={() => time !== undefined && onchange(target, time)}
        >{live ? 'Stage time' : 'Use time'}</button>
      </div>
    {/each}
  </div>
</aside>
