<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import licenseUrl from '../LICENSE.txt?url'
  import noticesUrl from '../THIRD_PARTY_NOTICES.txt?url&no-inline'
  import { version } from '../package.json'
  import AmpChannels from './AmpChannels.svelte'
  import AmpSettings from './AmpSettings.svelte'
  import ChannelPatchActions from './ChannelPatchActions.svelte'
  import DemoEditor from './DemoEditor.svelte'
  import DemoLibrary from './DemoLibrary.svelte'
  import LiveEditor from './LiveEditor.svelte'
  import LiveSets from './LiveSets.svelte'
  import WriteCurrentPatch from './WriteCurrentPatch.svelte'
  import { AppUpdates } from './lib/app-updates.svelte.ts'
  import { DemoPresets } from './lib/demo-presets.svelte.ts'
  import type { TempoSettings } from './lib/tempo.ts'
  import { factoryTones } from './lib/tones.ts'
  import type { Tone } from './lib/tones.ts'
  import { UsbConnection } from './lib/usb-connection.svelte.ts'

  const usbSetupKey = 'muramasa.usb-setup-acknowledged.v1'
  const repositoryUrl = 'https://github.com/Maikuh/muramasa'
  const sourceTag = import.meta.env.VITE_SOURCE_TAG
  const sourceUrl = sourceTag ? `${repositoryUrl}/tree/${encodeURIComponent(sourceTag)}` : repositoryUrl

  const presets = new DemoPresets()
  const updates = new AppUpdates()
  const usb = new UsbConnection(() => {
    showLive = true
    page = 'editor'
  })
  let page = $state<'editor' | 'library' | 'settings'>('editor')
  let showLive = $state(false)
  let licenseDialog: HTMLDialogElement
  let usbDialog: HTMLDialogElement
  let status = $state('')
  let usbSetupAcknowledged = readUsbSetupAcknowledgement()
  let tempo = $state<TempoSettings>({ bpm: 120, divisions: { delay1: 1, delay2: 0.75 } })

  function openTone(item: Tone) {
    presets.open(item)
    page = 'editor'
    showLive = false
    status = ''
  }

  function readUsbSetupAcknowledgement() {
    try {
      return localStorage.getItem(usbSetupKey) === 'true'
    } catch {
      return false
    }
  }

  function startConnection() {
    if (usb.unavailable || !usbSetupAcknowledged) usbDialog.showModal()
    else connect()
  }

  function confirmUsbSetup() {
    usbSetupAcknowledged = true
    try {
      localStorage.setItem(usbSetupKey, 'true')
    } catch {
      // Keep the acknowledgement for this page if browser storage is unavailable.
    }
    usbDialog.close()
    connect()
  }

  function connect() {
    status = ''
    void usb.connect()
  }

  function openSettings() {
    page = 'settings'
    if (!usb.settings) void usb.readSettings()
    else usb.status = ''
  }

  function disconnect() {
    usb.disconnect()
    showLive = false
    if (page === 'settings') page = 'editor'
  }

  onDestroy(usb.end)
  onMount(presets.watch)
  onMount(updates.start)
</script>

<svelte:window onpagehide={disconnect} onbeforeunload={(event) => { if (presets.unsavedDrafts) event.preventDefault() }} />
<a class="skip-link" href="#content">Skip to editor</a>

<div class="app" class:toggling-bypass={usb.controlEdits[0]?.kind === 'bypass'}>
  <header class="topbar">
    <button class="brand" aria-label="Muramasa editor" onclick={() => { page = 'editor' }}>
      <span class="brand-mark" aria-hidden="true"></span>
      <span>Muramasa</span>
    </button>

    <nav class="topnav" aria-label="Muramasa">
      <button aria-current={page === 'editor' ? 'page' : undefined} onclick={() => { page = 'editor' }}>Editor</button>
      {#if usb.session}
        <button aria-current={page === 'settings' ? 'page' : undefined} disabled={usb.busy} onclick={openSettings}>Amp settings</button>
      {/if}
      <button aria-current={page === 'library' ? 'page' : undefined} onclick={() => { page = 'library' }}>Library</button>
    </nav>

    <div class="connection">
      <span class="connection-label"><i class:online={!!usb.session}></i>{usb.session ? 'USB connected'
        : usb.unavailable ? 'USB unavailable' : 'USB disconnected'}</span>
      <button class="button connection-button" class:primary={!usb.session && !usb.unavailable}
        onclick={usb.session ? disconnect : startConnection} disabled={usb.busy}>
        {usb.session ? 'Disconnect' : usb.unavailable ? 'USB help' : usb.busy ? 'Connecting…' : 'Connect USB'}
      </button>
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar" aria-label="Preset sources">
      <div class="sidebar-model"><strong>{usb.session?.model.name ?? 'Katana MkII'}</strong></div>
      {#if usb.session}
        <AmpChannels active={showLive && page === 'editor' && !usb.needsRead ? usb.snapshot?.slot : undefined}
          model={usb.session.model} names={usb.channelNames} busy={usb.busy} onrecall={usb.recall} />
        {#if usb.channelNamesStale}
          <p class="hint" role="status">Could not refresh stored channel names.</p>
          <button class="button" type="button" disabled={usb.busy}
            onclick={() => usb.runMemoryOperation(usb.refreshChannelNames)}>Retry channel names</button>
        {/if}
      {/if}
      <div class="sidebar-group presets">
        <h2>Demo presets</h2>
        <ul role="list">
          {#each factoryTones as item (item.id)}
            <li>
              <button class:chosen={!showLive && page === 'editor' && presets.selected === item.id}
                aria-current={!showLive && page === 'editor' && presets.selected === item.id ? 'true' : undefined}
                onclick={() => openTone(item)}>
                <span class="preset-icon" aria-hidden="true"></span>{item.name}
              </button>
            </li>
          {/each}
        </ul>
      </div>
      {#if presets.library.length}
        <div class="sidebar-group presets">
          <h2>My presets</h2>
          <ul role="list">
            {#each presets.library as item (item.id)}
              <li>
                <button class:chosen={!showLive && page === 'editor' && presets.selected === item.id}
                  aria-current={!showLive && page === 'editor' && presets.selected === item.id ? 'true' : undefined}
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
      <div class="editor-status" class:needs-read={(usb.needsRead && showLive && page === 'editor')
        || (page === 'settings' && !usb.settings && !usb.busy && !!usb.status) || !!usb.unavailable} role="status">
        {page === 'settings' || showLive && page === 'editor' ? usb.status : status || usb.status || usb.unavailable}
      </div>
      {#if page === 'settings'}
        <div class="page-heading">
          <div>
            <h1>Amp settings</h1>
            <p class="page-meta">Applies to all channels and Panel.</p>
          </div>
          <button class="button" onclick={usb.readSettings} disabled={usb.busy || !usb.session}>Read settings</button>
        </div>
        {#if usb.settings && usb.session}
          <AmpSettings model={usb.session.model} settings={usb.settings} pending={usb.settingsPending} busy={usb.settingsControlsBusy}
            onedit={(block, offset, value) => usb.enqueueControl({ kind: 'settings', block, offset, value })} />
        {/if}
      {:else if page === 'library'}
        <div class="page-heading">
          <div>
            <h1>Library</h1>
            <p class="page-meta">Amp Live Sets, backups, and demo presets.</p>
          </div>
        </div>
        <LiveSets model={usb.session?.model} busy={usb.busy} names={usb.channelNames}
          oncapture={(slot) => usb.runMemoryOperation((device) => device.capturePatch(slot))}
          onwrite={usb.writeMemory}
          onpreview={usb.previewPatch}
          onbackup={(progress) => usb.runMemoryOperation((device) => device.captureMemories(progress))}
          onampbackup={(progress) => usb.runMemoryOperation((device) => device.captureAmpBackup(progress))}
          onrestore={usb.restoreBackup} />
        <DemoLibrary {presets} onopen={openTone} onstatus={(message) => { status = message }} />
      {:else if showLive}
        <div class="page-heading">
          <div>
            <p class="eyebrow">USB · Current amp sound</p>
            <h1 class="patch-title" title={usb.snapshot?.name}>{usb.snapshot?.name ?? 'Katana MkII'}</h1>
            <p class="page-meta">{usb.snapshot?.channel ?? 'Read the amp to sync the active patch.'}</p>
            {#if usb.snapshot}
              <p class="hint">Recalling a channel can replace this sound. Use Write to amp to keep it in a stored channel.</p>
            {/if}
          </div>
          <div class="page-actions">
            <button class="button patch-refresh" onclick={usb.readPatch} disabled={usb.busy || !usb.session}
              title="Reload the current sound from the amp">Refresh patch</button>
            {#if usb.snapshot && usb.session}
              <WriteCurrentPatch source={usb.snapshot} slots={usb.session.model.memorySlots} names={usb.channelNames}
                disabled={usb.busy || usb.needsRead} onwrite={usb.writeCurrentPatch}
                onstatus={(message) => { usb.status = message }} />
            {/if}
          </div>
        </div>
        {#if usb.snapshot && usb.session}
          {#if usb.snapshot.slot > 0 && !usb.needsRead}
            {#key usb.snapshot.slot}
              <ChannelPatchActions slot={usb.snapshot.slot} name={usb.channelNames[usb.snapshot.slot] || usb.snapshot.channel}
                busy={usb.busy} onstatus={(message) => { usb.status = message }}
                oncapture={(slot) => usb.runMemoryOperation((device) => device.capturePatch(slot))}
                onwrite={usb.writeMemory} onrename={usb.renameMemory} />
            {/key}
          {/if}
          <LiveEditor model={usb.session.model} snapshot={usb.snapshot} busy={usb.patchControlsBusy} pending={usb.livePending}
            bind:tempo ontoggle={usb.toggleLive}
            onedit={(block, offset, value) => usb.enqueueControl({ kind: 'patch', block, offset, value })} />
        {/if}
      {:else}
        <DemoEditor {presets} bind:tempo onstatus={(message) => { status = message }} />
      {/if}
    </main>
  </div>
  <footer class="footer">
    <span>Muramasa v{version}</span>
    <span>{page === 'settings' ? 'Global settings over USB'
      : showLive ? 'Live amp editing over USB' : 'Demo editing · No audio processing'}</span>
    {#if updates.offlineReady}<span>Offline ready</span>{/if}
    {#if updates.waitingWorker}
      <span class="update-ready" role="status">Update available
        <button class="button" type="button" onclick={updates.install}>Reload to update</button>
      </span>
    {/if}
    <button class="footer-license" type="button" onclick={() => licenseDialog.showModal()}>License &amp; source</button>
    <div class="footer-links">
      <span>Made by <a href="https://github.com/Maikuh" target="_blank" rel="noopener noreferrer"
        aria-label="Maikuh on GitHub (opens in a new tab)">Maikuh</a></span>
      <a class="footer-github" href={repositoryUrl} target="_blank" rel="noopener noreferrer"
        aria-label="Muramasa repository on GitHub (opens in a new tab)" title="View Muramasa on GitHub"></a>
    </div>
  </footer>
</div>

<dialog bind:this={licenseDialog} class="license-dialog" aria-labelledby="license-heading">
  <h2 id="license-heading">License &amp; source</h2>
  <p>Copyright © 2026 Miguel Araujo.</p>
  <p>You may share and modify Muramasa under the GNU General Public License, version 3 or later. Muramasa comes without warranty.</p>
  <ul>
    <li><a href={licenseUrl} target="_blank" rel="noopener noreferrer">Read the GPL license</a></li>
    <li><a href={sourceUrl} target="_blank" rel="noopener noreferrer">
      {sourceTag ? 'Source for this release' : 'Source repository'}
    </a></li>
    <li><a href={noticesUrl} target="_blank" rel="noopener noreferrer">GitHub mark notice</a></li>
    {#if import.meta.env.PROD}
      <li><a href="./dependency-licenses.txt" target="_blank" rel="noopener noreferrer">Bundled dependency licenses</a></li>
    {/if}
  </ul>
  <div class="page-actions">
    <button class="button" type="button" onclick={() => licenseDialog.close()}>Close</button>
  </div>
</dialog>

<dialog class="usb-dialog" bind:this={usbDialog} aria-labelledby="usb-heading">
  <h2 id="usb-heading">Connect your Katana</h2>
  {#if usb.unavailable}
    <p>{usb.unavailable}</p>
    <p>You can still edit and save demo presets in this browser.</p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => usbDialog.close()}>Close</button>
    </div>
  {:else}
    <p>Connect the powered amp over USB and close BOSS Tone Studio or any other amp editor.</p>
    <p>Muramasa uses MIDI with System Exclusive (SysEx) to read and edit your amp. Allow access when your browser asks. Firefox may also ask you to approve a site permission add-on.</p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => usbDialog.close()}>Cancel</button>
      <button class="button primary" type="button" onclick={confirmUsbSetup}>Connect USB</button>
    </div>
  {/if}
</dialog>
