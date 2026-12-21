<script lang="ts">
  export interface MenuItem {
    label: string
    onselect: () => void
    disabled?: boolean
    danger?: boolean
    group?: string
  }

  interface Props {
    label: string
    /** Accessible name when the visible label is only a symbol. */
    name?: string
    items: MenuItem[]
    disabled?: boolean
    class?: string
  }

  let { label, name, items, disabled = false, class: className = '' }: Props = $props()
  const id = $props.id()
  let trigger: HTMLButtonElement
  let menu: HTMLDivElement
  let expanded = $state(false)
  let enterOnOpen = false
  // Consecutive items with the same group share one labelled section, in the order given.
  const sections = $derived(
    items.reduce<{ group?: string; items: MenuItem[] }[]>((list, item) => {
      const last = list.at(-1)
      if (last && last.group === item.group) last.items.push(item)
      else list.push({ group: item.group, items: [item] })
      return list
    }, []),
  )

  function enabledItems() {
    return [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
  }

  function focusItem(index: number) {
    const list = enabledItems()
    if (list.length) list[(index + list.length) % list.length].focus({ preventScroll: true })
  }

  // Anchor positioning is newer than popover; place the menu from script where it is missing.
  function place() {
    if (CSS.supports('position-area: block-end')) return
    const anchor = trigger.getBoundingClientRect()
    const width = menu.offsetWidth
    const height = menu.offsetHeight
    const below = anchor.bottom + 4 + height <= innerHeight || anchor.top - 4 - height < 0
    const left = Math.min(Math.max(8, anchor.right - width), innerWidth - width - 8)
    menu.style.left = `${Math.max(8, left)}px`
    menu.style.top = `${below ? anchor.bottom + 4 : anchor.top - 4 - height}px`
  }

  function toggled(event: ToggleEvent) {
    expanded = event.newState === 'open'
    if (!expanded) return
    place()
    if (enterOnOpen) focusItem(0)
    enterOnOpen = false
  }

  function triggerKey(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') enterOnOpen = true
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (expanded) focusItem(event.key === 'ArrowDown' ? 0 : -1)
    else {
      enterOnOpen = true
      menu.showPopover()
    }
  }

  function menuKey(event: KeyboardEvent) {
    const list = enabledItems()
    const current = list.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Tab') menu.hidePopover()
    else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      if (event.key === 'Home') focusItem(0)
      else if (event.key === 'End') focusItem(-1)
      else focusItem(current + (event.key === 'ArrowUp' ? -1 : 1))
    }
  }

  function close() {
    trigger.focus({ focusVisible: false } as FocusOptions)
    menu.hidePopover()
  }

  function choose(item: MenuItem) {
    if (item.disabled) return
    close()
    item.onselect()
  }
</script>

<button
  bind:this={trigger}
  id={`${id}-trigger`}
  class={`button menu-trigger ${className}`}
  type="button"
  aria-label={name}
  aria-haspopup="menu"
  aria-expanded={expanded}
  popovertarget={`${id}-menu`}
  {disabled}
  onkeydown={triggerKey}
  onpointerdown={() => {
    enterOnOpen = false
  }}
>
  {label}
</button>
<div bind:this={menu} id={`${id}-menu`} class="menu" popover="auto" ontoggle={toggled}>
  <div role="menu" tabindex="-1" aria-labelledby={`${id}-trigger`} onkeydown={menuKey}>
    {#each sections as section, index (index)}
      {#if index > 0}<hr aria-hidden="true" />{/if}
      {#if section.group}
        <div role="group" aria-labelledby={`${id}-group-${index}`}>
          <span class="menu-group-label" id={`${id}-group-${index}`}>{section.group}</span>
          {#each section.items as item, itemIndex (itemIndex)}
            <button
              type="button"
              role="menuitem"
              class:danger={item.danger}
              disabled={item.disabled}
              onpointermove={(event) => event.currentTarget.focus({ preventScroll: true })}
              onclick={() => choose(item)}
            >
              {item.label}
            </button>
          {/each}
        </div>
      {:else}
        {#each section.items as item, itemIndex (itemIndex)}
          <button
            type="button"
            role="menuitem"
            class:danger={item.danger}
            disabled={item.disabled}
            onpointermove={(event) => event.currentTarget.focus({ preventScroll: true })}
            onclick={() => choose(item)}
          >
            {item.label}
          </button>
        {/each}
      {/if}
    {/each}
  </div>
</div>
