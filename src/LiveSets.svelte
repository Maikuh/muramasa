<script lang="ts">
  import { onMount } from 'svelte'
  import { errorMessage } from './lib/text.ts'
  import ActionPicker from './ActionPicker.svelte'
  import LibraryRecovery from './LibraryRecovery.svelte'
  import PatchWarnings from './PatchWarnings.svelte'
  import { backupSettingSections, backupSettingTitles, decodeAmpBackup, encodeAmpBackup } from './lib/amp-backup.ts'
  import type { AmpBackupImage, BackupRestore } from './lib/amp-backup.ts'
  import { readImportFile } from './lib/import-file.ts'
  import { download } from './lib/download.ts'
  import { channels, hasSlot } from './lib/katana-model.ts'
  import type { KatanaModel } from './lib/katana-model.ts'
  import { libraryId, liveSetLibrary } from './lib/live-sets.ts'
  import { LibraryConflictError } from './lib/stored-library.ts'
  import type { LiveSet } from './lib/live-sets.ts'
  import { systemFields } from './lib/mkii.ts'
  import { decodeMemoryBackup, patchImageName, renamePatchImage } from './lib/patch-image.ts'
  import type { PatchImage } from './lib/patch-image.ts'
  import { exportTsl, importToneStudioBackup, importTsl } from './lib/tsl.ts'

  interface Props {
    model?: KatanaModel
    busy: boolean
    names: string[]
    oncapture: (slot?: number) => Promise<PatchImage>
    onwrite: (slot: number, image: PatchImage, expectedName: string) => Promise<void>
    onpreview: (image: PatchImage) => void
    onbackup: (progress: (slot: number) => void) => Promise<PatchImage[]>
    onampbackup: (progress: (count: number) => void) => Promise<AmpBackupImage>
    onrestore: (backup: BackupRestore, names: string[], progress: (message: string) => void) => Promise<void>
  }

  let { model, busy, names, oncapture, onwrite, onpreview, onbackup, onampbackup, onrestore }: Props = $props()
  const connected = $derived(!!model)
  const memorySlots = $derived(model?.memorySlots ?? [])
  let savedSets = $state.raw(liveSetLibrary.read())
  const sets = $derived(savedSets.items)
  let setId = $state('')
  let setName = $state('')
  let origin = $state(0)
  let checked = $state<string[]>([])
  let status = $state('')
  let removeDialog: HTMLDialogElement
  let removal = $state<{ setId: string; patchIds?: string[]; name: string }>()
  let previewDialog: HTMLDialogElement
  let previewImage = $state.raw<PatchImage>()
  let writeDialog: HTMLDialogElement
  let writeImage = $state<PatchImage>()
  let destination = $state(0)
  let restoreDialog: HTMLDialogElement
  type RestoreSource = BackupRestore & { name: string }
  let backup = $state.raw<RestoreSource>()
  let restoreSource = $state.raw<RestoreSource>()
  let restoreNames = $state.raw<string[]>([])
  let backupStatus = $state('')
  let backupSelection = 0
  const restoreSettings = $derived(availableBackupSettings(restoreSource, model))
  const selected = $derived(sets.find(({ id }) => id === setId) ?? sets[0])
  const selection = $derived(selected?.patches.filter(({ id }) => checked.includes(id)).map(({ id }) => id) ?? [])

  onMount(() =>
    liveSetLibrary.watch(() => {
      savedSets = liveSetLibrary.read()
    }),
  )

  type LiveSetUpdate = (current: LiveSet[]) => LiveSet[]
  let saving = Promise.resolve()

  // Saves run one at a time and each update reads the latest list, so quick edits in this tab cannot conflict.
  // Additive updates retry once after another tab saves, because adding entries cannot undo that tab's change.
  function persist(update: LiveSetUpdate, message: string, options: { recover?: boolean; additive?: boolean } = {}) {
    const result = saving.then(async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          savedSets = await liveSetLibrary.save(savedSets, update(savedSets.items), options.recover)
          status = message
          return true
        } catch (error) {
          savedSets = liveSetLibrary.read()
          if (options.additive && attempt === 0 && error instanceof LibraryConflictError) continue
          status = errorMessage(error, 'The browser could not save these Live Set changes.')
          return false
        }
      }
    })
    saving = result.then(() => {})
    return result
  }

  function updateSet(current: LiveSet[], setId: string, update: (set: LiveSet) => LiveSet) {
    if (!current.some(({ id }) => id === setId))
      throw new Error('The Live Set was removed. Choose a set and try again.')
    return current.map((set) => (set.id === setId ? update(set) : set))
  }

  async function createSet(event: SubmitEvent) {
    event.preventDefault()
    const name = setName.trim()
    if (!name) return
    const set = { id: libraryId(), name, patches: [] }
    if (await persist((current) => [...current, set], `Created ${name}.`, { additive: true })) {
      setId = set.id
      setName = ''
    }
  }

  async function capture() {
    if (!selected || !connected || busy) return
    const target = selected.id
    const count = memorySlots.length
    status = 'Reading the patch from the amp…'
    try {
      const images =
        origin === -1
          ? await onbackup((slot) => {
              status = `Read ${slot} of ${count} amp memories…`
            })
          : [await oncapture(origin || undefined)]
      const patches = images.map((image) => ({ id: libraryId(), image }))
      const message =
        images.length === 1
          ? `Captured ${patchImageName(images[0]) || 'the patch'}.`
          : `Captured all ${count} amp memories.`
      await persist(
        (current) => updateSet(current, target, (set) => ({ ...set, patches: [...set.patches, ...patches] })),
        message,
        { additive: true },
      )
    } catch (error) {
      status = errorMessage(error, 'Could not capture the patch.')
    }
  }

  async function rename(patchId: string, input: HTMLInputElement, previous: string) {
    if (!selected) return
    const target = selected.id
    let renamed = false
    try {
      const image = renamePatchImage(selected.patches.find(({ id }) => id === patchId)!.image, input.value.trim())
      renamed = await persist(
        (current) =>
          updateSet(current, target, (set) => ({
            ...set,
            patches: set.patches.map((patch) =>
              patch.id === patchId ? { ...patch, image: { ...patch.image, PatchName: image.PatchName } } : patch,
            ),
          })),
        'Renamed the captured patch.',
      )
    } catch (error) {
      status = errorMessage(error, 'Could not rename the patch.')
    }
    if (!renamed) input.value = previous
  }

  async function renameSet(input: HTMLInputElement) {
    const target = selected
    if (!target) return
    const name = input.value.trim()
    if (
      !name ||
      !(await persist((current) => updateSet(current, target.id, (set) => ({ ...set, name })), 'Renamed the Live Set.'))
    ) {
      input.value = target.name
    }
  }

  async function moveSet(direction: number) {
    const target = selected?.id
    if (!target) return
    await persist((current) => {
      const index = current.findIndex(({ id }) => id === target)
      const destination = index + direction
      if (index < 0 || destination < 0 || destination >= current.length) return current
      const next = [...current]
      const [set] = next.splice(index, 1)
      next.splice(destination, 0, set)
      return next
    }, 'Reordered the Live Sets.')
  }

  async function movePatch(patchId: string, position: number) {
    const target = selected?.id
    if (!target) return
    await persist(
      (current) =>
        updateSet(current, target, (set) => {
          const patches = [...set.patches]
          const index = patches.findIndex(({ id }) => id === patchId)
          if (index < 0 || position < 0 || position >= patches.length) return set
          const [patch] = patches.splice(index, 1)
          patches.splice(position, 0, patch)
          return { ...set, patches }
        }),
      'Reordered the Live Set.',
    )
  }

  async function transfer(patchIds: string[], destination: string, copy: boolean) {
    if (!selected || !destination || !sets.some(({ id }) => id === destination)) return
    const source = selected.id
    const patches = selected.patches.filter(({ id }) => patchIds.includes(id))
    if (!patches.length) return
    const transferred = copy ? patches.map((patch) => ({ ...patch, id: libraryId() })) : patches
    if (
      await persist(
        (current) =>
          updateSet(current, destination, (set) => set).map((set) => {
            if (set.id === destination) return { ...set, patches: [...set.patches, ...transferred] }
            return set.id === source && !copy
              ? {
                  ...set,
                  patches: set.patches.filter(({ id }) => !patchIds.includes(id)),
                }
              : set
          }),
        `${copy ? 'Copied' : 'Moved'} ${patches.length} ${patches.length === 1 ? 'patch' : 'patches'}.`,
      )
    ) {
      clearSelection(patchIds)
    }
  }

  function transferActions(currentSet: string) {
    return [
      ...sets.map((set) => ({ value: `copy:${set.id}`, label: set.name, group: 'Copy to Live Set' })),
      ...sets
        .filter(({ id }) => id !== currentSet)
        .map((set) => ({ value: `move:${set.id}`, label: set.name, group: 'Move to Live Set' })),
    ]
  }

  function clearSelection(patchIds: string[]) {
    checked = checked.filter((id) => !patchIds.includes(id))
  }

  function confirmRemove(name: string, patchIds?: string[]) {
    if (!selected || busy) return
    removal = { setId: selected.id, patchIds, name }
    removeDialog.showModal()
  }

  async function remove(event: SubmitEvent) {
    event.preventDefault()
    if (!removal) return
    const { setId, patchIds, name } = removal
    removeDialog.close()
    const removed = await persist(
      (current) =>
        patchIds
          ? current.map((set) =>
              set.id === setId
                ? {
                    ...set,
                    patches: set.patches.filter(({ id }) => !patchIds.includes(id)),
                  }
                : set,
            )
          : current.filter(({ id }) => id !== setId),
      `Removed ${name}.`,
    )
    if (removed) clearSelection(patchIds ?? selection)
  }

  function confirmPreview(image: PatchImage) {
    if (!connected || busy) return
    previewImage = image
    previewDialog.showModal()
  }

  function preview(event: SubmitEvent) {
    event.preventDefault()
    if (!connected || busy || !previewImage) return
    previewDialog.close()
    onpreview(previewImage)
  }

  function confirmDestination(image: PatchImage) {
    if (!connected || busy) return
    writeImage = image
    destination = 0
    writeDialog.showModal()
  }

  async function write(event: SubmitEvent) {
    event.preventDefault()
    if (!writeImage || !destination || !connected || busy) return
    const slot = destination
    const image = writeImage
    writeDialog.close()
    status = `Writing ${channels[slot]}…`
    try {
      await onwrite(slot, image, names[slot] || channels[slot])
      status = `Wrote and verified ${patchImageName(image) || 'the patch'} in ${channels[slot]}.`
    } catch (error) {
      status = errorMessage(error, 'Could not write the patch.')
    }
  }

  async function importFile(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    try {
      const importer = /\.alb$/i.test(file.name) ? importToneStudioBackup : importTsl
      const set = importer(await readImportFile(file), file.name.replace(/\.(tsl|alb)$/i, ''))
      if (
        await persist((current) => [...current, set], `Imported ${set.patches.length} patches into ${set.name}.`, {
          additive: true,
        })
      )
        setId = set.id
    } catch (error) {
      status = errorMessage(error, 'Could not import the Live Set.')
    }
  }

  function downloadTsl() {
    if (!selected) return
    try {
      download(exportTsl(selected), `${selected.name.replace(/[^\w .-]/g, '_')}.tsl`)
    } catch (error) {
      status = errorMessage(error, 'Could not export the Live Set.')
    }
  }

  async function backUp() {
    if (!model || busy) return
    const count = model.memorySlots.length
    backupStatus = 'Reading amp-wide settings…'
    try {
      const backupImage = await onampbackup((read) => {
        backupStatus = `Read ${read} of ${count + 1} amp slots…`
      })
      const date = new Intl.DateTimeFormat('sv-SE').format(new Date())
      download(
        encodeAmpBackup(backupImage.patches, backupImage.system, backupImage.model),
        `muramasa-backup-${date}.alb`,
      )
      backupStatus = `Downloaded an amp backup with Panel, all ${count} memories, and amp-wide settings.`
    } catch (error) {
      backupStatus = errorMessage(error, 'Could not back up the amp.')
    }
  }

  async function selectBackup(input: HTMLInputElement) {
    const file = input.files?.[0]
    const selection = ++backupSelection
    if (!file) return
    input.value = ''
    backup = undefined
    backupStatus = `Reading ${file.name}…`
    try {
      const text = await readImportFile(file)
      if (selection !== backupSelection) return
      const data = /\.alb$/i.test(file.name)
        ? decodeAmpBackup(text)
        : {
            patches: decodeMemoryBackup(text).map((image, index) => ({ slot: index + 1, image })),
          }
      backup = { name: file.name, ...data }
      backupStatus = `Loaded ${file.name}. Review the restore before writing.`
    } catch (error) {
      if (selection === backupSelection) {
        backupStatus = errorMessage(error, 'Could not open the backup.')
      }
    }
  }

  function confirmRestore(source: RestoreSource | undefined) {
    const amp = model
    if (!source || !amp || busy) return
    if (source.patches.some(({ slot }) => !hasSlot(amp, slot))) {
      backupStatus = `This backup contains channels unavailable on ${amp.name}. Import it as a Live Set to transfer individual tones.`
      return
    }
    if (!source.patches.length && !availableBackupSettings(source, amp).length) {
      backupStatus = `This backup has no settings available on ${amp.name}.`
      return
    }
    restoreSource = source
    restoreNames = channels.map((channel, slot) => names[slot] || channel)
    restoreDialog.showModal()
  }

  function availableBackupSettings(source?: BackupRestore, amp?: KatanaModel) {
    return backupSettingSections.filter((section) => {
      const values = source?.settings?.[section]
      return values && systemFields(section, amp).some(({ offset }) => Object.hasOwn(values, offset))
    })
  }

  async function restore(event: SubmitEvent) {
    event.preventDefault()
    if (!restoreSource || !connected || busy) return
    restoreDialog.close()
    backupStatus = 'Checking restore destinations…'
    try {
      await onrestore(restoreSource, restoreNames, (message) => {
        backupStatus = message
      })
      backupStatus = `Restored and verified ${restoreSource.name}.`
    } catch (error) {
      backupStatus = errorMessage(error, 'Could not restore the amp backup.')
    }
  }
</script>

<section class="inspector live-sets" aria-labelledby="live-sets-title">
  <div class="inspector-head">
    <h2 id="live-sets-title">Amp Live Sets</h2>
  </div>
  <div class="inspector-body">
    <LibraryRecovery
      raw={savedSets.raw}
      invalid={savedSets.invalid}
      label="Amp Live Sets"
      filename="muramasa-live-sets-original.json"
      onrecover={async () => {
        await persist((current) => current, 'Kept the readable Live Sets.', { recover: true })
      }}
    />
    <form class="live-set-actions" onsubmit={createSet}>
      <label class="type-select">
        <span>New Live Set name</span>
        <input name="set-name" type="text" bind:value={setName} required maxlength="64" />
      </label>
      <button class="button" type="submit">Create set</button>
    </form>
    <div class="live-set-actions">
      <label class="type-select">
        <span>Import Tone Studio file</span>
        <input type="file" accept=".tsl,.alb" onchange={(event) => void importFile(event.currentTarget)} />
      </label>
      {#if selected?.patches.length}
        <button class="button" type="button" onclick={downloadTsl}>Export .tsl</button>
      {/if}
    </div>
    {#if selected}
      <div class="live-set-actions">
        <label class="type-select">
          <span>Live Set</span>
          <select
            value={selected.id}
            onchange={(event) => {
              setId = event.currentTarget.value
              checked = []
            }}
          >
            {#each sets as set (set.id)}<option value={set.id}>{set.name}</option>{/each}
          </select>
        </label>
        <label class="type-select">
          <span>Live Set name</span>
          <input
            type="text"
            value={selected.name}
            required
            maxlength="64"
            onchange={(event) => renameSet(event.currentTarget)}
          />
        </label>
        <ActionPicker
          label="Live Set actions"
          placeholder="Choose an action"
          disabled={busy}
          actions={[
            ...(sets[0]?.id !== selected.id ? [{ value: '-1', label: 'Move set up' }] : []),
            ...(sets.at(-1)?.id !== selected.id ? [{ value: '1', label: 'Move set down' }] : []),
            ...(connected && selected.patches.length === memorySlots.length
              ? [{ value: 'restore', label: `Review all ${memorySlots.length} for restore` }]
              : []),
            { value: 'remove', label: 'Remove set' },
          ]}
          onapply={(action) => {
            if (action === 'remove') confirmRemove(selected.name)
            else if (action === 'restore')
              confirmRestore({
                name: selected.name,
                patches: selected.patches.map(({ image }, index) => ({ slot: memorySlots[index], image })),
              })
            else moveSet(Number(action))
          }}
        />
      </div>
      <div class="live-set-actions">
        <label class="type-select">
          <span>Capture source</span>
          <select bind:value={origin} disabled={!connected || busy}>
            <option value={0}>Current patch</option>
            <option value={-1}>All {memorySlots.length} stored channels</option>
            {#each memorySlots as slot (slot)}
              <option value={slot}>{names[slot] ? `${channels[slot]} · ${names[slot]}` : channels[slot]}</option>
            {/each}
          </select>
        </label>
        <button class="button" type="button" disabled={!connected || busy} onclick={() => void capture()}
          >Capture patch</button
        >
      </div>
      {#if selected.patches.length}
        {#if selection.length}
          <ActionPicker
            label={`${selection.length} selected`}
            placeholder="Choose an action for the selection"
            disabled={busy}
            actions={[
              ...transferActions(selected.id),
              { value: 'remove', label: 'Remove selected patches' },
              { value: 'clear', label: 'Clear selection' },
            ]}
            onapply={(choice) => {
              const [action, target] = choice.split(':')
              if (action === 'remove')
                confirmRemove(`${selection.length} selected ${selection.length === 1 ? 'patch' : 'patches'}`, selection)
              else if (action === 'clear') checked = []
              else if (target) transfer(selection, target, action === 'copy')
            }}
          />
        {/if}
        <ul class="captured-patches" aria-label="Captured patches">
          {#each selected.patches as patch, index (patch.id)}
            {@const name = patchImageName(patch.image) || 'Untitled'}
            <li class="live-set-actions">
              {#if selected.patches.length > 1}
                <input
                  class="patch-selection"
                  type="checkbox"
                  bind:group={checked}
                  value={patch.id}
                  aria-label={`Select ${name}`}
                  disabled={busy}
                />
              {/if}
              <label class="type-select">
                <span>Patch name</span>
                <input
                  type="text"
                  value={name}
                  maxlength="16"
                  onchange={(event) => rename(patch.id, event.currentTarget, name)}
                />
              </label>
              <ActionPicker
                label={`Actions for ${name}`}
                placeholder="Choose an action"
                disabled={busy}
                actions={[
                  ...(index > 0 ? [{ value: `position:${index - 1}`, label: 'Move up' }] : []),
                  ...(index < selected.patches.length - 1
                    ? [{ value: `position:${index + 1}`, label: 'Move down' }]
                    : []),
                  ...transferActions(selected.id),
                  { value: 'remove', label: 'Remove patch' },
                ]}
                onapply={(choice) => {
                  const [action, target] = choice.split(':')
                  if (action === 'position') movePatch(patch.id, Number(target))
                  else if (action === 'remove') confirmRemove(name, [patch.id])
                  else if (target) transfer([patch.id], target, action === 'copy')
                }}
              />
              <button
                class="button"
                type="button"
                disabled={!connected || busy}
                aria-label={`Try ${name} on amp`}
                onclick={() => confirmPreview(patch.image)}>Try on amp</button
              >
              <button
                class="button"
                type="button"
                disabled={!connected || busy}
                aria-label={`Write ${name} to amp`}
                onclick={() => confirmDestination(patch.image)}>Write to amp</button
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="page-meta">This Live Set is empty.</p>
      {/if}
    {/if}
    {#if status}<p class="page-meta" role="status">{status}</p>{/if}
  </div>
</section>

<section class="inspector live-sets" aria-labelledby="memories-title">
  <div class="inspector-head"><h2 id="memories-title">Amp backup</h2></div>
  <div class="inspector-body">
    <div class="live-set-actions">
      <button class="button" type="button" disabled={!connected || busy} onclick={() => void backUp()}
        >Download backup</button
      >
      <label class="type-select">
        <span>Open an amp backup</span>
        <input type="file" accept=".alb,.json" onchange={(event) => void selectBackup(event.currentTarget)} />
      </label>
      {#if backup}
        <button class="button" type="button" disabled={!connected || busy} onclick={() => confirmRestore(backup)}
          >Review restore</button
        >
      {/if}
    </div>
    {#if backupStatus}<p class="page-meta" role="status">{backupStatus}</p>{/if}
  </div>
</section>

<dialog bind:this={restoreDialog} class="backup-dialog" aria-labelledby="restore-title">
  <h2 id="restore-title">Restore amp backup</h2>
  <form onsubmit={restore}>
    <p class="hint">Restore the following data from {restoreSource?.name}.</p>
    {#if restoreSource?.patches.length}
      <ol class="restore-preview" aria-label="Amp slots to overwrite">
        {#each restoreSource.patches as { slot, image, filled } (slot)}
          <li>
            <strong>{channels[slot]}</strong>{slot ? ` · ${restoreNames[slot]}` : ''} → {patchImageName(image) ||
              'Untitled'}
            <PatchWarnings {image} {filled} />
          </li>
        {/each}
      </ol>
    {/if}
    {#if restoreSettings.length}
      <p class="hint restore-settings">Settings to overwrite</p>
      <ul class="restore-preview" aria-label="Amp settings to overwrite">
        {#each restoreSettings as section (section)}
          <li>{backupSettingTitles[section]}</li>
        {/each}
      </ul>
    {/if}
    <div class="page-actions">
      <button class="button" type="button" onclick={() => restoreDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={busy || !connected}>Overwrite amp data</button>
    </div>
  </form>
</dialog>

<dialog bind:this={removeDialog} aria-labelledby="remove-title">
  <h2 id="remove-title">
    {removal?.patchIds ? (removal.patchIds.length === 1 ? 'Remove patch' : 'Remove patches') : 'Remove Live Set'}
  </h2>
  <form onsubmit={remove}>
    <p class="hint">
      Remove {removal?.name}{removal?.patchIds ? ' from this Live Set' : ' and its patches from this browser'}?
    </p>
    <div class="page-actions">
      <button class="button" type="button" onclick={() => removeDialog.close()}>Cancel</button>
      <button class="button primary" type="submit">Remove</button>
    </div>
  </form>
</dialog>

<dialog bind:this={previewDialog} aria-labelledby="preview-patch-title">
  <h2 id="preview-patch-title">Try tone on amp</h2>
  <form onsubmit={preview}>
    <p class="hint">
      Load {previewImage ? patchImageName(previewImage) || 'this tone' : 'this tone'} into the temporary patch? This replaces
      the current sound and any unsaved edits.
    </p>
    {#if previewImage}<PatchWarnings image={previewImage} />{/if}
    <div class="page-actions">
      <button class="button" type="button" onclick={() => previewDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={busy || !connected}>Load temporary patch</button>
    </div>
  </form>
</dialog>

<dialog bind:this={writeDialog} aria-labelledby="write-patch-title">
  <h2 id="write-patch-title">Write patch to amp</h2>
  <form onsubmit={write}>
    <label class="type-select">
      <span>Destination for {writeImage ? patchImageName(writeImage) || 'this patch' : 'this patch'}</span>
      <select name="destination" bind:value={destination} required>
        <option value={0} disabled>Choose an amp channel</option>
        {#each memorySlots as slot (slot)}
          <option value={slot}>{channels[slot]} · {names[slot] || 'Memory'}</option>
        {/each}
      </select>
    </label>
    {#if destination}
      <p class="hint">This replaces {names[destination] || 'the stored tone'} in {channels[destination]}.</p>
    {/if}
    {#if writeImage}<PatchWarnings image={writeImage} />{/if}
    <div class="page-actions">
      <button class="button" type="button" onclick={() => writeDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={!destination || busy || !connected}
        >Overwrite memory</button
      >
    </div>
  </form>
</dialog>
