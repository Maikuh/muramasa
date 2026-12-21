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
    bypassOffset,
    cabinetOffsets,
    contourBases,
    delayTimeOffset,
    effectColorLayout,
    effectColors,
    eq2PositionOffset,
    expressionLimitFields,
    footswitchOffset,
    gafcControlOffset,
    hasEffectColors,
    modelParameters,
    panelKnobOffset,
    supportsPatchField,
    visibleModulationFields,
  } from './lib/mkii.ts'
  import { parameterValue } from './lib/parameter-codec.ts'
  import { canMoveChainBlock, moveChainBlock, signalChain } from './lib/signal-chain.ts'
  import type { BypassBlock, ChainNode, LiveBlock, Parameter } from './lib/mkii.ts'
  import { blocks } from './lib/blocks.ts'
  import type { BlockId } from './lib/blocks.ts'
  import type { TempoSettings } from './lib/tempo.ts'

  interface Props {
    model: KatanaModel
    snapshot: Snapshot
    busy: boolean
    pending: Partial<Record<LiveBlock, Record<number, number>>>
    tempo: TempoSettings
    onedit: (block: LiveBlock, offset: number, value: number) => void
    ontoggle: (block: BypassBlock) => void
  }

  const utilityNodes = {
    eq: { label: 'EQ 1', short: 'EQ 1', symbol: '≡' },
    eq2: { label: 'EQ 2', short: 'EQ 2', symbol: '≡' },
    pedal: { label: 'Pedal FX', short: 'Pedal FX', symbol: '∠' },
    loop: { label: 'Effects loop', short: 'Loop', symbol: '↻' },
  }

  let { model, snapshot, busy, pending, tempo = $bindable(), onedit, ontoggle }: Props = $props()
  let selected = $state<ChainNode | 'routing' | 'assignments'>('amp')
  let assignmentEffect = $state(0)
  let assignmentInput = $state(0)
  let dragged = $state<BlockId>()
  const routing = $derived(Array.from(snapshot.patch.routing, (value, index) => pending.routing?.[index] ?? value))
  const eq2Position = $derived(pending.eq2?.[eq2PositionOffset] ?? snapshot.patch.eq2[eq2PositionOffset])
  const chain = $derived(signalChain(routing, eq2Position).filter((node) => node !== 'loop' || model.effectsLoop))
  const fields = $derived(fieldsFor(selected))
  const availableInputs = $derived(model.gaFc ? expressionInputs : expressionInputs.slice(0, 1))
  const gafcJackFields = $derived(
    selected === 'assignments'
      ? fields.filter(({ offset }) => offset >= gafcControlOffset && offset < footswitchOffset)
      : [],
  )
  const inspectedBlock = $derived(
    selected === 'routing' || selected === 'amp' || selected === 'assignments' ? undefined : selected,
  )
  const inspectorTitle = $derived(
    selected === 'ns'
      ? 'Noise suppressor'
      : selected === 'routing'
        ? 'Routing'
        : selected === 'assignments'
          ? 'Control assignments'
          : isUtility(selected)
            ? utilityNodes[selected].label
            : blocks[selected].label,
  )
  // Cabinet and solo settings shape the amp, so they live in its inspector rather than the chain.
  const ampSections = $derived<{ block: 'cabinet' | 'solo' | 'soloDelay'; title: string }[]>([
    { block: 'cabinet', title: 'Cabinet and contour' },
    { block: 'solo', title: 'Amp solo' },
    ...(model.artistControls ? [{ block: 'soloDelay' as const, title: 'Solo Delay' }] : []),
  ])
  const contourBase = $derived(
    contourBases[
      pending.cabinet?.[cabinetOffsets.contourPreset] ?? snapshot.patch.cabinet[cabinetOffsets.contourPreset]
    ],
  )
  const cabinetFields = $derived.by(() => {
    const cabinet = fieldsFor('cabinet')
    const contourOn =
      (pending.cabinet?.[cabinetOffsets.contourSwitch] ?? snapshot.patch.cabinet[cabinetOffsets.contourSwitch]) === 1
    return [
      cabinetOffsets.resonance,
      cabinetOffsets.contourSwitch,
      // The Gen 3 has no preset to choose while Contour is off.
      ...(model.family === 'gen3' && !contourOn ? [] : [cabinetOffsets.contourPreset]),
      contourBase,
      contourBase + 1,
    ].flatMap((offset) => cabinet.filter((field) => field.offset === offset))
  })
  const visibleFields = $derived.by(() => {
    const active = inspectedBlock ? fields.filter((field) => field.offset !== bypassOffset) : fields
    if (selected === 'assignments') return active.filter(({ offset }) => offset < 5 || offset >= footswitchOffset)
    if (selected === 'mod' || selected === 'fx') {
      return visibleModulationFields(selected, snapshot.patch[selected], active, pending[selected])
    }
    return active
  })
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

  function fieldsFor(block: LiveBlock) {
    return modelParameters(model, block, snapshot.patch[block])
  }

  function valueIn(block: LiveBlock, field: Parameter) {
    return pending[block]?.[field.offset] ?? parameterValue(snapshot.patch[block], field)
  }

  function valueFor(field: Parameter) {
    return valueIn(selected, field)
  }

  function enabledIn(block: BypassBlock) {
    return (pending[block]?.[bypassOffset] ?? snapshot.patch[block][bypassOffset]) === 1
  }

  function isUtility(node: ChainNode): node is keyof typeof utilityNodes {
    return Object.hasOwn(utilityNodes, node)
  }

  function describe(id: ChainNode) {
    const bytes = snapshot.patch[id]
    const enabled = (pending[id]?.[bypassOffset] ?? bytes[bypassOffset]) === 1
    if (isUtility(id)) {
      const mode = modelParameters(model, id, bytes).find((field) => field.offset === 1)
      const name = mode?.options?.find((option) => option.value === bytes[1])?.label ?? 'On'
      return { ...utilityNodes[id], ...effectState(enabled, name) }
    }
    if (id === 'ns') {
      return { label: 'Noise suppressor', short: 'NS', symbol: '⊣', ...effectState(enabled, 'Noise gate') }
    }
    const typeOffset = id === 'amp' ? 0 : 1
    const field = modelParameters(model, id, bytes).find(({ offset }) => offset === typeOffset)!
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
      onedit('routing', 0, pattern)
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
      <button
        class="button"
        class:current={selected === 'routing'}
        aria-pressed={selected === 'routing'}
        onclick={chooseRouting}
      >
        Edit routing
      </button>
      <button
        class="button"
        class:current={selected === 'assignments'}
        aria-pressed={selected === 'assignments'}
        onclick={() => {
          selected = 'assignments'
        }}
      >
        Assignments
      </button>
    </div>
  </div>
  {#if chain.length}
    <ol class="chain live-chain" class:reordering={!!dragged} role="list">
      {#each chain as node (node)}
        {@const item = describe(node)}
        <ChainTile
          {...item}
          selected={selected === node}
          {busy}
          color={hasEffectColors(node)
            ? effectColors[snapshot.patch.colors[effectColorLayout[node].selector]]
            : undefined}
          onselect={() => {
            selected = node
          }}
          ontoggle={node === 'amp' ? undefined : () => ontoggle(node)}
          drag={{
            movable: canMoveChainBlock(routing, node),
            active: dragged === node,
            target: !!dragged && !busy && moveChainBlock(routing, dragged, node) !== undefined,
            start: (event) => startDrag(event, node),
            drop: (event) => drop(event, node),
            end: () => {
              dragged = undefined
            },
          }}
        />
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
        <PowerButton label={inspectorTitle} enabled={enabledIn(block)} {busy} ontoggle={() => ontoggle(block)} />
      {/if}
    </div>
  </div>
  <div class="inspector-body">
    {#if hasEffectColors(selected)}
      <EffectColors
        {model}
        block={selected}
        values={snapshot.patch.colors}
        {busy}
        onchange={(offset, value) => onedit('colors', offset, value)}
      />
    {/if}
    <ParameterControls
      fields={visibleFields}
      {valueFor}
      disabled={busy}
      onupdate={(offset, value) => onedit(selected, offset, value)}
    />
    {#if selected === 'amp'}
      {#each ampSections as section (section.block)}
        <section class="inspector-subsection" aria-labelledby={`amp-${section.block}-title`}>
          <div class="subsection-head">
            <h3 id={`amp-${section.block}-title`}>{section.title}</h3>
            {#if section.block !== 'cabinet'}
              {@const block = section.block}
              <PowerButton label={section.title} enabled={enabledIn(block)} {busy} ontoggle={() => ontoggle(block)} />
            {/if}
          </div>
          <ParameterControls
            fields={section.block === 'cabinet'
              ? cabinetFields
              : fieldsFor(section.block).filter(({ offset }) => offset !== bypassOffset)}
            valueFor={(field) => valueIn(section.block, field)}
            disabled={busy}
            onupdate={(offset, value) => onedit(section.block, offset, value)}
          />
        </section>
      {/each}
    {/if}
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
      <ParameterControls
        fields={assignmentControls}
        {valueFor}
        disabled={busy}
        onupdate={(offset, value) => onedit('assignments', offset, value)}
      />
      {#if gafcJackFields.length}
        <details class="assignment-jacks">
          <summary>GA-FC EX jack functions</summary>
          <ParameterControls
            fields={gafcJackFields}
            {valueFor}
            disabled={busy}
            onupdate={(offset, value) => onedit('assignments', offset, value)}
          />
        </details>
      {/if}
    {/if}
  </div>
  {#if delay}
    {@const target = delay}
    <TempoPanel
      delay={target}
      bind:bpm={tempo.bpm}
      bind:division={tempo.divisions[target]}
      disabled={busy}
      onuse={(time) => onedit(target, delayTimeOffset, time)}
    />
  {/if}
</section>
