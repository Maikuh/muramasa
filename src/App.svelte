<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import licenseUrl from '../LICENSE.txt?url'
  import { version } from '../package.json'
  import Alerts from './Alerts.svelte'
  import AmpChannels from './AmpChannels.svelte'
  import AmpSettings from './AmpSettings.svelte'
  import ChannelPatchActions from './ChannelPatchActions.svelte'
  import LiveEditor from './LiveEditor.svelte'
  import LiveSets from './LiveSets.svelte'
  import MidiPortPicker from './MidiPortPicker.svelte'
  import Toast from './Toast.svelte'
  import WriteCurrentPatch from './WriteCurrentPatch.svelte'
  import { AppUpdates } from './lib/app-updates.svelte.ts'
  import { channels, isExperimental } from './lib/katana-model.ts'
  import { Notices } from './lib/notices.svelte.ts'
  import type { Alert } from './lib/notices.svelte.ts'
  import type { TempoSettings } from './lib/tempo.ts'
  import { UsbConnection } from './lib/usb-connection.svelte.ts'

  const usbSetupKey = 'muramasa.usb-setup-acknowledged.v1'
  const repositoryUrl = 'https://github.com/Maikuh/muramasa'
  const sourceTag = import.meta.env.VITE_SOURCE_TAG
  const sourceUrl = sourceTag ? `${repositoryUrl}/tree/${encodeURIComponent(sourceTag)}` : repositoryUrl

  const updates = new AppUpdates()
  const notices = new Notices()
  const reportAmp = notices.reporter('amp')
  const usb = new UsbConnection(() => {
    page = 'editor'
  }, notices)
  type Page = 'editor' | 'library' | 'settings'
  let page = $state<Page>('editor')
  let content: HTMLElement
  let licenseDialog: HTMLDialogElement
  let usbDialog: HTMLDialogElement
  let discardDialog: HTMLDialogElement
  let experimentalDialog: HTMLDialogElement
  let pendingRecall = $state<{ slot: number; reload: boolean }>()
  const connectLabel = $derived(
    usb.session ? 'Disconnect' : usb.unavailable ? 'USB help' : usb.busy ? 'Connecting…' : 'Connect USB',
  )
  let usbSetupAcknowledged = readUsbSetupAcknowledgement()
  let tempo = $state<TempoSettings>({ bpm: 120, divisions: { delay1: 1, delay2: 0.75 } })

  function readUsbSetupAcknowledgement() {
    try {
      return localStorage.getItem(usbSetupKey) === 'true'
    } catch {
      return false
    }
  }

  function startConnection() {
    if (usb.unavailable || !usbSetupAcknowledged) usbDialog.showModal()
    else void connect()
  }

  function confirmUsbSetup() {
    usbSetupAcknowledged = true
    try {
      localStorage.setItem(usbSetupKey, 'true')
    } catch {
      // Keep the acknowledgement for this page if browser storage is unavailable.
    }
    usbDialog.close()
    void connect()
  }

  async function connect() {
    await usb.connect()
    if (usb.session && isExperimental(usb.session.model)) experimentalDialog.showModal()
  }

  function warnBeforeLeaving(event: BeforeUnloadEvent) {
    if (usb.writingMemory) event.preventDefault()
  }

  // The Library shows its own progress while it is open.
  const pageStatus = $derived(page === 'library' && notices.status?.area !== 'amp' ? '' : notices.status?.message)
  let alertsHeight = $state(0)

  function alertAction({ key }: Alert) {
    if (key === 'connection' && !usb.session) return { label: 'Reconnect', disabled: usb.busy, run: startConnection }
    if (key === 'patch' && usb.needsRead) return { label: 'Refresh', disabled: usb.busy, run: usb.readPatch }
    if (key === 'settings' && usb.session) return { label: 'Read again', disabled: usb.busy, run: usb.readSettings }
  }

  // Closing a notice removes the focused button, so keep keyboard users in the page.
  function dismiss(remove: () => void) {
    remove()
    content.focus({ preventScroll: true })
  }

  // A finished operation's status belongs to the page it ran on.
  function navigate(next: Page) {
    if (next === page) return
    page = next
    if (!usb.busy) notices.clearStatus()
  }

  function openSettings() {
    navigate('settings')
    if (!usb.settings) void usb.readSettings()
  }

  function requestRecall(slot: number) {
    // Selecting the active channel with unsaved edits offers to reload its stored sound.
    const reload = slot === usb.snapshot?.slot && !usb.needsRead
    if (usb.edited && !usb.needsRead) {
      pendingRecall = { slot, reload }
      discardDialog.showModal()
    } else if (!reload) void usb.recall(slot)
  }

  function confirmRecall(event: SubmitEvent) {
    event.preventDefault()
    const target = pendingRecall
    discardDialog.close()
    if (target) void usb.recall(target.slot, target.reload)
  }

  // Amp settings needs an amp, however the connection ended. Its alert stays.
  $effect(() => {
    if (page === 'settings' && !usb.session) page = 'editor'
  })

  onDestroy(usb.end)
  onMount(updates.start)
</script>

<svelte:window onpagehide={usb.disconnect} onbeforeunload={warnBeforeLeaving} />
<a class="skip-link" href="#content">Skip to editor</a>

<div
  class="app"
  class:toggling-bypass={usb.controlEdits[0]?.kind === 'bypass'}
  style:--alerts-height="{alertsHeight}px"
>
  <header class="topbar">
    <button class="brand" aria-label="Muramasa editor" onclick={() => navigate('editor')}>
      <span class="brand-mark" aria-hidden="true"></span>
      <span>Muramasa</span>
    </button>

    <nav class="topnav" aria-label="Muramasa">
      <button aria-current={page === 'editor' ? 'page' : undefined} onclick={() => navigate('editor')}>Editor</button>
      {#if usb.session}
        <button aria-current={page === 'settings' ? 'page' : undefined} disabled={usb.busy} onclick={openSettings}>
          Amp settings
        </button>
      {/if}
      <button aria-current={page === 'library' ? 'page' : undefined} onclick={() => navigate('library')}>
        Library
      </button>
    </nav>

    <div class="connection">
      <span class="connection-label">
        <i class:online={!!usb.session} aria-hidden="true"></i><span class="connection-text">
          {usb.session
            ? `${usb.session.model.name} connected`
            : usb.unavailable
              ? 'USB unavailable'
              : 'USB disconnected'}
        </span>
      </span>
      <button
        class="button connection-button"
        class:primary={!usb.session && !usb.unavailable}
        onclick={usb.session ? usb.disconnect : startConnection}
        disabled={usb.busy}
      >
        {connectLabel}
      </button>
    </div>
  </header>

  <div class="alerts" bind:offsetHeight={alertsHeight}>
    <Alerts alerts={notices.alerts} action={alertAction} ondismiss={({ key }) => dismiss(() => notices.clear(key))} />
  </div>

  <div class="layout">
    <aside class="sidebar" aria-label="Preset sources">
      <div class="sidebar-model"><strong>{usb.session?.model.name ?? 'Katana'}</strong></div>
      {#if usb.session && isExperimental(usb.session.model)}
        <p class="hint warning">Experimental support</p>
      {/if}
      {#if usb.session}
        <AmpChannels
          active={page === 'editor' && !usb.needsRead ? usb.snapshot?.slot : undefined}
          pending={usb.recalling}
          model={usb.session.model}
          names={usb.channelNames}
          busy={usb.busy}
          onrecall={requestRecall}
        />
        {#if usb.channelNamesStale}
          <p class="hint warning" role="status">Could not refresh stored channel names.</p>
          <button
            class="button"
            type="button"
            disabled={usb.busy}
            onclick={() => usb.runMemoryOperation(usb.refreshChannelNames)}
          >
            Retry channel names
          </button>
        {/if}
      {/if}
      {#if !usb.session}
        <p class="sidebar-note">Connect USB to see the amp’s stored channels.</p>
      {/if}
    </aside>

    <main id="content" tabindex="-1" bind:this={content}>
      <div class="editor-status" class:warning={!pageStatus && !!usb.unavailable} role="status">
        {pageStatus || usb.unavailable}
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
          <AmpSettings
            model={usb.session.model}
            settings={usb.settings}
            pending={usb.settingsPending}
            busy={usb.settingsControlsBusy}
            onedit={(block, offset, value) => usb.enqueueControl({ kind: 'settings', block, offset, value })}
          />
        {/if}
      {:else if page === 'library'}
        <div class="page-heading">
          <div>
            <h1>Library</h1>
            <p class="page-meta">Amp Live Sets, patch files, and backups.</p>
          </div>
        </div>
        <LiveSets
          model={usb.session?.model}
          busy={usb.busy}
          names={usb.channelNames}
          oncapture={(slot) => usb.runMemoryOperation((device) => device.capturePatch(slot))}
          onwrite={usb.writeMemory}
          onpreview={usb.previewPatch}
          onbackup={(progress) => usb.runMemoryOperation((device) => device.captureMemories(progress))}
          onampbackup={(progress) => usb.runMemoryOperation((device) => device.captureAmpBackup(progress))}
          onrestore={usb.restoreBackup}
          {notices}
        />
      {:else if usb.session}
        <div class="page-heading">
          <div>
            <p class="eyebrow">USB · Current amp sound</p>
            <h1 class="patch-title" title={usb.snapshot?.name}>{usb.snapshot?.name ?? 'Katana'}</h1>
            <p class="page-meta">
              {usb.snapshot?.channel ?? 'Read the amp to sync the active patch.'}
              {#if usb.edited}
                <span
                  class="edited-badge"
                  title="Recalling a channel replaces this sound. Use Write to amp to keep it in a stored channel."
                >
                  Unsaved edits
                </span>
              {/if}
            </p>
          </div>
          <div class="page-actions">
            <button
              class="button patch-refresh"
              onclick={usb.readPatch}
              disabled={usb.busy || !usb.session}
              title="Reload the current sound from the amp"
            >
              Refresh patch
            </button>
            {#if usb.snapshot && usb.snapshot.slot > 0 && !usb.needsRead}
              {#key usb.snapshot.slot}
                <ChannelPatchActions
                  model={usb.session.model}
                  slot={usb.snapshot.slot}
                  name={usb.channelNames[usb.snapshot.slot] || usb.snapshot.channel}
                  busy={usb.busy}
                  report={reportAmp}
                  oncapture={(slot) => usb.runMemoryOperation((device) => device.capturePatch(slot))}
                  onwrite={usb.writeMemory}
                  onrename={usb.renameMemory}
                />
              {/key}
            {/if}
            {#if usb.snapshot && usb.session}
              <WriteCurrentPatch
                model={usb.session.model}
                source={usb.snapshot}
                slots={usb.session.model.memorySlots}
                names={usb.channelNames}
                disabled={usb.busy || usb.needsRead}
                onwrite={usb.writeCurrentPatch}
                report={reportAmp}
              />
            {/if}
          </div>
        </div>
        {#if usb.snapshot && usb.session}
          <LiveEditor
            model={usb.session.model}
            snapshot={usb.snapshot}
            busy={usb.patchControlsBusy}
            pending={usb.livePending}
            bind:tempo
            ontoggle={usb.toggleLive}
            onedit={(block, offset, value) => usb.enqueueControl({ kind: 'patch', block, offset, value })}
          />
        {/if}
      {:else}
        <div class="page-heading">
          <div>
            <h1>Connect your Katana</h1>
            <p class="page-meta">
              Edit the sound your Katana is playing, its stored channels, and amp-wide settings over USB.
            </p>
          </div>
        </div>
        <section class="inspector connect-panel" aria-label="Get started">
          <p>Connect the powered amp with a USB cable and close BOSS Tone Studio or any other amp editor.</p>
          <p>
            Without an amp you can still organize Live Sets and open <code>.tsl</code> and <code>.alb</code> files in the
            Library.
          </p>
          <div class="page-actions">
            <button class="button" onclick={() => navigate('library')}>Open Library</button>
            <button class="button primary" onclick={startConnection} disabled={usb.busy}>
              {usb.unavailable ? 'USB help' : usb.busy ? 'Connecting…' : 'Connect amp'}
            </button>
          </div>
        </section>
      {/if}
    </main>
  </div>
  <footer class="footer">
    <span>Muramasa v{version}</span>
    <span>
      {page === 'settings'
        ? 'Global settings over USB'
        : usb.session
          ? 'Live amp editing over USB'
          : 'No amp connected'}
    </span>
    {#if updates.offlineReady}<span>Offline ready</span>{/if}
    {#if updates.waitingWorker}
      <span class="update-ready" role="status">
        Update available
        <button class="button" type="button" onclick={updates.install}>Reload to update</button>
      </span>
    {/if}
    <button class="footer-license" type="button" onclick={() => licenseDialog.showModal()}>License &amp; source</button>
    <div class="footer-links">
      <span>
        Made by <a
          href="https://github.com/Maikuh"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Maikuh on GitHub (opens in a new tab)"
        >
          Maikuh
        </a>
      </span>
      <a
        class="footer-github"
        href={repositoryUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Muramasa repository on GitHub (opens in a new tab)"
        title="View Muramasa on GitHub"
      ></a>
    </div>
  </footer>
</div>

<div class="toasts" role="status" aria-label="Notifications" aria-atomic="false">
  {#each notices.toasts as toast (toast.id)}
    <Toast
      message={toast.message}
      onexpire={() => notices.dismissToast(toast.id)}
      ondismiss={() => dismiss(() => notices.dismissToast(toast.id))}
    />
  {/each}
</div>

<dialog bind:this={licenseDialog} class="license-dialog" aria-labelledby="license-heading">
  <h2 id="license-heading">License &amp; source</h2>
  <p>Copyright © 2026 Miguel Araujo.</p>
  <p>
    You may share and modify Muramasa under the GNU General Public License, version 3 or later. Muramasa comes without
    warranty.
  </p>
  <ul>
    <li><a href={licenseUrl} target="_blank" rel="noopener noreferrer">Read the GPL license</a></li>
    <li>
      <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
        {sourceTag ? 'Source for this release' : 'Source repository'}
      </a>
    </li>
    {#if import.meta.env.PROD}
      <li>
        <a href="./dependency-licenses.txt" target="_blank" rel="noopener noreferrer">Bundled dependency licenses</a>
      </li>
    {/if}
  </ul>
  <div class="page-actions">
    <button class="button" type="button" onclick={() => licenseDialog.close()}>Close</button>
  </div>
</dialog>

{#if usb.portRequest}
  {#key usb.portRequest}
    <MidiPortPicker request={usb.portRequest} />
  {/key}
{/if}

<dialog bind:this={discardDialog} aria-labelledby="discard-heading" onclose={() => (pendingRecall = undefined)}>
  <h2 id="discard-heading">Discard unsaved edits?</h2>
  <form onsubmit={confirmRecall}>
    <p class="hint">
      {pendingRecall?.reload ? 'Reloading' : 'Recalling'}
      {pendingRecall ? channels[pendingRecall.slot] : 'a channel'} replaces the sound you edited{pendingRecall?.reload
        ? ' with its stored version'
        : ''}. Use Write to amp first to keep it in a stored channel.
    </p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => discardDialog.close()}>Keep editing</button>
      <button class="button danger" type="submit">
        {pendingRecall?.reload ? 'Discard and reload' : 'Discard and recall'}
      </button>
    </div>
  </form>
</dialog>

<dialog bind:this={experimentalDialog} aria-labelledby="experimental-heading">
  <h2 id="experimental-heading">Experimental support</h2>
  {#if usb.session}
    <p>
      Muramasa supports the {usb.session.model.name} experimentally.
      {usb.session.model.family === 'gen3'
        ? 'Its support follows Gen 3 Tone Studio’s address map and hasn’t been tested on an amp yet.'
        : 'Its support has been tested with simulated MIDI, not on an amp.'}
    </p>
    <p>
      Download a backup from <strong>Library → Amp backup</strong> before writing memories. Muramasa asks you to confirm each
      write. If something looks wrong, report it with the browser console’s Verbose messages.
    </p>
  {/if}
  <div class="page-actions">
    <button class="button primary" type="button" onclick={() => experimentalDialog.close()}>Continue</button>
  </div>
</dialog>

<dialog class="usb-dialog" bind:this={usbDialog} aria-labelledby="usb-heading">
  <h2 id="usb-heading">Connect your Katana</h2>
  {#if usb.unavailable}
    <p>{usb.unavailable}</p>
    <p>You can still manage Live Sets and patch files in the Library.</p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => usbDialog.close()}>Close</button>
    </div>
  {:else}
    <p>Connect the powered amp over USB and close BOSS Tone Studio or any other amp editor.</p>
    <p>
      Muramasa uses MIDI with System Exclusive (SysEx) to read and edit your amp. Allow access when your browser asks.
      Firefox may also ask you to approve a site permission add-on.
    </p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => usbDialog.close()}>Cancel</button>
      <button class="button primary" type="button" onclick={confirmUsbSetup}>Connect USB</button>
    </div>
  {/if}
</dialog>
