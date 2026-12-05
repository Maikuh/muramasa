<script lang="ts">
  import ChainTile from './ChainTile.svelte'
  import EffectColors from './EffectColors.svelte'
  import ParameterControls from './ParameterControls.svelte'
  import PowerButton from './PowerButton.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import { expressionInputs, panelKnobTargets } from './lib/assignments.ts'
  import type { Snapshot } from './lib/katana.ts'
  import type { KatanaModel } from './lib/katana-model.ts'
  import {
    bypassOffset, cabinetOffsets, canMoveChainBlock, contourBases, delayTimeOffset, effectColorLayout, effectColors,
    eq2PositionOffset, expressionLimitFields, footswitchOffset, gafcControlOffset,
    hasEffectColors, modelOffset, moveChainBlock, panelKnobOffset, parameterValue, parameters, signalChain, supportsPatchField,
    visibleModulationFields,
  } from './lib/mkii.ts'
  import type { BypassBlock, ChainNode, LiveBlock, Parameter } from './lib/mkii.ts'
  import { blocks } from './lib/tones.ts'
  import type { BlockId } from './lib/tones.ts'
  import type { TempoSettings } from './lib/tempo.ts'

  interface Props {
    model: KatanaModel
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

  const utilityNodes = {
    eq: { label: 'EQ 1', short: 'EQ 1', symbol: '≡' },
    eq2: { label: 'EQ 2', short: 'EQ 2', symbol: '≡' },
    pedal: { label: 'Pedal FX', short: 'Pedal FX', symbol: '∠' },
    loop: { label: 'Effects loop', short: 'Loop', symbol: '↻' },
  }

  let { model, snapshot, busy, pendingModel, draft, tempo = $bindable(), onstage, onmodel, onapply, ontoggle, oncolor }: Props = $props()
  let selected = $state<ChainNode | 'routing' | 'cabinet' | 'solo' | 'soloDelay' | 'assignments'>('amp')
  let assignmentEffect = $state(0)
  let assignmentInput = $state(0)
  let dragged = $state<BlockId>()
  const routing = $derived(Array.from(snapshot.patch.routing, (value, index) => draft.routing?.[index] ?? value))
  const eq2Position = $derived(draft.eq2?.[eq2PositionOffset] ?? snapshot.patch.eq2[eq2PositionOffset])
  const chain = $derived(signalChain(routing, eq2Position).filter((node) => node !== 'loop' || model.effectsLoop))
  const fields = $derived(parameters(selected, snapshot.patch[selected])
    .filter(({ offset }) => supportsPatchField(model, selected, offset)))
  const availableInputs = $derived(model.gaFc ? expressionInputs : expressionInputs.slice(0, 1))
  const gafcJackFields = $derived(selected === 'assignments'
    ? fields.filter(({ offset }) => offset >= gafcControlOffset && offset < footswitchOffset) : [])
  const inspectedBlock = $derived(
    selected === 'routing' || selected === 'amp' || selected === 'cabinet' || selected === 'assignments'
      ? undefined : selected,
  )
  const inspectorTitle = $derived(selected === 'ns' ? 'Noise suppressor'
    : selected === 'routing' ? 'Routing'
    : selected === 'cabinet' ? 'Cabinet and contour'
    : selected === 'solo' ? 'Amp solo'
    : selected === 'soloDelay' ? 'Solo Delay'
    : selected === 'assignments' ? 'Control assignments'
    : isUtility(selected) ? utilityNodes[selected].label : blocks[selected].label)
  const contourBase = $derived(contourBases[
    draft.cabinet?.[cabinetOffsets.contourPreset] ?? snapshot.patch.cabinet[cabinetOffsets.contourPreset]
  ])
  const visibleFields = $derived.by(() => {
    if (selected === 'cabinet') {
      return [cabinetOffsets.resonance, cabinetOffsets.contourSwitch, cabinetOffsets.contourPreset, contourBase, contourBase + 1]
        .flatMap((offset) => fields.filter((field) => field.offset === offset))
    }
    const active = inspectedBlock ? fields.filter((field) => field.offset !== bypassOffset) : fields
    if (selected === 'assignments') return active.filter(({ offset }) => offset < 5 || offset >= footswitchOffset)
    if (selected === 'mod' || selected === 'fx') {
      return visibleModulationFields(selected, snapshot.patch[selected], active, draft[selected])
    }
    return active
  })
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
  const assignmentControls = $derived.by(() => {
    if (selected !== 'assignments') return []
    const input = availableInputs[assignmentInput - 1]
    const offset = (input?.parameter ?? panelKnobOffset) + assignmentEffect
    const assignment = fields.filter((field) => field.offset === offset)
    const bytes = snapshot.patch.assignments
    if (input && assignment[0] && valueFor(assignment[0]) === bytes[offset]) {
      assignment.push(...expressionLimitFields(bytes, input, assignmentEffect))
    }
    return assignment
  })

  function valueFor(field: Parameter) {
    if (pendingModel?.block === selected && field.offset === typeOffset) return pendingModel.value
    return draft[selected]?.[field.offset] ?? parameterValue(snapshot.patch[selected], field)
  }

  function isUtility(node: ChainNode): node is keyof typeof utilityNodes {
    return Object.hasOwn(utilityNodes, node)
  }

  function describe(id: ChainNode) {
    const bytes = snapshot.patch[id]
    const enabled = bytes[bypassOffset] === 1
    if (isUtility(id)) {
      const mode = parameters(id, bytes).find((field) => field.offset === 1)
      const name = mode?.options?.find((option) => option.value === bytes[1])?.label ?? 'On'
      return { ...utilityNodes[id], ...effectState(enabled, name) }
    }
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
        onclick={() => { selected = 'cabinet' }}>
        Cabinet{#if cabinetPending}<span class="staged-dot" aria-label="Edits staged"></span>{/if}
      </button>
      <button class="button" class:current={selected === 'solo'} aria-pressed={selected === 'solo'}
        onclick={() => { selected = 'solo' }}>Solo</button>
      {#if model.artistControls}
        <button class="button" class:current={selected === 'soloDelay'} aria-pressed={selected === 'soloDelay'}
          onclick={() => { selected = 'soloDelay' }}>Solo Delay</button>
      {/if}
      <button class="button" class:current={selected === 'assignments'} aria-pressed={selected === 'assignments'}
        onclick={() => { selected = 'assignments' }}>Assignments</button>
    </div>
  </div>
  {#if chain.length}
    <ol class="chain live-chain" class:reordering={!!dragged} role="list">
      {#each chain as node (node)}
        {@const item = describe(node)}
        <ChainTile {...item} selected={selected === node} {busy}
          color={hasEffectColors(node) ? effectColors[snapshot.patch.colors[effectColorLayout[node].selector]] : undefined}
          onselect={() => { selected = node }} ontoggle={node === 'amp' ? undefined : () => ontoggle(node)}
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
      <h2 id="usb-title">{inspectorTitle}</h2>
    </div>
    <div class="inspector-actions">
      {#if inspectedBlock}
        {@const block = inspectedBlock}
        <PowerButton label={inspectorTitle} enabled={snapshot.patch[block][bypassOffset] === 1} {busy}
          ontoggle={() => ontoggle(block)} />
      {/if}
      <button class="button primary" onclick={() => onapply(selected)} disabled={busy || !pending} aria-describedby="live-edit-help">Apply to amp</button>
    </div>
  </div>
  <div class="inspector-body">
    <p class="hint" id="live-edit-help">
      Use Apply to amp to hear pending changes in this section. Power, model, and color changes take effect immediately.
      {#if pending}<strong role="status">Changes waiting to be applied.</strong>{/if}
    </p>
    {#if hasEffectColors(selected)}
      <EffectColors block={selected} values={snapshot.patch.colors} {busy} onchange={oncolor} />
    {/if}
    <ParameterControls fields={visibleFields} {valueFor} disabled={busy}
      queuedOffset={pendingModel?.block === selected ? typeOffset : undefined}
      onupdate={(offset, value) => {
        if (offset === typeOffset) onmodel(selected, value)
        else onstage(selected, offset, value)
      }} />
    {#if selected === 'assignments'}
      <div class="parameter-selects">
        <label class="type-select">
          <span>Control to configure</span>
          <select bind:value={assignmentInput} disabled={busy}>
            <option value={0}>Panel knob</option>
            {#each availableInputs as input, index (input.label)}
              <option value={index + 1}>{input.label}</option>
            {/each}
          </select>
        </label>
        <label class="type-select">
          <span>Effect</span>
          <select bind:value={assignmentEffect} disabled={busy}>
            {#each panelKnobTargets as target, index (target.label)}
              <option value={index}>{target.label}</option>
            {/each}
          </select>
        </label>
      </div>
      <ParameterControls fields={assignmentControls} {valueFor} disabled={busy}
        onupdate={(offset, value) => onstage('assignments', offset, value)} />
      {#if gafcJackFields.length}
        <details class="assignment-jacks">
          <summary>GA-FC EX jack functions</summary>
          <ParameterControls fields={gafcJackFields} {valueFor} disabled={busy}
            onupdate={(offset, value) => onstage('assignments', offset, value)} />
        </details>
      {/if}
    {/if}
  </div>
  {#if delay}
    {@const target = delay}
    <TempoPanel delay={target} live={true} bind:bpm={tempo.bpm} bind:division={tempo.divisions[target]}
      disabled={busy} onuse={(time) => onstage(target, delayTimeOffset, time)} />
  {/if}
</section>
