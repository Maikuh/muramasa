<script lang="ts">
  import type { KatanaModel } from './lib/katana-model.ts'
  import { effectColors, effectColorLayout, layerOffset, modelParameters } from './lib/mkii.ts'
  import type { ColorBlock } from './lib/mkii.ts'
  import { keyboardSafeSelect } from './lib/keyboard-safe-select.ts'

  interface Props {
    model: KatanaModel
    block: ColorBlock
    values: Uint8Array
    busy: boolean
    onchange: (offset: number, value: number) => void
  }

  let { model, block, values, busy, onchange }: Props = $props()
  const layout = $derived(effectColorLayout[block])
  const active = $derived(values[layout.selector])
  const layered = $derived(block === 'delay2' || block === 'reverb')
  // The model's own fields leave out effect types and layers the connected amp lacks.
  const fields = $derived(modelParameters(model, 'colors', values))
  const fieldAt = (offset: number) => fields.find((field) => field.offset === offset)
</script>

<div class="effect-colors">
  <div class="color-switches" role="group" aria-label="Effect color">
    {#each effectColors as color, index (color)}
      {@const assigned = fieldAt(layout.assignment + index)?.options?.find(
        ({ value }) => value === values[layout.assignment + index],
      )}
      <button
        class="button color-switch"
        class:current={active === index}
        type="button"
        aria-pressed={active === index}
        disabled={busy}
        title={assigned?.label}
        onclick={() => {
          if (active !== index) onchange(layout.selector, index)
        }}
      >
        <span class="effect-color-dot" data-color={color} aria-hidden="true"></span>{color}
      </button>
    {/each}
  </div>
  <details class="color-config">
    <summary>Configure colors</summary>
    {#if layered}<p>Delay 2 and Reverb share the Reverb color switch.</p>{/if}
    <div class="color-assignments">
      {#each effectColors as color, index (color)}
        {@const offset = layout.assignment + index}
        {@const current = values[offset]}
        {@const models = fieldAt(offset)?.options}
        {@const layer = layerOffset + index}
        {@const layers = layered ? fieldAt(layer)?.options : undefined}
        <div class="color-assignment">
          {#if models}
            <label class="type-select">
              <span>{color} model</span>
              <select
                value={current}
                disabled={busy}
                {...keyboardSafeSelect((value) => onchange(offset, Number(value)))}
              >
                {#if !models.some(({ value }) => value === current)}
                  <option value={current} disabled>Type {current}</option>
                {/if}
                {#each models as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
              </select>
            </label>
          {/if}
          {#if layers}
            <label class="type-select">
              <span>{color} layer</span>
              <select
                value={values[layer]}
                disabled={busy}
                {...keyboardSafeSelect((value) => onchange(layer, Number(value)))}
              >
                {#each layers as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            </label>
          {/if}
        </div>
      {/each}
    </div>
  </details>
</div>
