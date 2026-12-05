<script lang="ts">
  import KnobControl from './KnobControl.svelte'
  import type { Parameter } from './lib/mkii.ts'

  interface Props {
    fields: Parameter[]
    valueFor: (field: Parameter) => number
    disabled: boolean
    queuedOffset?: number
    onupdate: (offset: number, value: number) => void
  }

  let { fields, valueFor, disabled, queuedOffset, onupdate }: Props = $props()
  const selects = $derived(fields.filter((field) => field.options))
  const knobs = $derived(fields.filter((field) => !field.options))
</script>

{#if selects.length}
  <div class="parameter-selects">
    {#each selects as field (field.offset)}
      {@const value = valueFor(field)}
      {@const choices = field.options ?? []}
      {@const groups = [...new Set(choices.flatMap((choice) => choice.group ? [choice.group] : []))]}
      <label class="type-select">
        <span>{field.label}</span>
        <select {value} disabled={disabled && queuedOffset !== field.offset}
          onchange={(event) => onupdate(field.offset, Number(event.currentTarget.value))}>
          {#if !choices.some((option) => option.value === value)}
            <option value={value} disabled>Value {value}</option>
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
    {/each}
  </div>
{/if}
{#if knobs.length}
  <div class="control-grid">
    {#each knobs as field (field.offset)}
      <KnobControl label={field.label} min={field.min} max={field.max} step={field.step} unit={field.unit}
        value={Math.max(field.min, Math.min(field.max, valueFor(field)))} {disabled}
        onupdate={(value) => onupdate(field.offset, value)} />
    {/each}
  </div>
{/if}
