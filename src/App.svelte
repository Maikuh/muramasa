<script lang="ts">
  import { onDestroy } from 'svelte'
  import RangeControl from './RangeControl.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import { KatanaSession, mkiiAmpControls, mkiiVoices } from './lib/katana.ts'
  import type { AmpControl, Snapshot } from './lib/katana.ts'
  import { MAX_DELAY, MIN_DELAY } from './lib/tempo.ts'
  import { blocks, blockIds, delayTime, factoryTones, loadLibrary, saveLibrary } from './lib/tones.ts'
  import type { BlockId, DelayId, Tone } from './lib/tones.ts'

  let library = $state(loadLibrary())
  let drafts = $state<Record<string, Tone>>({})
  let selected = $state(factoryTones[0].id)
  let block = $state<BlockId>('amp')
  let page = $state<'editor' | 'library'>('editor')
  let search = $state('')
  let saveDialog: HTMLDialogElement
  let saveName = $state('')
  let saveError = $state('')
  let status = $state('')
  let usbStatus = $state('')
  let usbBusy = $state(false)
  let snapshot = $state<Snapshot>()
  let liveTarget = $state<'amp' | DelayId>('amp')
  let liveAmp = $state<Partial<Record<AmpControl, number>>>({})
  const ampControlIds = ['gain', 'volume', 'bass', 'middle', 'treble', 'presence'] as const
  let liveTimes = $state<Partial<Record<DelayId, number>>>({})
  let showLive = $state(false)
  let session = $state<KatanaSession>()
  let delayIds: DelayId[] = ['delay1', 'delay2']
  const ownTone = $derived(library.find((item) => item.id === selected))
  const original = $derived(ownTone ?? factoryTones.find((item) => item.id === selected) ?? factoryTones[0])
  const tone = $derived(drafts[selected] ?? original)
  const current = $derived(tone.blocks[block])
  const changed = $derived(JSON.stringify(tone) !== JSON.stringify(original))
  const currentLive = $derived(liveTarget === 'amp' ? undefined : snapshot?.delays[liveTarget])
  const staged = $derived(liveTarget === 'amp' ? undefined : liveTimes[liveTarget] ?? currentLive?.time)
  const ampType = $derived(liveAmp.type ?? snapshot?.amp.type)
  const filtered = $derived([...factoryTones, ...library].filter(
    (item) => item.name.toLowerCase().includes(search.trim().toLowerCase()),
  ))

  function openTone(item: Tone) {
    selected = item.id
    block = 'amp'
    page = 'editor'
    showLive = false
    status = ''
  }

  function updateBlock(id: BlockId, patch: Partial<Tone['blocks'][BlockId]>) {
    drafts[selected] = {
      ...tone,
      blocks: { ...tone.blocks, [id]: { ...tone.blocks[id], ...patch } },
    }
    status = ''
  }

  function updateValue(id: BlockId, key: string, value: number) {
    updateBlock(id, { values: { ...tone.blocks[id].values, [key]: value } })
  }

  function openSave() {
    saveName = tone.name
    saveError = ''
    saveDialog.showModal()
  }

  function saveTone(event: SubmitEvent) {
    event.preventDefault()
    const name = saveName.trim()
    if (!name) {
      saveError = 'Enter a name for this preset.'
      return
    }
    const copy: Tone = { ...tone, name, id: crypto.randomUUID() }
    const next = [...library, copy]
    try {
      saveLibrary(next)
      library = next
      selected = copy.id
      status = `Saved “${name}” in this browser.`
      saveDialog.close()
    } catch {
      saveError = 'The browser could not save this preset.'
    }
  }

  function saveChanges() {
    const next = library.map((item) => item.id === selected ? tone : item)
    try {
      saveLibrary(next)
      library = next
      delete drafts[selected]
      status = `Saved “${tone.name}” in this browser.`
    } catch {
      status = 'The browser could not save this preset.'
    }
  }

  function errorText(error: unknown) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      return 'MIDI access was denied. Allow System Exclusive MIDI in your browser’s site settings.'
    }
    return error instanceof Error ? error.message : 'The Katana connection failed.'
  }

  function endSession() {
    session?.close()
    session = undefined
    snapshot = undefined
    liveTimes = {}
    liveAmp = {}
  }

  async function connect() {
    usbBusy = true
    usbStatus = ''
    status = ''
    try {
      let connected: KatanaSession | undefined
      connected = await KatanaSession.connect(() => {
        if (!connected || session !== connected) return
        endSession()
        usbStatus = 'The USB connection ended. Reconnect the Katana to continue.'
      })
      session = connected
      snapshot = await connected.snapshot()
      liveTimes = {}
      liveAmp = {}
      liveTarget = 'amp'
      showLive = true
      page = 'editor'
    } catch (error) {
      endSession()
      usbStatus = errorText(error)
    } finally {
      usbBusy = false
    }
  }

  async function readPatch() {
    if (!session) return
    usbBusy = true
    usbStatus = ''
    try {
      snapshot = await session.snapshot()
      liveTimes = {}
      liveAmp = {}
      usbStatus = 'Read the current patch from the amp.'
    } catch (error) {
      snapshot = undefined
      liveTimes = {}
      liveAmp = {}
      usbStatus = errorText(error)
    } finally {
      usbBusy = false
    }
  }

  async function applyAmp(control: AmpControl) {
    const value = liveAmp[control]
    if (!session || !snapshot || value === undefined || usbBusy) return
    usbBusy = true
    usbStatus = ''
    try {
      snapshot = await session.applyAmp(control, value, snapshot)
      if (control === 'type') liveAmp = {}
      else delete liveAmp[control]
      usbStatus = `${mkiiAmpControls[control].label} verified on the amp.`
    } catch (error) {
      snapshot = undefined
      liveTimes = {}
      liveAmp = {}
      usbStatus = errorText(error)
    } finally {
      usbBusy = false
    }
  }

  async function applyDelay() {
    if (!session || !snapshot || liveTarget === 'amp' || staged === undefined || usbBusy) return
    const target = liveTarget
    usbBusy = true
    usbStatus = ''
    try {
      snapshot = await session.applyDelay(target, staged, snapshot)
      delete liveTimes[target]
      usbStatus = `${blocks[target].label} read back at ${snapshot.delays[target].time} ms.`
    } catch (error) {
      snapshot = undefined
      liveTimes = {}
      liveAmp = {}
      usbStatus = errorText(error)
    } finally {
      usbBusy = false
    }
  }

  function disconnect() {
    endSession()
    showLive = false
    usbStatus = ''
  }

  onDestroy(endSession)
</script>

<svelte:window onpagehide={disconnect} />
<a class="skip-link" href="#content">Skip to editor</a>

<div class="app">
  <header class="topbar">
    <button class="brand" aria-label="Tone Relay editor" onclick={() => { page = 'editor' }}>
      <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>Tone Relay</span>
    </button>

    <nav class="topnav" aria-label="Workspace">
      <button aria-current={page === 'editor' ? 'page' : undefined} onclick={() => { page = 'editor' }}>Editor</button>
      <button aria-current={page === 'library' ? 'page' : undefined} onclick={() => { page = 'library' }}>Library</button>
    </nav>

    <div class="connection">
      <span class="connection-label"><i class:online={!!session}></i>{session ? 'USB connected' : 'USB disconnected'}</span>
      {#if session && !usbBusy}
        <button class="button" onclick={disconnect}>Disconnect</button>
      {:else}
        <button class="button primary" onclick={connect} disabled={usbBusy}>{usbBusy ? 'Working…' : 'Connect USB'}</button>
      {/if}
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar" aria-label="Preset sources">
      <div class="sidebar-model"><strong>Katana MkII</strong><span>Guitar amplifier</span></div>
      <div class="sidebar-group">
        <h2>Workspace</h2>
        <button
          class="source-button"
          class:chosen={showLive}
          aria-pressed={showLive}
          onclick={() => {
            if (session) { showLive = true; page = 'editor' }
            else if (!usbBusy) void connect()
          }}
          disabled={usbBusy}
        ><span class="source-icon" aria-hidden="true">⌁</span> Amp over USB</button>
      </div>
      <div class="sidebar-group presets">
        <h2>Demo presets</h2>
        <ul role="list">
          {#each factoryTones as item (item.id)}
            <li>
              <button class:chosen={!showLive && page === 'editor' && selected === item.id}
                aria-current={!showLive && page === 'editor' && selected === item.id ? 'true' : undefined}
                onclick={() => openTone(item)}>
                <span class="preset-icon" aria-hidden="true"></span>{item.name}
              </button>
            </li>
          {/each}
        </ul>
      </div>
      {#if library.length}
        <div class="sidebar-group presets">
          <h2>My presets</h2>
          <ul role="list">
            {#each library as item (item.id)}
              <li>
                <button class:chosen={!showLive && page === 'editor' && selected === item.id}
                  aria-current={!showLive && page === 'editor' && selected === item.id ? 'true' : undefined}
                  onclick={() => openTone(item)}>
                  <span class="preset-icon" aria-hidden="true"></span>{item.name}
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </aside>

    <main id="content" tabindex="-1">
      <div class="live-message" role="status">{usbStatus || status}</div>
      {#if page === 'library'}
        <div class="page-heading">
          <div>
            <p class="eyebrow">Preset workspace</p>
            <h1>Library</h1>
            <p class="page-meta">Demo tones and presets saved in this browser.</p>
          </div>
          <label class="search-field">
            <span>Search presets</span>
            <input type="search" bind:value={search} placeholder="Find a preset" />
          </label>
        </div>
        <ul class="library-list" role="list">
          {#each filtered as item (item.id)}
            <li>
              <button onclick={() => openTone(item)}>
                <span>{item.name}</span>
                <span>{item.blocks.amp.type}</span>
                <span>{factoryTones.includes(item) ? 'Demo' : 'My presets'}</span>
              </button>
            </li>
          {:else}
            <li class="empty">No presets match your search.</li>
          {/each}
        </ul>
      {:else if showLive}
        <div class="page-heading">
          <div>
            <p class="eyebrow">USB · Temporary patch</p>
            <h1>{snapshot?.name ?? 'Katana MkII'}</h1>
            <p class="page-meta">{snapshot?.channel ?? 'Read the amp to sync the active patch.'}</p>
          </div>
          <button class="button" onclick={readPatch} disabled={usbBusy || !session}>Read patch</button>
        </div>
        {#if snapshot}
          <div class="editor-grid">
            <section class="inspector" aria-labelledby="usb-title">
              <div class="inspector-head">
                <div><p class="eyebrow">Live controls</p><h2 id="usb-title">{blocks[liveTarget].label}</h2></div>
                {#if currentLive}<span class="block-state">{currentLive.enabled ? 'On' : 'Bypassed'}</span>{/if}
              </div>
              <div class="inspector-body">
                <div class="live-delay-buttons" aria-label="Live block" role="group">
                  <button class="button" class:current={liveTarget === 'amp'} aria-pressed={liveTarget === 'amp'}
                    disabled={usbBusy} onclick={() => { liveTarget = 'amp' }}>Amplifier</button>
                  {#each delayIds as id (id)}
                    <button class="button" class:current={liveTarget === id} aria-pressed={liveTarget === id}
                      disabled={usbBusy} onclick={() => { liveTarget = id }}>
                      {blocks[id].label} <span>{snapshot.delays[id].time} ms</span>
                    </button>
                  {/each}
                </div>
                {#if liveTarget === 'amp'}
                  <div class="amp-voice">
                    <label class="type-select">
                      <span>Amp type</span>
                      <select value={ampType} disabled={usbBusy}
                        onchange={(event) => { liveAmp.type = Number(event.currentTarget.value) }}>
                        {#if !mkiiVoices.some((voice) => voice.code === snapshot?.amp.type)}
                          <option value={snapshot.amp.type}>Custom voice ({snapshot.amp.type})</option>
                        {/if}
                        {#each mkiiVoices as voice (voice.code)}<option value={voice.code}>{voice.name}</option>{/each}
                      </select>
                    </label>
                    <button class="button" disabled={usbBusy || ampType === snapshot.amp.type}
                      onclick={() => applyAmp('type')}>Apply amp type</button>
                  </div>
                  <div class="control-grid">
                    {#each ampControlIds as control (control)}
                      {@const setting = mkiiAmpControls[control]}
                      {@const value = liveAmp[control] ?? snapshot.amp[control]}
                      <div>
                        <RangeControl label={setting.label} min={0} max={setting.max} {value}
                          disabled={usbBusy} onupdate={(next) => { liveAmp[control] = next }} />
                        <button class="button" disabled={usbBusy || value === snapshot.amp[control]}
                          onclick={() => applyAmp(control)}>Apply {setting.label.toLowerCase()}</button>
                      </div>
                    {/each}
                  </div>
                {:else if currentLive}
                  <p class="live-algorithm">{currentLive.label}</p>
                  {#if currentLive.type === 0 && staged !== undefined}
                    <RangeControl {...delayTime} value={Math.max(MIN_DELAY, Math.min(MAX_DELAY, staged))} disabled={usbBusy}
                      onupdate={(value) => { if (liveTarget !== 'amp') liveTimes[liveTarget] = value }} />
                    <button class="button primary apply-button" onclick={applyDelay}
                      disabled={usbBusy || staged === currentLive.time || staged < MIN_DELAY || staged > MAX_DELAY}>
                      Apply to amp
                    </button>
                  {:else}
                    <p class="page-meta">Select Digital on the amp and read the patch to edit this delay.</p>
                  {/if}
                {/if}
              </div>
            </section>
            <TempoPanel live={true}
              available={{ delay1: !usbBusy && snapshot.delays.delay1.type === 0, delay2: !usbBusy && snapshot.delays.delay2.type === 0 }}
              onchange={(target, time) => { liveTarget = target; liveTimes[target] = time }} />
          </div>
        {/if}
      {:else}
        <div class="page-heading">
          <div>
            <p class="eyebrow">{ownTone ? 'My presets' : 'Demo mode'}</p>
            <h1>{tone.name}</h1>
            <p class="page-meta">{tone.blocks.amp.type} amp <span class="meta-divider">/</span> {changed ? 'Unsaved changes' : 'Local preset'}</p>
          </div>
          <div class="page-actions">
            {#if ownTone}
              <button class="button" disabled={!changed} onclick={saveChanges}>Save changes</button>
            {:else if changed}
              <button class="button" onclick={() => { delete drafts[selected] }}>Reset edits</button>
            {/if}
            <button class="button primary" onclick={openSave}>Save a copy</button>
          </div>
        </div>

        <section class="chain-section" aria-labelledby="chain-title">
          <div class="section-heading">
            <h2 id="chain-title">Signal chain</h2>
            <span>Input to output</span>
          </div>
          <ol class="chain" role="list">
            {#each blockIds as id (id)}
              <li>
                <button class:current={block === id} class:bypassed={!tone.blocks[id].enabled}
                  aria-pressed={block === id} onclick={() => { block = id }}>
                  <span class="chain-top">
                    <span class="chain-symbol" aria-hidden="true">{blocks[id].symbol}</span>
                    <span class="chain-led" class:enabled={tone.blocks[id].enabled} aria-hidden="true"></span>
                  </span>
                  <span class="chain-label">{id === 'mod' ? 'Mod' : id === 'amp' ? 'Amp' : blocks[id].label}</span>
                  <span class="chain-value">{tone.blocks[id].enabled ? tone.blocks[id].type : 'Bypassed'}</span>
                </button>
              </li>
            {/each}
          </ol>
        </section>

        <div class="editor-grid">
          <section class="inspector" aria-labelledby="block-heading">
            <div class="inspector-head">
              <div>
                <p class="eyebrow">Block settings</p>
                <h2 id="block-heading">{blocks[block].label}</h2>
              </div>
              {#if block !== 'amp'}
                <button class="button" aria-pressed={current.enabled} aria-label={current.enabled ? 'On (bypass block)' : 'Bypassed (enable block)'}
                  onclick={() => updateBlock(block, { enabled: !current.enabled })}>{current.enabled ? 'On' : 'Bypassed'}</button>
              {/if}
            </div>
            <div class="inspector-body">
              <label class="type-select">
                <span>{block === 'amp' ? 'Amp type' : 'Effect type'}</span>
                <select value={current.type} onchange={(event) => updateBlock(block, { type: event.currentTarget.value })}>
                  {#each blocks[block].types as type (type)}<option value={type}>{type}</option>{/each}
                </select>
              </label>
              <div class="control-grid">
                {#each blocks[block].controls as control (control.key)}
                  <RangeControl {...control} value={current.values[control.key]} onupdate={(value) => updateValue(block, control.key, value)} />
                {/each}
              </div>
            </div>
          </section>
          <TempoPanel live={false} available={{ delay1: true, delay2: true }}
            onchange={(target, time) => { block = target; updateValue(target, 'time', time) }} />
        </div>
      {/if}
    </main>
  </div>
  <footer class="footer"><span>Tone Relay</span><span>{showLive ? 'Temporary patch over USB' : 'Demo editing · No audio processing'}</span></footer>
</div>

<dialog bind:this={saveDialog} aria-labelledby="save-heading">
  <form onsubmit={saveTone}>
    <h2 id="save-heading">Save a copy</h2>
    <label class="type-select"><span>Preset name</span><input required maxlength="48" bind:value={saveName} /></label>
    <div class="live-message" role="status">{saveError}</div>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => saveDialog.close()}>Cancel</button>
      <button class="button primary" type="submit">Save preset</button>
    </div>
  </form>
</dialog>
