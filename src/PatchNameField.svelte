<script lang="ts">
  let { value = $bindable() }: { value: string } = $props()
  const id = $props.id()
</script>

<label class="type-select">
  <span>Patch name</span>
  <input
    name="patch-name"
    type="text"
    bind:value
    maxlength="16"
    required
    pattern={'[ -~]*[!-~][ -~]*'}
    aria-describedby={`${id}-hint`}
  />
</label>
<p class="hint" id={`${id}-hint`}>Use up to 16 printable ASCII characters.</p>
