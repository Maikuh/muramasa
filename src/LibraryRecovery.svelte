<script lang="ts">
  import Dialog from './Dialog.svelte'
  import { download } from './lib/download.ts'

  let {
    raw,
    invalid,
    label,
    filename,
    onrecover,
  }: {
    raw: string | null | undefined
    invalid: number
    label: string
    filename: string
    onrecover: () => Promise<void>
  } = $props()
  let dialog: Dialog

  function recover() {
    dialog.close()
    void onrecover()
  }
</script>

{#if raw === undefined}
  <p class="hint warning" role="status">Browser storage is unavailable for {label}.</p>
{:else if invalid && raw !== null}
  <p class="hint warning" role="status">
    {label} contains unreadable data. Download the original before keeping only the readable entries.
  </p>
  <div class="page-actions">
    <button class="button" type="button" onclick={() => download(raw!, filename)}>Download original data</button>
    <button class="button" type="button" onclick={() => void dialog.show()}>Keep readable entries</button>
  </div>
{/if}

<Dialog bind:this={dialog} title="Keep readable entries" confirm="Keep readable entries" danger onconfirm={recover}>
  <p class="hint">
    Replace the saved {label} with only the readable entries? Download the original first if you may need it.
  </p>
</Dialog>
