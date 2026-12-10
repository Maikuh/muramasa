<script lang="ts">
  import type { KatanaModel } from './lib/katana-model.ts'
  import { isExperimental } from './lib/katana-model.ts'

  let { model }: { model?: KatanaModel } = $props()
  let checked = $state(false)

  // Ask again each time the surrounding dialog opens.
  function resetOnClose(node: HTMLElement) {
    const dialog = node.closest('dialog')
    const reset = () => {
      checked = false
    }
    dialog?.addEventListener('close', reset)
    return () => dialog?.removeEventListener('close', reset)
  }
</script>

{#if model && isExperimental(model)}
  <label class="experimental-consent" {@attach resetOnClose}>
    <input type="checkbox" name="experimental-consent" required bind:checked />
    <span>
      Support for the {model.name} is experimental. I have a backup of this amp and can restore it if this write goes wrong.
    </span>
  </label>
{/if}
