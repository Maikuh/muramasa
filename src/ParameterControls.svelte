<script lang="ts">
  import KnobControl from './KnobControl.svelte'
  import { keyboardSafeSelect } from './lib/keyboard-safe-select.ts'
  import type { Parameter } from './lib/mkii.ts'

  interface Props {
    fields: Parameter[]
    valueFor: (field: Parameter) => number
    disabled: boolean
    onupdate: (offset: number, value: number) => void
  }

  let { fields, valueFor, disabled, onupdate }: Props = $props()
  const id = $props.id()
  const selects = $derived(fields.filter((field) => field.options))
  const knobs = $derived(fields.filter((field) => !field.options))
</script>

{#if selects.length}
  <div class="parameter-selects">
    {#each selects as field (field.offset)}
      {@const value = valueFor(field)}
      {@const choices = field.options ?? []}
      {@const groups = [...new Set(choices.flatMap((choice) => (choice.group ? [choice.group] : [])))]}
      {@const handlers = keyboardSafeSelect((value) => onupdate(field.offset, Number(value)))}
      {@const hintId = field.hint ? `${id}-${field.offset}-hint` : undefined}
      <div>
        <label class="type-select">
          <span>{field.label}</span>
          <select {value} {disabled} aria-describedby={hintId} {...handlers}>
            {#if !choices.some((option) => option.value === value)}
              <option {value} disabled>Value {value}</option>
            {/if}
            {#each choices.filter((option) => !option.group) as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
            {#each groups as group (group)}
              <optgroup label={group}>
                {#each choices.filter((option) => option.group === group) as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </optgroup>
            {/each}
          </select>
        </label>
        {#if field.hint}<small class="control-hint" id={hintId}>{field.hint}</small>{/if}
      </div>
    {/each}
  </div>
{/if}
{#if knobs.length}
  <div class="control-grid">
    {#each knobs as field (field.offset)}
      <KnobControl
        label={field.label}
        min={field.min}
        max={field.max}
        step={field.step}
        unit={field.unit}
        hint={field.hint}
        readout={field.readout}
        value={Math.max(field.min, Math.min(field.max, valueFor(field)))}
        {disabled}
        onupdate={(value) => onupdate(field.offset, value)}
      />
    {/each}
  </div>
{/if}
