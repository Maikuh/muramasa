<script lang="ts">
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
  let dialog: HTMLDialogElement
  const id = $props.id()

  function recover(event: SubmitEvent) {
    event.preventDefault()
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
    <button class="button" type="button" onclick={() => dialog.showModal()}>Keep readable entries</button>
  </div>
{/if}

<dialog bind:this={dialog} aria-labelledby={`${id}-title`}>
  <form onsubmit={recover}>
    <h2 id={`${id}-title`}>Keep readable entries</h2>
    <p class="hint">
      Replace the saved {label} with only the readable entries? Download the original first if you may need it.
    </p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => dialog.close()}>Cancel</button>
      <button class="button danger" type="submit">Keep readable entries</button>
    </div>
  </form>
</dialog>
