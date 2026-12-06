<script lang="ts">
  import { effectColors, effectColorLayout, layerOffset, layerOptions } from './lib/mkii.ts'
  import type { ColorBlock } from './lib/mkii.ts'
  import { keyboardSafeSelect } from './lib/keyboard-safe-select.ts'

  interface Props {
    block: ColorBlock
    values: Uint8Array
    busy: boolean
    onchange: (offset: number, value: number) => void
  }

  let { block, values, busy, onchange }: Props = $props()
  const layout = $derived(effectColorLayout[block])
  const active = $derived(values[layout.selector])
  const layered = $derived(block === 'delay2' || block === 'reverb')
</script>

<div class="effect-colors">
  <div class="color-switches" role="group" aria-label="Effect color">
    {#each effectColors as color, index (color)}
      {@const model = layout.models.find(({ value }) => value === values[layout.assignment + index])}
      <button
        class="button color-switch"
        class:current={active === index}
        type="button"
        aria-pressed={active === index}
        disabled={busy}
        title={model?.label}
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
        <div class="color-assignment">
          <label class="type-select">
            <span>{color} model</span>
            <select
              value={current}
              disabled={busy}
              {...keyboardSafeSelect((select) => onchange(offset, Number(select.value)))}
            >
              {#if !layout.models.some(({ value }) => value === current)}
                <option value={current} disabled>Type {current}</option>
              {/if}
              {#each layout.models as model (model.value)}<option value={model.value}>{model.label}</option>{/each}
            </select>
          </label>
          {#if layered}
            {@const layer = layerOffset + index}
            <label class="type-select">
              <span>{color} layer</span>
              <select
                value={values[layer]}
                disabled={busy}
                {...keyboardSafeSelect((select) => onchange(layer, Number(select.value)))}
              >
                {#each layerOptions as option (option.value)}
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
