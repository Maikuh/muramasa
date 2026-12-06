<script lang="ts">
  interface Action {
    value: string
    label: string
    group?: string
  }

  interface Props {
    label: string
    placeholder: string
    actions: Action[]
    disabled?: boolean
    onapply: (value: string) => void
  }

  // Actions run from a button, not on change: arrow keys on a closed select fire change in some browsers.
  let { label, placeholder, actions, disabled = false, onapply }: Props = $props()
  let choice = $state('')
  const id = $props.id()
  // Consecutive actions with the same group share one optgroup, in the order given.
  const sections = $derived(
    actions.reduce<{ group?: string; actions: Action[] }[]>((list, action) => {
      const last = list.at(-1)
      if (last && last.group === action.group) last.actions.push(action)
      else list.push({ group: action.group, actions: [action] })
      return list
    }, []),
  )

  $effect(() => {
    if (choice && !actions.some(({ value }) => value === choice)) choice = ''
  })

  function apply() {
    const value = choice
    choice = ''
    if (value) onapply(value)
  }
</script>

<div class="action-picker">
  <label class="type-select" for={id}>
    <span>{label}</span>
    <select {id} bind:value={choice} {disabled}>
      <option value="">{placeholder}</option>
      {#each sections as section, index (index)}
        {#if section.group}
          <optgroup label={section.group}>
            {#each section.actions as action (action.value)}<option value={action.value}>{action.label}</option>{/each}
          </optgroup>
        {:else}
          {#each section.actions as action (action.value)}<option value={action.value}>{action.label}</option>{/each}
        {/if}
      {/each}
    </select>
  </label>
  <button class="button" type="button" disabled={disabled || !choice} onclick={apply}>Apply</button>
</div>
