<script lang="ts">
  import ParameterControls from './ParameterControls.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import type { Snapshot } from './lib/katana.ts'
  import {
    cabinetOffsets, canMoveChainBlock, contourBases,
    modelOffset, moveChainBlock, parameterValue, parameters, signalChain,
  } from './lib/mkii.ts'
  import type { ChainNode, LiveBlock, Parameter } from './lib/mkii.ts'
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
  }

  let { snapshot, busy, pendingModel, draft, tempo = $bindable(), onstage, onmodel, onapply }: Props = $props()
  let selected = $state<LiveBlock>('amp')
  let routingNode = $state<ChainNode>()
  let dragged = $state<BlockId>()
  const routing = $derived(Array.from(snapshot.patch.routing, (value, index) => draft.routing?.[index] ?? value))
  const chain = $derived(signalChain(routing))
  const fields = $derived(parameters(selected, snapshot.patch[selected]))
  const contourBase = $derived(contourBases[
    draft.cabinet?.[cabinetOffsets.contourPreset] ?? snapshot.patch.cabinet[cabinetOffsets.contourPreset]
  ])
  const visibleFields = $derived(selected === 'cabinet'
    ? [cabinetOffsets.resonance, cabinetOffsets.contourSwitch, cabinetOffsets.contourPreset, contourBase, contourBase + 1]
      .flatMap((offset) => fields.filter((field) => field.offset === offset))
    : fields)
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
  const digital = $derived(delay !== undefined && snapshot.patch[delay][1] === 0)

  const routingNodes: Record<'eq' | 'pedal' | 'loop', { label: string; short: string; symbol: string }> = {
    eq: { label: 'EQ 1 position', short: 'EQ 1', symbol: '≡' },
    pedal: { label: 'Pedal FX position', short: 'Pedal FX', symbol: '∠' },
    loop: { label: 'Send/return position', short: 'Loop', symbol: '↻' },
  }

  function valueFor(field: Parameter) {
    if (pendingModel?.block === selected && field.offset === typeOffset) return pendingModel.value
    return draft[selected]?.[field.offset] ?? parameterValue(snapshot.patch[selected], field)
  }

  function isRouting(node: ChainNode): node is keyof typeof routingNodes {
    return node === 'eq' || node === 'pedal' || node === 'loop'
  }

  function describe(id: ChainNode) {
    if (isRouting(id)) return { ...routingNodes[id], state: 'Routing', enabled: undefined }
    if (id === 'ns') {
      return { label: 'Noise suppressor', short: 'NS', symbol: '⊣', ...effectState(snapshot.patch.ns[0] === 1, 'Noise gate') }
    }
    const bytes = snapshot.patch[id]
    const field = parameters(id, bytes)[id === 'amp' ? 0 : 1]
    const type = parameterValue(bytes, field)
    const name = field.options?.find((item) => item.value === type)?.label ?? `Type ${type}`
    const short = id === 'amp' ? 'Amp' : id === 'mod' ? 'Mod' : blocks[id].label
    return { label: blocks[id].label, short, symbol: blocks[id].symbol, ...effectState(id === 'amp' || bytes[0] === 1, name) }
  }

  function effectState(enabled: boolean, name: string) {
    return { enabled, state: enabled ? name : 'Bypassed' }
  }

  function choose(node: ChainNode) {
    routingNode = isRouting(node) ? node : undefined
    selected = routingNode ? 'routing' : node as LiveBlock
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

  function targetPattern(node: ChainNode) {
    return dragged && !busy ? moveChainBlock(routing, dragged, node) : undefined
  }

  function drop(event: DragEvent, node: ChainNode) {
    event.preventDefault()
    if (busy) return
    const pattern = targetPattern(node)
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
    <ol class="chain live-chain" role="list">
      {#each chain as node (node)}
        {@const item = describe(node)}
        {@const focused = selected === node || routingNode === node}
        {@const movable = canMoveChainBlock(routing, node)}
        <li>
          <button class:current={focused} class:bypassed={item.enabled === false}
            class:drop-target={targetPattern(node) !== undefined} class:dragging={dragged === node}
            aria-label={`${item.short === item.label ? item.label : `${item.short}: ${item.label}`}, ${item.state}`}
            aria-pressed={focused} aria-describedby={movable ? 'drag-help' : undefined} draggable={movable && !busy}
            onclick={() => choose(node)}
            ondragstart={(event) => startDrag(event, node)}
            ondragover={(event) => { if (targetPattern(node) !== undefined) event.preventDefault() }}
            ondrop={(event) => drop(event, node)}
            ondragend={() => { dragged = undefined }}>
            <span class="chain-top">
              <span class="chain-symbol" aria-hidden="true">{item.symbol}</span>
              <span class="chain-indicators" aria-hidden="true">
                {#if item.enabled !== undefined}<span class="chain-led" class:enabled={item.enabled}></span>{/if}
                {#if movable}<span class="drag-grip">⠿</span>{/if}
              </span>
            </span>
            <span class="chain-label">{item.short}</span>
            <span class="chain-value">{item.state}</span>
          </button>
        </li>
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
      <h2 id="usb-title">
        {selected === 'ns' ? 'Noise suppressor' : selected === 'routing' ? 'Routing'
          : selected === 'cabinet' ? 'Cabinet and contour' : blocks[selected].label}
      </h2>
    </div>
    <button class="button primary" onclick={() => onapply(selected)} disabled={busy || !pending}>Apply edits</button>
  </div>
  <div class="inspector-body">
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
      disabled={busy} available={digital} onuse={(time) => onstage(target, 2, time)} />
  {/if}
</section>
