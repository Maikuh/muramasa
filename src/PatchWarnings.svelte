<script lang="ts">
  import { unsupportedPatchValues } from './lib/patch-check.ts'
  import type { KatanaModel } from './lib/katana-model.ts'
  import type { PatchImage } from './lib/patch-image.ts'

  let { image, model, filled = [] }: { image: PatchImage; model?: KatanaModel; filled?: string[] } = $props()
  const unsupported = $derived(unsupportedPatchValues(image, model))
</script>

{#if unsupported.length}
  <p class="hint warning">
    Values outside the supported range: {unsupported.join(', ')}. The amp may reject or clamp them.
  </p>
{/if}
{#if filled.length}
  <p class="hint warning">Missing from the file and filled with MkII defaults: {filled.join(', ')}.</p>
{/if}
