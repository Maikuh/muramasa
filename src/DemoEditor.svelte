<script lang="ts">
  import ChainTile from './ChainTile.svelte'
  import KnobControl from './KnobControl.svelte'
  import PowerButton from './PowerButton.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import type { DemoPresets } from './lib/demo-presets.svelte.ts'
  import { regions } from './lib/mkii.ts'
  import { signalChain } from './lib/signal-chain.ts'
  import type { TempoSettings } from './lib/tempo.ts'
  import { errorMessage } from './lib/text.ts'
  import { blocks, blockIds } from './lib/tones.ts'
  import type { BlockId, Tone } from './lib/tones.ts'

  let { presets, tempo = $bindable(), onstatus }: {
    presets: DemoPresets
    tempo: TempoSettings
    onstatus: (message: string) => void
  } = $props()

  let saveDialog: HTMLDialogElement
  let deleteDialog: HTMLDialogElement
  let saveMode = $state<'copy' | 'rename'>('copy')
  let saveName = $state('')
  let saveError = $state('')

  const tone = $derived(presets.tone)
  const noise = $derived(presets.noise)
  const block = $derived(presets.block)
  const current = $derived(tone.blocks[block])
  const demoChain = $derived(signalChain([tone.chainPattern ?? 0, 0, 0, 0]).filter(
    (node): node is BlockId => blockIds.some((id) => id === node),
  ))
  const demoDelay = $derived(!presets.showNoise && (block === 'delay1' || block === 'delay2') ? block : undefined)

  function edit(next: Tone) {
    presets.edit(next)
    onstatus('')
  }

  function updateNoise(patch: Partial<typeof noise>) {
    edit({ ...tone, noise: { ...noise, ...patch } })
  }

  function updateBlock(id: BlockId, patch: Partial<Tone['blocks'][BlockId]>) {
    edit({ ...tone, blocks: { ...tone.blocks, [id]: { ...tone.blocks[id], ...patch } } })
  }

  function updateValue(id: BlockId, key: string, value: number) {
    updateBlock(id, { values: { ...tone.blocks[id].values, [key]: value } })
  }

  function openSave(mode: 'copy' | 'rename') {
    saveMode = mode
    saveName = mode === 'rename' ? presets.original.name : tone.name
    saveError = ''
    saveDialog.showModal()
  }

  async function saveTone(event: SubmitEvent) {
    event.preventDefault()
    const name = saveName.trim()
    if (!name) {
      saveError = 'Enter a name for this preset.'
      return
    }
    try {
      const message = await (saveMode === 'rename' ? presets.rename(name) : presets.saveCopy(name))
      if (message === undefined) return
      onstatus(message)
      saveDialog.close()
    } catch (error) {
      saveError = errorMessage(error, 'The browser could not save this preset.')
    }
  }

  async function saveChanges() {
    try {
      const message = await presets.saveChanges()
      if (message !== undefined) onstatus(message)
    } catch (error) {
      onstatus(errorMessage(error, 'The browser could not save this preset.'))
    }
  }

  async function deleteTone(event: SubmitEvent) {
    event.preventDefault()
    try {
      const message = await presets.remove()
      if (message === undefined) return
      onstatus(message)
    } catch (error) {
      onstatus(errorMessage(error, 'The browser could not delete this preset.'))
    }
    deleteDialog.close()
  }
</script>

<div class="page-heading">
  <div>
    <p class="eyebrow">{presets.own ? 'My presets' : 'Demo mode'}</p>
    <h1>{tone.name}</h1>
    <p class="page-meta">{tone.blocks.amp.type} amp <span class="meta-divider">/</span> {presets.changed ? 'Unsaved changes' : 'Local preset'}</p>
  </div>
  <div class="page-actions">
    {#if presets.own}
      <button class="button" disabled={!presets.changed || presets.saving} onclick={saveChanges}>Save changes</button>
      <button class="button" disabled={!presets.changed || presets.saving} onclick={presets.discard}>Discard changes</button>
      <button class="button" disabled={presets.saving} onclick={() => openSave('rename')}>Rename</button>
      <button class="button" disabled={presets.saving} onclick={() => deleteDialog.showModal()}>Delete</button>
    {:else}
      <button class="button" disabled={!presets.changed} onclick={presets.discard}>Reset edits</button>
    {/if}
    <button class="button primary" onclick={() => openSave('copy')}>Save a copy</button>
  </div>
</div>

<section class="chain-section" aria-labelledby="chain-title">
  <div class="section-heading">
    <h2 id="chain-title">Signal chain</h2>
    <label class="demo-pattern">Chain pattern
      <select value={tone.chainPattern ?? 0} onchange={(event) => edit({ ...tone, chainPattern: Number(event.currentTarget.value) })}>
        {#each regions.routing.fields[0].options ?? [] as choice (choice.value)}
          <option value={choice.value}>{choice.label}</option>
        {/each}
      </select>
    </label>
  </div>
  <ol class="chain demo-chain" role="list">
    <ChainTile label="Noise suppressor" short="NS" symbol="⊣" enabled={noise.enabled} selected={presets.showNoise}
      state={noise.enabled ? 'Noise gate' : 'Bypassed'} onselect={() => { presets.showNoise = true }}
      ontoggle={() => updateNoise({ enabled: !noise.enabled })} />
    {#each demoChain as id (id)}
      <ChainTile label={blocks[id].label} short={id === 'mod' ? 'Mod' : id === 'amp' ? 'Amp' : blocks[id].label}
        symbol={blocks[id].symbol} enabled={tone.blocks[id].enabled} selected={!presets.showNoise && block === id}
        state={tone.blocks[id].enabled ? tone.blocks[id].type : 'Bypassed'}
        onselect={() => { presets.block = id; presets.showNoise = false }}
        ontoggle={id === 'amp' ? undefined : () => updateBlock(id, { enabled: !tone.blocks[id].enabled })} />
    {/each}
  </ol>
</section>

<section class="inspector" aria-labelledby="block-heading">
  <div class="inspector-head">
    <div>
      <p class="eyebrow">Block settings</p>
      <h2 id="block-heading">{presets.showNoise ? 'Noise suppressor' : blocks[block].label}</h2>
    </div>
    {#if presets.showNoise}
      <PowerButton label="Noise suppressor" enabled={noise.enabled}
        ontoggle={() => updateNoise({ enabled: !noise.enabled })} />
    {:else if block !== 'amp'}
      <PowerButton label={blocks[block].label} enabled={current.enabled}
        ontoggle={() => updateBlock(block, { enabled: !current.enabled })} />
    {/if}
  </div>
  <div class="inspector-body">
    {#if presets.showNoise}
      <div class="control-grid">
        <KnobControl label="Threshold" min={0} max={100} value={noise.threshold} onupdate={(threshold) => updateNoise({ threshold })} />
        <KnobControl label="Release" min={0} max={100} value={noise.release} onupdate={(release) => updateNoise({ release })} />
      </div>
    {:else}
      <label class="type-select">
        <span>{block === 'amp' ? 'Amp type' : 'Effect type'}</span>
        <select value={current.type} onchange={(event) => updateBlock(block, { type: event.currentTarget.value })}>
          {#each blocks[block].types as type (type)}<option value={type}>{type}</option>{/each}
        </select>
      </label>
      <div class="control-grid">
        {#each blocks[block].controls as control (control.key)}
          <KnobControl {...control} value={current.values[control.key]} onupdate={(value) => updateValue(block, control.key, value)} />
        {/each}
      </div>
    {/if}
  </div>
  {#if demoDelay}
    {@const target = demoDelay}
    <TempoPanel delay={target} live={false} bind:bpm={tempo.bpm} bind:division={tempo.divisions[target]}
      onuse={(time) => updateValue(target, 'time', time)} />
  {/if}
</section>

<dialog bind:this={saveDialog} aria-labelledby="save-heading">
  <form onsubmit={saveTone}>
    <h2 id="save-heading">{saveMode === 'rename' ? 'Rename preset' : 'Save a copy'}</h2>
    <label class="type-select"><span>Preset name</span><input required maxlength="48" bind:value={saveName} /></label>
    <div class="live-message error-text" role="alert">{saveError}</div>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => saveDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={presets.saving}>{saveMode === 'rename' ? 'Rename preset' : 'Save preset'}</button>
    </div>
  </form>
</dialog>

<dialog bind:this={deleteDialog} aria-labelledby="delete-heading">
  <form onsubmit={deleteTone}>
    <h2 id="delete-heading">Delete preset</h2>
    <p class="hint">Delete “{presets.own?.name}” from this browser? This cannot be undone.</p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => deleteDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={presets.saving}>Delete preset</button>
    </div>
  </form>
</dialog>
