<script lang="ts">
  interface Props {
    message: string
    /** Runs when the toast expires. */
    onexpire: () => void
    /** Runs when the user closes the toast. */
    ondismiss: () => void
  }

  let { message, onexpire, ondismiss }: Props = $props()
  const duration = 5000
  let hovered = $state(false)
  let focused = $state(false)

  $effect(() => {
    if (hovered || focused) return
    const timer = window.setTimeout(() => onexpire(), duration)
    return () => window.clearTimeout(timer)
  })
</script>

<div
  class="toast"
  role="group"
  onpointerenter={() => (hovered = true)}
  onpointerleave={() => (hovered = false)}
  onfocusin={() => (focused = true)}
  onfocusout={() => (focused = false)}
>
  <span class="notice-icon" aria-hidden="true">✓</span>
  <p>{message}</p>
  <button class="notice-dismiss" type="button" aria-label="Dismiss notification" onclick={ondismiss}>×</button>
</div>
