<script lang="ts">
  import { unsupportedPatchValues } from './lib/patch-check.ts'
  import type { PatchImage } from './lib/patch-image.ts'

  let { image, filled = [] }: { image: PatchImage; filled?: string[] } = $props()
  const unsupported = $derived(unsupportedPatchValues(image))
</script>

{#if unsupported.length}
  <p class="hint warning">
    Values outside the supported range: {unsupported.join(', ')}. The amp may reject or clamp them.
  </p>
{/if}
{#if filled.length}
  <p class="hint warning">Missing from the file and filled with MkII defaults: {filled.join(', ')}.</p>
{/if}
