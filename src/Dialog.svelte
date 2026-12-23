<script lang="ts">
  import { tick } from 'svelte'
  import type { Snippet } from 'svelte'

  interface Props {
    title: string
    children: Snippet
    class?: string
    /** Label of the button that closes the dialog, or `false` to leave it out. */
    cancel?: string | false
    /** Label of the submit button. Leave it out for dialogs that only inform. */
    confirm?: string
    confirmDisabled?: boolean
    danger?: boolean
    /** Runs on submit. The dialog stays open until the caller closes it. */
    onconfirm?: () => void
    onclose?: (returnValue: string) => void
  }

  let {
    title,
    children,
    class: className,
    cancel = 'Cancel',
    confirm,
    confirmDisabled = false,
    danger = false,
    onconfirm,
    onclose,
  }: Props = $props()
  const id = $props.id()
  let dialog: HTMLDialogElement
  let cancelButton = $state<HTMLButtonElement>()

  export async function show({ focusCancel = false } = {}) {
    // Render the new content first, or a field that gets replaced takes the initial focus with it.
    await tick()
    dialog.showModal()
    if (focusCancel) cancelButton?.focus()
    // Focusing a button below long content scrolls past what the user should review.
    dialog.scrollTop = 0
  }

  export function close(returnValue?: string) {
    dialog.close(returnValue)
  }

  export function isOpen() {
    return dialog.open
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    onconfirm?.()
  }
</script>

<dialog
  bind:this={dialog}
  class={className}
  aria-labelledby={`${id}-title`}
  onclose={(event) => onclose?.(event.currentTarget.returnValue)}
>
  <h2 id={`${id}-title`}>{title}</h2>
  <form onsubmit={submit}>
    {@render children()}
    <div class="page-actions">
      {#if cancel}
        <button class="button" type="button" bind:this={cancelButton} onclick={() => close()}>{cancel}</button>
      {/if}
      {#if confirm}
        <button class={['button', danger ? 'danger' : 'primary']} type="submit" disabled={confirmDisabled}>
          {confirm}
        </button>
      {/if}
    </div>
  </form>
</dialog>
