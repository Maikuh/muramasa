<script lang="ts">
  import type { Alert } from './lib/notices.svelte.ts'

  interface Props {
    alerts: Alert[]
    action: (alert: Alert) => { label: string; disabled: boolean; run: () => void } | undefined
    ondismiss: (alert: Alert) => void
  }

  let { alerts, action, ondismiss }: Props = $props()
</script>

{#each alerts as alert (alert)}
  {@const recovery = action(alert)}
  <div class="alert" class:error={alert.kind === 'error'}>
    <span class="notice-icon" aria-hidden="true">!</span>
    <p role="alert">{alert.message}</p>
    {#if recovery}
      <button class="button" type="button" disabled={recovery.disabled} onclick={recovery.run}>{recovery.label}</button>
    {/if}
    <button class="notice-dismiss" type="button" aria-label="Dismiss message" onclick={() => ondismiss(alert)}>
      ×
    </button>
  </div>
{/each}
