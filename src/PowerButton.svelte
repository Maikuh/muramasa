<script lang="ts">
  interface Props {
    label: string
    enabled: boolean
    busy?: boolean
    compact?: boolean
    ontoggle: () => void
  }

  let { label, enabled, busy = false, compact = false, ontoggle }: Props = $props()
</script>

<button
  class="power-button"
  class:chain-toggle={compact}
  class:inspector-power={!compact}
  type="button"
  aria-label={`${label} enabled`}
  aria-pressed={enabled}
  aria-disabled={busy}
  title={`${enabled ? 'Bypass' : 'Enable'} ${label}`}
  onclick={() => {
    if (!busy) ontoggle()
  }}
>
  <span class="power-icon" aria-hidden="true"></span>
</button>
