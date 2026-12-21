<script lang="ts">
  import PowerButton from './PowerButton.svelte'

  interface Props {
    label: string
    short?: string
    symbol: string
    state: string
    enabled?: boolean
    color?: string
    selected: boolean
    busy?: boolean
    onselect: () => void
    ontoggle?: () => void
    drag?: {
      movable: boolean
      active: boolean
      target: boolean
      start: (event: DragEvent) => void
      drop: (event: DragEvent) => void
      end: () => void
    }
  }

  let {
    label,
    short = label,
    symbol,
    state,
    enabled,
    color,
    selected,
    busy = false,
    onselect,
    ontoggle,
    drag,
  }: Props = $props()
</script>

<li class:has-toggle={!!ontoggle}>
  <button
    class="chain-tile"
    class:current={selected}
    class:bypassed={enabled === false}
    class:drop-target={drag?.target}
    class:dragging={drag?.active}
    type="button"
    aria-label={[label, state, ...(enabled && color ? [color] : [])].join(', ')}
    aria-current={selected ? 'true' : undefined}
    aria-describedby={drag?.movable ? 'drag-help' : undefined}
    draggable={!!drag?.movable && !busy}
    onclick={onselect}
    ondragstart={drag?.start}
    ondragover={(event) => {
      if (drag?.target) event.preventDefault()
    }}
    ondrop={drag?.drop}
    ondragend={drag?.end}
  >
    <span class="chain-top" aria-hidden="true">
      <span class="chain-symbol">{symbol}</span>
      {#if drag?.movable}<span class="drag-grip">⠿</span>{/if}
      {#if enabled !== undefined}<span class="chain-led" class:enabled data-color={enabled ? color : undefined}
        ></span>{/if}
    </span>
    <span class="chain-label">{short}</span>
    <span class="chain-value">{state}</span>
  </button>
  {#if ontoggle && enabled !== undefined}
    <PowerButton compact {label} {enabled} {busy} {ontoggle} />
  {/if}
</li>
