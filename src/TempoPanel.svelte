<script lang="ts">
  import { delayFor, divisions, MAX_BPM, MAX_DELAY, MIN_BPM, tapTempo } from './lib/tempo.ts'
  import type { DelayId } from './lib/tones.ts'

  interface Props {
    delay: DelayId
    live: boolean
    available?: boolean
    disabled?: boolean
    bpm: number | undefined
    division: number
    onuse: (time: number) => void
  }

  let { delay, live, available = true, disabled = false, bpm = $bindable(), division = $bindable(), onuse }: Props = $props()
  let lastTap = 0
  let intervals: number[] = []
  const valid = $derived(bpm !== undefined && bpm >= MIN_BPM && bpm <= MAX_BPM && Number.isInteger(bpm))
  const time = $derived(valid ? delayFor(bpm!, division) : undefined)
  const delayName = $derived(delay === 'delay1' ? 'Delay 1' : 'Delay 2')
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

<section class="tempo-panel" aria-labelledby={`${id}-heading`}>
  <h3 id={`${id}-heading`}>Delay tempo</h3>
  <div class="tempo-body">
    <div class="tempo-input">
      <label for={id}>BPM</label>
      <div class="bpm-row">
        <input id={id} type="number" min={MIN_BPM} max={MAX_BPM} step="1" bind:value={bpm} aria-invalid={!valid} />
        <button class="button" onclick={tap}>Tap tempo</button>
      </div>
    </div>
    <div class="division-row">
      <label for={`${id}-division`}>{delayName} division</label>
      <select id={`${id}-division`} bind:value={division}>
        {#each divisions as item (item.multiplier)}
          <option value={item.multiplier}>{item.label}</option>
        {/each}
      </select>
    </div>
    <div class="tempo-action">
      <span class="tempo-result">{time ?? '—'} <small>ms</small></span>
      <button class="button" disabled={time === undefined || time > MAX_DELAY || !available || disabled}
        aria-label={`${live ? 'Stage time' : 'Use time'} for ${delayName}`}
        onclick={() => time !== undefined && onuse(time)}>{live ? 'Stage time' : 'Use time'}</button>
    </div>
  </div>
  {#if !valid}
    <small class="hint">Enter a whole number from {MIN_BPM} to {MAX_BPM}.</small>
  {:else if time !== undefined && time > MAX_DELAY}
    <small class="hint">Exceeds the {MAX_DELAY} ms delay limit.</small>
  {:else if !available}
    <small class="hint">Select Digital to use tempo on this delay.</small>
  {/if}
</section>
