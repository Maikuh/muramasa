<script lang="ts">
  import { download } from './lib/download.ts'

  let { raw, invalid, label, filename, onrecover }: {
    raw: string | null | undefined
    invalid: number
    label: string
    filename: string
    onrecover: () => Promise<void>
  } = $props()
</script>

{#if raw === undefined}
  <p class="hint" role="status">Browser storage is unavailable for {label}.</p>
{:else if invalid && raw !== null}
  <p class="hint" role="status">{label} contains unreadable data. Download the original before keeping only the readable entries.</p>
  <div class="page-actions">
    <button class="button" type="button" onclick={() => download(raw!, filename)}>Download original data</button>
    <button class="button" type="button" onclick={() => {
      if (window.confirm(`Replace the saved ${label} with only the readable entries?`)) void onrecover()
    }}>Keep readable entries</button>
  </div>
{/if}
