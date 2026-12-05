<script lang="ts">
  import ChainTile from './ChainTile.svelte'
  import EffectColors from './EffectColors.svelte'
  import ParameterControls from './ParameterControls.svelte'
  import PowerButton from './PowerButton.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import type { Snapshot } from './lib/katana.ts'
  import {
    bypassOffset, cabinetOffsets, canMoveChainBlock, contourBases, delayTimeOffset, effectColorLayout, effectColors,
    hasEffectColors, modelOffset, moveChainBlock, parameterValue, parameters, signalChain,
  } from './lib/mkii.ts'
  import type { BypassBlock, ChainNode, LiveBlock, Parameter } from './lib/mkii.ts'
  import { blocks } from './lib/tones.ts'
  import type { BlockId } from './lib/tones.ts'
  import type { TempoSettings } from './lib/tempo.ts'

  interface Props {
    snapshot: Snapshot
    busy: boolean
    pendingModel?: { block: LiveBlock; value: number }
    draft: Partial<Record<LiveBlock, Record<number, number>>>
    tempo: TempoSettings
    onstage: (block: LiveBlock, offset: number, value: number) => void
    onmodel: (block: LiveBlock, value: number) => void
    onapply: (block: LiveBlock) => void
    ontoggle: (block: BypassBlock) => void
    oncolor: (offset: number, value: number) => void
  }

  const routingNodes = {
    eq: { label: 'EQ 1', short: 'EQ 1', symbol: '≡' },
    pedal: { label: 'Pedal FX', short: 'Pedal FX', symbol: '∠' },
    loop: { label: 'Effects loop', short: 'Loop', symbol: '↻' },
  }

  let { snapshot, busy, pendingModel, draft, tempo = $bindable(), onstage, onmodel, onapply, ontoggle, oncolor }: Props = $props()
  let selected = $state<BlockId | 'ns' | 'routing' | 'cabinet'>('amp')
  let routingNode = $state<keyof typeof routingNodes>()
  let dragged = $state<BlockId>()
  const routing = $derived(Array.from(snapshot.patch.routing, (value, index) => draft.routing?.[index] ?? value))
  const chain = $derived(signalChain(routing))
  const fields = $derived(parameters(selected, snapshot.patch[selected]))
  const inspectedBlock = $derived(
    selected === 'routing' ? routingNode : selected === 'amp' || selected === 'cabinet' ? undefined : selected,
  )
  const inspectorTitle = $derived(selected === 'ns' ? 'Noise suppressor'
    : selected === 'routing' ? (routingNode ? routingNodes[routingNode].label : 'Routing')
    : selected === 'cabinet' ? 'Cabinet and contour' : blocks[selected].label)
  const contourBase = $derived(contourBases[
    draft.cabinet?.[cabinetOffsets.contourPreset] ?? snapshot.patch.cabinet[cabinetOffsets.contourPreset]
  ])
  const visibleFields = $derived(selected === 'cabinet'
    ? [cabinetOffsets.resonance, cabinetOffsets.contourSwitch, cabinetOffsets.contourPreset, contourBase, contourBase + 1]
      .flatMap((offset) => fields.filter((field) => field.offset === offset))
    : inspectedBlock && selected !== 'routing' ? fields.filter((field) => field.offset !== bypassOffset) : fields)
  const typeOffset = $derived(modelOffset(selected))
  const pending = $derived(fields.some((field) => field.offset !== typeOffset
    && valueFor(field) !== parameterValue(snapshot.patch[selected], field)))
  const routingPending = $derived(routing.some((value, index) => snapshot.patch.routing[index] !== value))
  const cabinetPending = $derived(Object.entries(draft.cabinet ?? {}).some(
    ([offset, value]) => parameters('cabinet', snapshot.patch.cabinet).some(
      (field) => field.offset === Number(offset) && value !== parameterValue(snapshot.patch.cabinet, field),
    ),
  ))
  const delay = $derived(selected === 'delay1' || selected === 'delay2' ? selected : undefined)

  function valueFor(field: Parameter) {
    if (pendingModel?.block === selected && field.offset === typeOffset) return pendingModel.value
    return draft[selected]?.[field.offset] ?? parameterValue(snapshot.patch[selected], field)
  }

  function isRouting(node: ChainNode): node is keyof typeof routingNodes {
    return node === 'eq' || node === 'pedal' || node === 'loop'
  }

  function describe(id: ChainNode) {
    const bytes = snapshot.patch[id]
    const enabled = bytes[bypassOffset] === 1
    if (isRouting(id)) return { ...routingNodes[id], ...effectState(enabled, 'On') }
    if (id === 'ns') {
      return { label: 'Noise suppressor', short: 'NS', symbol: '⊣', ...effectState(enabled, 'Noise gate') }
    }
    const field = parameters(id, bytes)[id === 'amp' ? 0 : 1]
    const type = parameterValue(bytes, field)
    const name = field.options?.find((item) => item.value === type)?.label ?? `Type ${type}`
    const short = id === 'amp' ? 'Amp' : id === 'mod' ? 'Mod' : blocks[id].label
    return { label: blocks[id].label, short, symbol: blocks[id].symbol, ...effectState(id === 'amp' || enabled, name) }
  }

  function effectState(enabled: boolean, name: string) {
    return { enabled, state: enabled ? name : 'Bypassed' }
  }

  function choose(node: ChainNode) {
    routingNode = isRouting(node) ? node : undefined
    selected = isRouting(node) ? 'routing' : node
  }

  function startDrag(event: DragEvent, node: ChainNode) {
    if (!canMoveChainBlock(routing, node) || busy || !event.dataTransfer) {
      event.preventDefault()
      return
    }
    dragged = node
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', node)
  }

  function drop(event: DragEvent, node: ChainNode) {
    event.preventDefault()
    if (busy) return
    const pattern = dragged && moveChainBlock(routing, dragged, node)
    if (pattern !== undefined) {
      chooseRouting()
      onstage('routing', 0, pattern)
    }
    dragged = undefined
  }

  function chooseRouting() {
    selected = 'routing'
    routingNode = undefined
  }
</script>

<section class="chain-section" aria-labelledby="live-chain-title">
  <div class="section-heading">
    <h2 id="live-chain-title">Signal chain</h2>
    <div class="chain-actions">
      <span class="drag-help" id="drag-help"><span aria-hidden="true">⠿</span> Drag marked blocks</span>
      <button class="button" class:current={selected === 'routing'} aria-pressed={selected === 'routing'}
        onclick={chooseRouting}>Edit routing{#if routingPending}<span class="staged-dot" aria-label="Edits staged"></span>{/if}</button>
      <button class="button" class:current={selected === 'cabinet'} aria-pressed={selected === 'cabinet'}
        onclick={() => { selected = 'cabinet'; routingNode = undefined }}>
        Cabinet{#if cabinetPending}<span class="staged-dot" aria-label="Edits staged"></span>{/if}
      </button>
    </div>
  </div>
  {#if chain.length}
    <ol class="chain live-chain" class:reordering={!!dragged} role="list">
      {#each chain as node (node)}
        {@const item = describe(node)}
        <ChainTile {...item} selected={selected === node || routingNode === node} {busy}
          color={hasEffectColors(node) ? effectColors[snapshot.patch.colors[effectColorLayout[node].selector]] : undefined}
          onselect={() => choose(node)} ontoggle={node === 'amp' ? undefined : () => ontoggle(node)}
          drag={{
            movable: canMoveChainBlock(routing, node),
            active: dragged === node,
            target: !!dragged && !busy && moveChainBlock(routing, dragged, node) !== undefined,
            start: (event) => startDrag(event, node),
            drop: (event) => drop(event, node),
            end: () => { dragged = undefined },
          }} />
      {/each}
    </ol>
  {:else}
    <p class="page-meta">The amp reported an unrecognized chain pattern. Choose a pattern in Edit routing.</p>
  {/if}
</section>

<section class="inspector" aria-labelledby="usb-title">
  <div class="inspector-head">
    <div>
      <p class="eyebrow">Temporary patch</p>
      <h2 id="usb-title">{inspectorTitle}</h2>
    </div>
    <div class="inspector-actions">
      {#if inspectedBlock}
        {@const block = inspectedBlock}
        <PowerButton label={inspectorTitle} enabled={snapshot.patch[block][bypassOffset] === 1} {busy}
          ontoggle={() => ontoggle(block)} />
      {/if}
      <button class="button primary" onclick={() => onapply(selected)} disabled={busy || !pending}>Apply edits</button>
    </div>
  </div>
  <div class="inspector-body">
    {#if hasEffectColors(selected)}
      <EffectColors block={selected} values={snapshot.patch.colors} {busy} onchange={oncolor} />
    {/if}
    <ParameterControls fields={visibleFields} {valueFor} disabled={busy}
      queuedOffset={pendingModel?.block === selected ? typeOffset : undefined}
      onupdate={(offset, value) => {
        if (offset === typeOffset) onmodel(selected, value)
        else onstage(selected, offset, value)
      }} />
  </div>
  {#if delay}
    {@const target = delay}
    <TempoPanel delay={target} live={true} bind:bpm={tempo.bpm} bind:division={tempo.divisions[target]}
      disabled={busy} onuse={(time) => onstage(target, delayTimeOffset, time)} />
  {/if}
</section>
