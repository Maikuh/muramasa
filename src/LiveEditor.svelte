<script lang="ts">
  import KnobControl from './KnobControl.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import { channels } from './lib/katana.ts'
  import type { Snapshot } from './lib/katana.ts'
  import { moveChainBlock, parameterValue, parameters, signalChain } from './lib/mkii.ts'
  import type { ChainNode, LiveBlock, Parameter } from './lib/mkii.ts'
  import { blocks } from './lib/tones.ts'
  import type { BlockId, DelayId } from './lib/tones.ts'

  interface Props {
    snapshot: Snapshot
    names: string[]
    busy: boolean
    draft: Partial<Record<LiveBlock, Record<number, number>>>
    onstage: (block: LiveBlock, offset: number, value: number, isType?: boolean) => void
    onapply: (block: LiveBlock) => void
    onrecall: (slot: number, midiChannel: number) => void
  }

  let { snapshot, names, busy, draft, onstage, onapply, onrecall }: Props = $props()
  let selected = $state<LiveBlock>('amp')
  let routingNode = $state<ChainNode>()
  let dragged = $state<BlockId>()
  let midiChannel = $state(1)
  const bankSlots = [[1, 2, 3, 4], [5, 6, 7, 8]]
  const routing = $derived(Array.from(snapshot.patch.routing, (value, index) => draft.routing?.[index] ?? value))
  const chain = $derived(signalChain(routing))
  const fields = $derived(parameters(selected, snapshot.patch[selected]))
  const selects = $derived(fields.filter((field) => field.options))
  const knobs = $derived(fields.filter((field) => !field.options))
  const typeOffset = $derived(selected === 'amp' ? 0 : 1)
  const hasType = $derived(selected !== 'ns' && selected !== 'routing')
  const pendingType = $derived(hasType && draft[selected]?.[typeOffset] !== undefined
    && draft[selected]![typeOffset] !== snapshot.patch[selected][typeOffset])
  const pending = $derived(fields.some((field) => valueFor(field) !== parameterValue(snapshot.patch[selected], field)))
  const routingPending = $derived(routing.some((value, index) => snapshot.patch.routing[index] !== value))
  const digital = $derived({ delay1: snapshot.patch.delay1[1] === 0, delay2: snapshot.patch.delay2[1] === 0 })
  const tempoAvailable = $derived({
    delay1: !busy && digital.delay1 && (draft.delay1?.[1] ?? 0) === 0,
    delay2: !busy && digital.delay2 && (draft.delay2?.[1] ?? 0) === 0,
  })

  const routingNodes: Record<'eq' | 'pedal' | 'loop', { label: string; short: string; symbol: string }> = {
    eq: { label: 'EQ 1 position', short: 'EQ 1', symbol: '≡' },
    pedal: { label: 'Pedal FX position', short: 'Pedal FX', symbol: '∠' },
    loop: { label: 'Send/return position', short: 'Loop', symbol: '↻' },
  }

  function valueFor(field: Parameter) {
    return draft[selected]?.[field.offset] ?? parameterValue(snapshot.patch[selected], field)
  }

  function isCore(node: ChainNode): node is BlockId {
    return node === 'boost' || node === 'amp' || node === 'mod' || node === 'fx' || node === 'delay1'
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
    if (!isCore(node) || busy || !event.dataTransfer) {
      event.preventDefault()
      return
    }
    dragged = node
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', node)
  }

  function targetPattern(node: ChainNode) {
    return dragged && isCore(node) ? moveChainBlock(routing, dragged, node) : undefined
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

  function stageTempo(target: DelayId, time: number) {
    choose(target)
    onstage(target, 2, time)
  }
</script>

<section class="channel-section" aria-labelledby="channel-title">
  <div class="section-heading">
    <h2 id="channel-title">Amp channels</h2>
    <details class="recall-settings">
      <summary>Recall settings</summary>
      <label>MIDI receive channel
        <select bind:value={midiChannel} disabled={busy}>
          {#each Array.from({ length: 16 }, (_, index) => index + 1) as channel (channel)}
            <option value={channel}>{channel}</option>
          {/each}
        </select>
      </label>
      <p>Use the amp’s MIDI receive channel and default program assignments.</p>
    </details>
  </div>
  <div class="channel-selector">
    <button class="channel-button" aria-current={snapshot.slot === 0 ? 'true' : undefined}
      disabled={busy} onclick={() => onrecall(0, midiChannel)}>
      <strong>Panel</strong><span>Front panel</span>
    </button>
    {#each bankSlots as slots, index (index)}
      <div class="channel-bank" role="group" aria-label={index === 0 ? 'Bank A' : 'Bank B'}>
        {#each slots as slot, channel (slot)}
          <button class="channel-button" aria-label={`${channels[slot]}: ${names[slot] || 'Memory'}`}
            aria-current={snapshot.slot === slot ? 'true' : undefined}
            disabled={busy} onclick={() => onrecall(slot, midiChannel)}>
            <strong>{index === 0 ? 'A' : 'B'}{channel + 1}</strong><span title={names[slot]}>{names[slot] || 'Memory'}</span>
          </button>
        {/each}
      </div>
    {/each}
  </div>
  <p class="recall-note">Recalling a channel replaces the temporary patch.</p>
</section>

<section class="chain-section" aria-labelledby="live-chain-title">
  <div class="section-heading">
    <h2 id="live-chain-title">Signal chain</h2>
    <button class="button" class:current={selected === 'routing'} onclick={chooseRouting}>{routingPending ? 'Routing · staged' : 'Edit routing'}</button>
  </div>
  {#if chain.length}
    <ol class="chain live-chain" role="list">
      {#each chain as node (node)}
        {@const item = describe(node)}
        {@const focused = selected === node || routingNode === node}
        <li>
          <button class:current={focused} class:bypassed={item.enabled === false}
            class:drop-target={targetPattern(node) !== undefined}
            aria-label={`${item.short === item.label ? item.label : `${item.short}: ${item.label}`}, ${item.state}`}
            aria-pressed={focused} disabled={busy} draggable={isCore(node) && !busy}
            onclick={() => choose(node)}
            ondragstart={(event) => startDrag(event, node)}
            ondragover={(event) => { if (targetPattern(node) !== undefined) event.preventDefault() }}
            ondrop={(event) => drop(event, node)}
            ondragend={() => { dragged = undefined }}>
            <span class="chain-top">
              <span class="chain-symbol" aria-hidden="true">{item.symbol}</span>
              {#if item.enabled !== undefined}<span class="chain-led" class:enabled={item.enabled} aria-hidden="true"></span>{/if}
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

<div class="editor-grid">
  <section class="inspector" aria-labelledby="usb-title">
    <div class="inspector-head">
      <div>
        <p class="eyebrow">Temporary patch</p>
        <h2 id="usb-title">
          {selected === 'ns' ? 'Noise suppressor' : selected === 'routing' ? 'Routing' : blocks[selected].label}
        </h2>
      </div>
      <button class="button primary" onclick={() => onapply(selected)} disabled={busy || !pending}>Apply to amp</button>
    </div>
    <div class="inspector-body">
      {#if selects.length}
        <div class="parameter-selects">
          {#each selects as field (field.offset)}
            {@const value = valueFor(field)}
            {@const isType = hasType && field.offset === typeOffset}
            <label class="type-select">
              <span>{field.label}</span>
              <select {value} disabled={busy || (pendingType && !isType)}
                onchange={(event) => onstage(selected, field.offset, Number(event.currentTarget.value), isType)}>
                {#if !field.options!.some((option) => option.value === value)}
                  <option value={value} disabled>Type {value}</option>
                {/if}
                {#each field.options! as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            </label>
          {/each}
        </div>
      {/if}
      {#if knobs.length}
        <div class="control-grid">
          {#each knobs as field (field.offset)}
            <KnobControl label={field.label} min={field.min} max={field.max} unit={field.unit}
              value={Math.max(field.min, Math.min(field.max, valueFor(field)))} disabled={busy || pendingType}
              onupdate={(value) => onstage(selected, field.offset, value)} />
          {/each}
        </div>
      {/if}
      {#if pendingType}
        <p class="hint">Apply the type to load its controls.</p>
      {:else if selected === 'routing'}
        <p class="hint">Choose a pattern or drag a core block to another position the amp supports.</p>
      {:else if selected === 'delay1' || selected === 'delay2'}
        {#if !digital[selected]}<p class="hint">Time and tempo controls are available for Digital delay.</p>{/if}
      {:else if (selected === 'mod' || selected === 'fx') && knobs.length === 0}
        <p class="hint">This algorithm currently exposes type and bypass.</p>
      {/if}
    </div>
  </section>
  <TempoPanel live={true} available={tempoAvailable} onchange={stageTempo} />
</div>
