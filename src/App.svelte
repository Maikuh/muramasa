<script lang="ts">
  import { errorMessage } from './lib/text.ts'
  import { onDestroy, onMount } from 'svelte'
  import licenseUrl from '../LICENSE.txt?url'
  import noticesUrl from '../THIRD_PARTY_NOTICES.txt?url&no-inline'
  import { version } from '../package.json'
  import { backupSettingTitles } from './lib/amp-backup.ts'
  import type { BackupRestore } from './lib/amp-backup.ts'
  import AmpChannels from './AmpChannels.svelte'
  import AmpSettings from './AmpSettings.svelte'
  import ChannelPatchActions from './ChannelPatchActions.svelte'
  import ChainTile from './ChainTile.svelte'
  import KnobControl from './KnobControl.svelte'
  import LiveEditor from './LiveEditor.svelte'
  import LibraryRecovery from './LibraryRecovery.svelte'
  import LiveSets from './LiveSets.svelte'
  import PowerButton from './PowerButton.svelte'
  import TempoPanel from './TempoPanel.svelte'
  import WriteCurrentPatch from './WriteCurrentPatch.svelte'
  import { EditRejectedError, KatanaSession, usbUnavailableReason } from './lib/katana.ts'
  import { channels } from './lib/katana-model.ts'
  import type { Snapshot } from './lib/katana.ts'
  import { libraryId } from './lib/live-sets.ts'
  import { bypassOffset, controlNeedsFullPatch, regions, signalChain } from './lib/mkii.ts'
  import type { BypassBlock, LiveBlock, SystemSection, SystemSettings } from './lib/mkii.ts'
  import { patchImageName } from './lib/patch-image.ts'
  import type { PatchImage } from './lib/patch-image.ts'
  import { planPatchRefresh } from './lib/patch-sync.ts'
  import { unpack7 } from './lib/sysex.ts'
  import type { TempoSettings } from './lib/tempo.ts'
  import { blocks, blockIds, defaultNoise, factoryTones, demoLibrary } from './lib/tones.ts'
  import type { BlockId, Tone } from './lib/tones.ts'

  const usbSetupKey = 'muramasa.usb-setup-acknowledged.v1'
  const repositoryUrl = 'https://github.com/Maikuh/muramasa'
  const sourceTag = import.meta.env.VITE_SOURCE_TAG
  const sourceUrl = sourceTag ? `${repositoryUrl}/tree/${encodeURIComponent(sourceTag)}` : repositoryUrl

  let savedLibrary = $state.raw(demoLibrary.read())
  const library = $derived(savedLibrary.items)
  let savingTone = $state(false)
  let drafts = $state<Record<string, Tone>>({})
  let selected = $state(factoryTones[0].id)
  let block = $state<BlockId>('amp')
  let showNoise = $state(false)
  let page = $state<'editor' | 'library' | 'settings'>('editor')
  let search = $state('')
  let saveDialog: HTMLDialogElement
  let deleteDialog: HTMLDialogElement
  let saveMode = $state<'copy' | 'rename'>('copy')
  let licenseDialog: HTMLDialogElement
  let usbDialog: HTMLDialogElement
  let saveName = $state('')
  let saveError = $state('')
  let status = $state('')
  let usbStatus = $state('')
  let usbBusy = $state(false)
  let usbNeedsRead = $state(false)
  let usbSetupAcknowledged = readUsbSetupAcknowledgement()
  let offlineReady = $state(false)
  let waitingWorker = $state<ServiceWorker>()
  let tempo = $state<TempoSettings>({ bpm: 120, divisions: { delay1: 1, delay2: 0.75 } })
  let snapshot = $state<Snapshot>()
  let settings = $state<SystemSettings>()
  type ControlEdit =
    | { kind: 'patch'; block: LiveBlock; offset: number; value: number }
    | { kind: 'bypass'; block: BypassBlock; offset: number; value: number }
    | { kind: 'settings'; block: SystemSection; offset: number; value: number }
  let controlEdits = $state.raw<ControlEdit[]>([])
  const livePending = $derived.by(() => {
    const pending: Partial<Record<LiveBlock, Record<number, number>>> = {}
    for (const edit of controlEdits) {
      if (edit.kind !== 'settings' && (edit.kind === 'bypass' || !controlNeedsFullPatch(edit.block, edit.offset))) {
        (pending[edit.block] ??= {})[edit.offset] = edit.value
      }
    }
    return pending
  })
  const settingsPending = $derived.by(() => {
    const pending: Partial<Record<SystemSection, Record<number, number>>> = {}
    for (const edit of controlEdits) {
      if (edit.kind === 'settings') (pending[edit.block] ??= {})[edit.offset] = edit.value
    }
    return pending
  })
  const patchControlsBusy = $derived(usbNeedsRead || (usbBusy && (
    !controlEdits.length || controlEdits[0].kind === 'settings' ||
    controlEdits.some((edit) => edit.kind === 'patch' && controlNeedsFullPatch(edit.block, edit.offset))
  )))
  const settingsControlsBusy = $derived(usbBusy && controlEdits[0]?.kind !== 'settings')
  let channelNames = $state<string[]>([])
  let channelNamesStale = $state(false)
  let showLive = $state(false)
  let session = $state<KatanaSession>()
  let patchSyncTimer: number | undefined
  const usbUnavailable = usbUnavailableReason()
  const ownTone = $derived(library.find((item) => item.id === selected))
  const original = $derived(ownTone ?? factoryTones.find((item) => item.id === selected) ?? factoryTones[0])
  const tone = $derived(drafts[selected] ?? original)
  const current = $derived(tone.blocks[block])
  const noise = $derived(tone.noise ?? defaultNoise)
  const demoChain = $derived(signalChain([tone.chainPattern ?? 0, 0, 0, 0]).filter(
    (node): node is BlockId => blockIds.some((id) => id === node),
  ))
  const demoDelay = $derived(!showNoise && (block === 'delay1' || block === 'delay2') ? block : undefined)
  const changed = $derived(JSON.stringify(tone) !== JSON.stringify(original))
  const unsavedDrafts = $derived(Object.entries(drafts).some(([id, draft]) => {
    const saved = library.find((item) => item.id === id) ?? factoryTones.find((item) => item.id === id)
    return JSON.stringify(draft) !== JSON.stringify(saved)
  }))
  const filtered = $derived([...factoryTones, ...library].filter(
    (item) => item.name.toLowerCase().includes(search.trim().toLowerCase()),
  ))

  function openTone(item: Tone) {
    selected = item.id
    block = 'amp'
    showNoise = false
    page = 'editor'
    showLive = false
    status = ''
  }

  function updateNoise(patch: Partial<typeof defaultNoise>) {
    drafts[selected] = { ...tone, noise: { ...noise, ...patch } }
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

  function openSave(mode: 'copy' | 'rename') {
    saveMode = mode
    saveName = mode === 'rename' ? original.name : tone.name
    saveError = ''
    saveDialog.showModal()
  }

  async function saveTone(event: SubmitEvent) {
    event.preventDefault()
    if (savingTone) return
    const name = saveName.trim()
    if (!name) {
      saveError = 'Enter a name for this preset.'
      return
    }
    savingTone = true
    try {
      if (saveMode === 'rename') {
        const id = selected
        savedLibrary = await demoLibrary.save(savedLibrary, library.map((item) => item.id === id ? { ...item, name } : item))
        if (drafts[id]) drafts[id] = { ...drafts[id], name }
        status = `Renamed the preset to “${name}”.`
        saveDialog.close()
        return
      }
      const id = libraryId()
      const copy: Tone = { ...tone, name, id }
      const next = [...library, copy]
      savedLibrary = await demoLibrary.save(savedLibrary, next)
      selected = copy.id
      status = `Saved “${name}” in this browser.`
      saveDialog.close()
    } catch (error) {
      savedLibrary = demoLibrary.read()
      saveError = errorMessage(error, 'The browser could not save this preset.')
    } finally {
      savingTone = false
    }
  }

  async function saveChanges() {
    if (savingTone) return
    const id = selected
    const draft = drafts[id]
    const edited = tone
    const next = library.map((item) => item.id === id ? edited : item)
    savingTone = true
    try {
      savedLibrary = await demoLibrary.save(savedLibrary, next)
      if (drafts[id] === draft) delete drafts[id]
      status = `Saved “${edited.name}” in this browser.`
    } catch (error) {
      savedLibrary = demoLibrary.read()
      status = errorMessage(error, 'The browser could not save this preset.')
    } finally {
      savingTone = false
    }
  }

  async function deleteTone(event: SubmitEvent) {
    event.preventDefault()
    if (savingTone || !ownTone) return
    const { id, name } = ownTone
    savingTone = true
    try {
      savedLibrary = await demoLibrary.save(savedLibrary, library.filter((item) => item.id !== id))
      delete drafts[id]
      selected = factoryTones[0].id
      status = `Deleted “${name}” from this browser.`
      deleteDialog.close()
    } catch (error) {
      savedLibrary = demoLibrary.read()
      status = errorMessage(error, 'The browser could not delete this preset.')
      deleteDialog.close()
    } finally {
      savingTone = false
    }
  }

  async function recoverDemoLibrary() {
    try {
      savedLibrary = await demoLibrary.save(savedLibrary, library, true)
      status = 'Kept the readable demo presets.'
    } catch (error) {
      savedLibrary = demoLibrary.read()
      status = errorText(error)
    }
  }

  function errorText(error: unknown) {
    return errorMessage(error, 'The Katana connection failed.')
  }

  const patchUpdates = new Map<number, number>()
  const channelUpdates = new Set<number>()

  function clearPatchUpdates() {
    patchUpdates.clear()
    channelUpdates.clear()
  }

  function endSession() {
    clearPatchUpdates()
    window.clearTimeout(patchSyncTimer)
    patchSyncTimer = undefined
    session?.close()
    session = undefined
    snapshot = undefined
    usbNeedsRead = false
    controlEdits = []
    settings = undefined
    channelNames = []
    channelNamesStale = false
  }

  function readUsbSetupAcknowledgement() {
    try {
      return localStorage.getItem(usbSetupKey) === 'true'
    } catch {
      return false
    }
  }

  function startConnection() {
    if (usbUnavailable || !usbSetupAcknowledged) usbDialog.showModal()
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
    usbBusy = true
    usbStatus = ''
    status = ''
    try {
      let connected: KatanaSession | undefined
      connected = await KatanaSession.connect(() => {
        if (!connected || session !== connected) return
        endSession()
        usbStatus = 'The USB connection ended. Reconnect the Katana to continue.'
      }, (offset, data) => {
        if (connected && session === connected) schedulePatchSync(offset, data)
      }, () => {
        // A full read covers earlier notices. Keep notices received during the read.
        if (connected && session === connected) clearPatchUpdates()
      })
      session = connected
      snapshot = await connected.snapshot()
      channelNames = await connected.channelNames()
      showLive = true
      page = 'editor'
    } catch (error) {
      endSession()
      usbStatus = errorText(error)
    } finally {
      usbBusy = false
      queuePatchSync()
    }
  }

  async function runUsb(action: (device: KatanaSession) => Promise<void>, scope: 'patch' | 'settings' | 'sync' = 'patch') {
    if (!session || usbBusy) return
    usbBusy = true
    if (scope !== 'sync') usbStatus = ''
    try {
      await action(session)
      if (scope === 'patch') usbNeedsRead = false
    } catch (error) {
      if (error instanceof EditRejectedError) {
        // Nothing reached the amp, so the current readback stays valid.
      } else if (scope === 'settings') settings = undefined
      else usbNeedsRead = !!session
      usbStatus = errorText(error)
    } finally {
      usbBusy = false
      queuePatchSync()
    }
  }

  function readSettings() {
    return runUsb(async (device) => {
      settings = await device.settings()
      usbStatus = 'Read amp settings.'
    }, 'settings')
  }

  function openSettings() {
    page = 'settings'
    if (!settings) void readSettings()
    else usbStatus = ''
  }

  function readPatch() {
    return runUsb(async (device) => {
      snapshot = await device.snapshot()
      usbStatus = 'Read the current patch from the amp.'
    })
  }

  async function runMemoryOperation<T>(operation: (device: KatanaSession) => Promise<T>, refreshNames?: 'always' | 'on-error') {
    const device = session
    if (!device || usbBusy) throw new Error('Connect the Katana and wait for other USB operations to finish.')
    usbBusy = true
    try {
      return await operation(device)
    } catch (error) {
      if (refreshNames === 'on-error' && session === device) await refreshChannelNames(device)
      throw error
    } finally {
      try {
        if (refreshNames === 'always' && session === device) await refreshChannelNames(device)
      } finally {
        usbBusy = false
        queuePatchSync()
      }
    }
  }

  async function refreshChannelNames(device: KatanaSession) {
    try {
      const names = await device.channelNames()
      if (session !== device) return
      channelNames = names
      channelNamesStale = false
    } catch {
      if (session === device) channelNamesStale = true
    }
  }

  async function writeMemory(slot: number, image: PatchImage, expectedName: string) {
    await runMemoryOperation(async (device) => {
      const verified = await device.writeMemory(slot, image, expectedName)
      if (session === device) channelNames[slot] = patchImageName(verified) || channels[slot]
      await refreshActiveSlot(device, [slot])
    }, 'on-error')
  }

  async function writeCurrentPatch(sourceSlot: number, slot: number, name: string, expectedName: string) {
    await runMemoryOperation(async (device) => {
      const verified = await device.writeCurrentPatch(sourceSlot, slot, name, expectedName)
      if (session === device) channelNames[slot] = patchImageName(verified) || channels[slot]
      await refreshActiveSlot(device, [slot])
    }, 'on-error')
  }

  // Reread the sound in the editor when a write may have replaced the slot it shows.
  async function refreshActiveSlot(device: KatanaSession, slots: readonly number[]) {
    if (session !== device || !snapshot || !slots.includes(snapshot.slot)) return
    try {
      const current = await device.snapshot()
      if (session === device) snapshot = current
    } catch {
      if (session === device) usbNeedsRead = true
    }
  }

  async function renameMemory(slot: number, name: string, expectedName: string) {
    await runMemoryOperation(async (device) => {
      const verified = await device.renameMemory(slot, name, expectedName)
      if (session === device) channelNames[slot] = verified
    }, 'on-error')
  }

  function restoreBackup(backup: BackupRestore, names: string[], progress: (message: string) => void) {
    return runMemoryOperation(async (device) => {
      try {
        await device.restoreAmpBackup(backup, names,
          (slot) => progress(`Verified ${channels[slot]}…`),
          (section) => progress(`Verified ${backupSettingTitles[section]}…`),
        )
      } finally {
        await refreshActiveSlot(device, backup.patches.map(({ slot }) => slot))
        if (backup.settings && Object.keys(backup.settings).length) {
          settings = undefined
        }
      }
    }, backup.patches.length ? 'always' : undefined)
  }

  function previewPatch(image: PatchImage) {
    const expected = snapshot
    if (!session || !expected || usbBusy) return
    showLive = true
    page = 'editor'
    void runUsb(async (device) => {
      snapshot = await device.previewPatch(image, expected.slot)
      usbStatus = 'Loaded the Live Set tone into the temporary patch.'
    })
  }

  function schedulePatchSync(offset: number | undefined, data: Uint8Array) {
    if (offset === undefined) {
      if (data.length === 2) channelUpdates.add(unpack7(data))
    } else {
      data.forEach((value, index) => patchUpdates.set(offset + index, value))
    }
    queuePatchSync()
  }

  function queuePatchSync() {
    const device = session
    if (!device || !(patchUpdates.size || channelUpdates.size) || usbBusy || usbNeedsRead
      || patchSyncTimer !== undefined || !snapshot) return
    patchSyncTimer = window.setTimeout(() => {
      patchSyncTimer = undefined
      const previous = snapshot
      if (session !== device || !previous || usbNeedsRead || usbBusy) return
      const refresh = planPatchRefresh(previous, device.model, channelUpdates, patchUpdates)
      clearPatchUpdates()
      if (refresh !== 'snapshot' && !refresh.length) return
      void runUsb(async () => {
        const current = refresh === 'snapshot' ? await device.snapshot() : await device.refreshBlocks(previous, refresh)
        snapshot = current
        if (current.slot !== previous.slot) usbStatus = `Recalled ${current.channel} on the amp.`
      }, 'sync')
    }, 180)
  }

  function recall(slot: number, midiChannel?: number) {
    if (!session || usbBusy) return
    showLive = true
    page = 'editor'
    if (slot === snapshot?.slot && !usbNeedsRead) return
    return runUsb(async (device) => {
      snapshot = await device.recall(slot, midiChannel)
      usbStatus = `Recalled ${snapshot.channel}.`
    })
  }

  function enqueueControl(edit: ControlEdit) {
    if (!session || (edit.kind === 'settings' ? !settings || settingsControlsBusy : !snapshot || patchControlsBusy)) return
    const tail = controlEdits.at(-1)
    // Replace an unsent edit to the same control without reordering other controls.
    const sameControl = tail?.kind === edit.kind && tail.block === edit.block && tail.offset === edit.offset
    if (sameControl && tail.value === edit.value) return
    const replace = controlEdits.length > 1 && sameControl
    controlEdits = [...(replace ? controlEdits.slice(0, -1) : controlEdits), edit]
    if (usbBusy) return

    void runUsb(async (device) => {
      usbStatus = 'Updating amp…'
      try {
        while (session === device && controlEdits.length) {
          const next = controlEdits[0]
          if (next.kind === 'settings' && settings) {
            const verified = await device.applySettings(next.block, { [next.offset]: next.value }, settings[next.block])
            if (session === device) settings = { ...settings, [next.block]: verified }
          } else if (next.kind !== 'settings' && snapshot) {
            const verified = next.kind === 'bypass'
              ? await device.setBlockEnabled(next.block, Boolean(next.value), snapshot)
              : await device.applyControl(next.block, next.offset, next.value, snapshot)
            if (session === device) snapshot = verified
          }
          controlEdits = controlEdits.slice(1)
        }
        if (session === device) usbStatus = 'Changes verified on the amp.'
      } finally {
        controlEdits = []
      }
    }, edit.kind === 'settings' ? 'settings' : 'patch')
  }

  function toggleLive(block: BypassBlock) {
    if (!snapshot) return
    const current = livePending[block]?.[bypassOffset] ?? snapshot.patch[block][bypassOffset]
    enqueueControl({ kind: 'bypass', block, offset: bypassOffset, value: Number(current === 0) })
  }

  function disconnect() {
    endSession()
    showLive = false
    if (page === 'settings') page = 'editor'
    usbStatus = ''
  }

  onDestroy(endSession)

  onMount(() => demoLibrary.watch(() => { savedLibrary = demoLibrary.read() }))

  onMount(() => {
    if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return
    const workerUrl = new URL('service-worker.js', document.baseURI)
    let registration: ServiceWorkerRegistration | undefined
    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registration?.update().catch(() => {})
    }
    void navigator.serviceWorker.register(workerUrl)
      .then((registered) => {
        registration = registered
        watchForUpdate(registered)
        return navigator.serviceWorker.ready
      })
      .then(async (ready) => {
        // Offline reloads need the worker to control this page, which can lag behind activation.
        if (!navigator.serviceWorker.controller) {
          await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
        }
        offlineReady = ready.scope === new URL('./', workerUrl).href
      })
      .catch(() => { offlineReady = false })
    document.addEventListener('visibilitychange', checkForUpdate)
    return () => document.removeEventListener('visibilitychange', checkForUpdate)
  })

  function watchForUpdate(registration: ServiceWorkerRegistration) {
    // Only a worker that waits behind an active one is an update. The first install is not.
    const offer = () => {
      if (registration.waiting && navigator.serviceWorker.controller) waitingWorker = registration.waiting
    }
    offer()
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', offer)
    })
  }

  function installUpdate() {
    const worker = waitingWorker
    if (!worker) return
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    worker.postMessage('skip-waiting')
  }
</script>

<svelte:window onpagehide={disconnect} onbeforeunload={(event) => { if (unsavedDrafts) event.preventDefault() }} />
<a class="skip-link" href="#content">Skip to editor</a>

<div class="app" class:toggling-bypass={controlEdits[0]?.kind === 'bypass'}>
  <header class="topbar">
    <button class="brand" aria-label="Muramasa editor" onclick={() => { page = 'editor' }}>
      <span class="brand-mark" aria-hidden="true"></span>
      <span>Muramasa</span>
    </button>

    <nav class="topnav" aria-label="Muramasa">
      <button aria-current={page === 'editor' ? 'page' : undefined} onclick={() => { page = 'editor' }}>Editor</button>
      {#if session}
        <button aria-current={page === 'settings' ? 'page' : undefined} disabled={usbBusy} onclick={openSettings}>Amp settings</button>
      {/if}
      <button aria-current={page === 'library' ? 'page' : undefined} onclick={() => { page = 'library' }}>Library</button>
    </nav>

    <div class="connection">
      <span class="connection-label"><i class:online={!!session}></i>{session ? 'USB connected'
        : usbUnavailable ? 'USB unavailable' : 'USB disconnected'}</span>
      <button class="button connection-button" class:primary={!session && !usbUnavailable}
        onclick={session ? disconnect : startConnection} disabled={usbBusy}>
        {session ? 'Disconnect' : usbUnavailable ? 'USB help' : usbBusy ? 'Connecting…' : 'Connect USB'}
      </button>
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar" aria-label="Preset sources">
      <div class="sidebar-model"><strong>{session?.model.name ?? 'Katana MkII'}</strong></div>
      {#if session}
        <AmpChannels active={showLive && page === 'editor' && !usbNeedsRead ? snapshot?.slot : undefined}
          model={session.model} names={channelNames} busy={usbBusy} onrecall={recall} />
        {#if channelNamesStale}
          <p class="hint" role="status">Could not refresh stored channel names.</p>
          <button class="button" type="button" disabled={usbBusy}
            onclick={() => runMemoryOperation(refreshChannelNames)}>Retry channel names</button>
        {/if}
      {/if}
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
      <div class="editor-status" class:needs-read={(usbNeedsRead && showLive && page === 'editor')
        || (page === 'settings' && !settings && !usbBusy && !!usbStatus) || !!usbUnavailable} role="status">
        {page === 'settings' || showLive && page === 'editor' ? usbStatus : status || usbStatus || usbUnavailable}
      </div>
      {#if page === 'settings'}
        <div class="page-heading">
          <div>
            <h1>Amp settings</h1>
            <p class="page-meta">Applies to all channels and Panel.</p>
          </div>
          <button class="button" onclick={readSettings} disabled={usbBusy || !session}>Read settings</button>
        </div>
        {#if settings && session}
          <AmpSettings model={session.model} {settings} pending={settingsPending} busy={settingsControlsBusy}
            onedit={(block, offset, value) => enqueueControl({ kind: 'settings', block, offset, value })} />
        {/if}
      {:else if page === 'library'}
        <div class="page-heading">
          <div>
            <h1>Library</h1>
            <p class="page-meta">Amp Live Sets, backups, and demo presets.</p>
          </div>
        </div>
        <LiveSets model={session?.model} busy={usbBusy} names={channelNames}
          oncapture={(slot) => runMemoryOperation((device) => device.capturePatch(slot))}
          onwrite={writeMemory}
          onpreview={previewPatch}
          onbackup={(progress) => runMemoryOperation((device) => device.captureMemories(progress))}
          onampbackup={(progress) => runMemoryOperation((device) => device.captureAmpBackup(progress))}
          onrestore={restoreBackup} />
        <section class="inspector demo-library" aria-labelledby="demo-library-title">
          <div class="inspector-head">
            <h2 id="demo-library-title">Demo presets</h2>
            <label class="search-field">
              <span>Search demo presets</span>
              <input type="search" bind:value={search} placeholder="Find a preset" />
            </label>
          </div>
          <LibraryRecovery raw={savedLibrary.raw} invalid={savedLibrary.invalid} label="Demo presets"
            filename="muramasa-demo-presets-original.json" onrecover={recoverDemoLibrary} />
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
        </section>
      {:else if showLive}
        <div class="page-heading">
          <div>
            <p class="eyebrow">USB · Current amp sound</p>
            <h1 class="patch-title" title={snapshot?.name}>{snapshot?.name ?? 'Katana MkII'}</h1>
            <p class="page-meta">{snapshot?.channel ?? 'Read the amp to sync the active patch.'}</p>
            {#if snapshot}
              <p class="hint">Recalling a channel can replace this sound. Use Write to amp to keep it in a stored channel.</p>
            {/if}
          </div>
          <div class="page-actions">
            <button class="button patch-refresh" onclick={readPatch} disabled={usbBusy || !session}
              title="Reload the current sound from the amp">Refresh patch</button>
            {#if snapshot && session}
              <WriteCurrentPatch source={snapshot} slots={session.model.memorySlots} names={channelNames}
                disabled={usbBusy || usbNeedsRead} onwrite={writeCurrentPatch}
                onstatus={(message) => { usbStatus = message }} />
            {/if}
          </div>
        </div>
        {#if snapshot && session}
          {#if snapshot.slot > 0 && !usbNeedsRead}
            {#key snapshot.slot}
              <ChannelPatchActions slot={snapshot.slot} name={channelNames[snapshot.slot] || snapshot.channel}
                busy={usbBusy} onstatus={(message) => { usbStatus = message }}
                oncapture={(slot) => runMemoryOperation((device) => device.capturePatch(slot))}
                onwrite={writeMemory} onrename={renameMemory} />
            {/key}
          {/if}
          <LiveEditor model={session.model} {snapshot} busy={patchControlsBusy} pending={livePending}
            bind:tempo ontoggle={toggleLive}
            onedit={(block, offset, value) => enqueueControl({ kind: 'patch', block, offset, value })} />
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
              <button class="button" disabled={!changed || savingTone} onclick={saveChanges}>Save changes</button>
              <button class="button" disabled={!changed || savingTone} onclick={() => { delete drafts[selected] }}>Discard changes</button>
              <button class="button" disabled={savingTone} onclick={() => openSave('rename')}>Rename</button>
              <button class="button" disabled={savingTone} onclick={() => deleteDialog.showModal()}>Delete</button>
            {:else}
              <button class="button" disabled={!changed} onclick={() => { delete drafts[selected] }}>Reset edits</button>
            {/if}
            <button class="button primary" onclick={() => openSave('copy')}>Save a copy</button>
          </div>
        </div>

        <section class="chain-section" aria-labelledby="chain-title">
          <div class="section-heading">
            <h2 id="chain-title">Signal chain</h2>
            <label class="demo-pattern">Chain pattern
              <select value={tone.chainPattern ?? 0} onchange={(event) => {
                drafts[selected] = { ...tone, chainPattern: Number(event.currentTarget.value) }
                status = ''
              }}>
                {#each regions.routing.fields[0].options ?? [] as choice (choice.value)}
                  <option value={choice.value}>{choice.label}</option>
                {/each}
              </select>
            </label>
          </div>
          <ol class="chain demo-chain" role="list">
            <ChainTile label="Noise suppressor" short="NS" symbol="⊣" enabled={noise.enabled} selected={showNoise}
              state={noise.enabled ? 'Noise gate' : 'Bypassed'} onselect={() => { showNoise = true }}
              ontoggle={() => updateNoise({ enabled: !noise.enabled })} />
            {#each demoChain as id (id)}
              <ChainTile label={blocks[id].label} short={id === 'mod' ? 'Mod' : id === 'amp' ? 'Amp' : blocks[id].label}
                symbol={blocks[id].symbol} enabled={tone.blocks[id].enabled} selected={!showNoise && block === id}
                state={tone.blocks[id].enabled ? tone.blocks[id].type : 'Bypassed'}
                onselect={() => { block = id; showNoise = false }}
                ontoggle={id === 'amp' ? undefined : () => updateBlock(id, { enabled: !tone.blocks[id].enabled })} />
            {/each}
          </ol>
        </section>

        <section class="inspector" aria-labelledby="block-heading">
          <div class="inspector-head">
            <div>
              <p class="eyebrow">Block settings</p>
              <h2 id="block-heading">{showNoise ? 'Noise suppressor' : blocks[block].label}</h2>
            </div>
            {#if showNoise}
              <PowerButton label="Noise suppressor" enabled={noise.enabled}
                ontoggle={() => updateNoise({ enabled: !noise.enabled })} />
            {:else if block !== 'amp'}
              <PowerButton label={blocks[block].label} enabled={current.enabled}
                ontoggle={() => updateBlock(block, { enabled: !current.enabled })} />
            {/if}
          </div>
          <div class="inspector-body">
            {#if showNoise}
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
      {/if}
    </main>
  </div>
  <footer class="footer">
    <span>Muramasa v{version}</span>
    <span>{page === 'settings' ? 'Global settings over USB'
      : showLive ? 'Live amp editing over USB' : 'Demo editing · No audio processing'}</span>
    {#if offlineReady}<span>Offline ready</span>{/if}
    {#if waitingWorker}
      <span class="update-ready" role="status">Update available
        <button class="button" type="button" onclick={installUpdate}>Reload to update</button>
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
  {#if usbUnavailable}
    <p>{usbUnavailable}</p>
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

<dialog bind:this={saveDialog} aria-labelledby="save-heading">
  <form onsubmit={saveTone}>
    <h2 id="save-heading">{saveMode === 'rename' ? 'Rename preset' : 'Save a copy'}</h2>
    <label class="type-select"><span>Preset name</span><input required maxlength="48" bind:value={saveName} /></label>
    <div class="live-message error-text" role="alert">{saveError}</div>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => saveDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={savingTone}>{saveMode === 'rename' ? 'Rename preset' : 'Save preset'}</button>
    </div>
  </form>
</dialog>

<dialog bind:this={deleteDialog} aria-labelledby="delete-heading">
  <form onsubmit={deleteTone}>
    <h2 id="delete-heading">Delete preset</h2>
    <p class="hint">Delete “{ownTone?.name}” from this browser? This cannot be undone.</p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => deleteDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={savingTone}>Delete preset</button>
    </div>
  </form>
</dialog>
