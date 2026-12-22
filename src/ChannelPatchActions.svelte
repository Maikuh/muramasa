<script lang="ts">
  import { memoryWriteKey } from './lib/notices.svelte.ts'
  import type { Report } from './lib/notices.svelte.ts'
  import { errorMessage } from './lib/text.ts'
  import { readImportFile } from './lib/import-file.ts'
  import { download } from './lib/download.ts'
  import { memoryChannelLabel } from './lib/katana-model.ts'
  import type { LiveSet } from './lib/live-sets.ts'
  import { patchImageName } from './lib/patch-image.ts'
  import type { PatchImage } from './lib/patch-image.ts'
  import { exportTsl, importTsl } from './lib/tsl.ts'
  import { capturedFromGen3 } from './lib/gen3-files.ts'
  import type { KatanaModel } from './lib/katana-model.ts'
  import ExperimentalConsent from './ExperimentalConsent.svelte'
  import MenuButton from './MenuButton.svelte'
  import PatchWarnings from './PatchWarnings.svelte'

  interface Props {
    model: KatanaModel
    slot: number
    name: string
    busy: boolean
    oncapture: (slot: number) => Promise<PatchImage>
    onwrite: (slot: number, image: PatchImage, expectedName: string) => Promise<void>
    onrename: (slot: number, name: string, expectedName: string) => Promise<void>
    report: Report
  }

  let { model, slot, name, busy, oncapture, onwrite, onrename, report }: Props = $props()
  const channel = $derived(memoryChannelLabel(slot))
  let importDialog: HTMLDialogElement
  let importInput: HTMLInputElement
  let renameDialog: HTMLDialogElement
  let expectedName = $state('')
  let nameDraft = $state('')
  let importError = $state('')
  let imported = $state.raw<LiveSet>()
  let patchId = $state('')
  const chosen = $derived(imported?.patches.find((patch) => patch.id === patchId))

  function openImport() {
    expectedName = name
    imported = undefined
    patchId = ''
    importError = ''
    importInput.value = ''
    importDialog.showModal()
  }

  async function readFile(input: HTMLInputElement) {
    const file = input.files?.[0]
    imported = undefined
    patchId = ''
    importError = ''
    if (!file) return
    try {
      const set = importTsl(await readImportFile(file), file.name.replace(/\.tsl$/i, ''))
      if (input.files?.[0] !== file || !importDialog.open) return
      imported = set
      if (set.patches.length === 1) patchId = set.patches[0].id
    } catch (error) {
      if (input.files?.[0] === file && importDialog.open) {
        importError = errorMessage(error, 'Could not open the patch file.')
      }
    }
  }

  async function importPatch(event: SubmitEvent) {
    event.preventDefault()
    if (busy || !chosen) return
    const { image } = chosen
    const destinationName = expectedName
    importDialog.close()
    report(memoryWriteKey(slot), 'status', `Writing ${channel}…`)
    try {
      await onwrite(slot, image, destinationName)
      report(
        memoryWriteKey(slot),
        'success',
        `Imported ${patchImageName(image) || 'the patch'} into ${channel}. Switch away and back to load it.`,
      )
    } catch (error) {
      report(memoryWriteKey(slot), 'error', errorMessage(error, 'Could not import the patch.'))
    }
  }

  async function exportPatch() {
    report(`export:${slot}`, 'status', `Reading stored ${channel}…`)
    try {
      const image = await oncapture(slot)
      const patchName = patchImageName(image) || 'Untitled'
      const filename = `${channel} - ${patchName.replace(/[^\w .-]/g, '_')}.tsl`
      const set = { id: channel, name: patchName, patches: [{ id: channel, image }] }
      download(exportTsl(set, capturedFromGen3(image) ? 'gen3' : 'mkii'), filename)
      report(`export:${slot}`, 'success', `Exported ${channel} as ${filename}.`)
    } catch (error) {
      report(`export:${slot}`, 'error', errorMessage(error, 'Could not export the patch.'))
    }
  }

  function openRename() {
    expectedName = name
    nameDraft = name
    renameDialog.showModal()
  }

  async function renamePatch(event: SubmitEvent) {
    event.preventDefault()
    if (busy) return
    const nextName = nameDraft.trim()
    const previous = expectedName
    renameDialog.close()
    report(`rename:${slot}`, 'status', `Renaming ${channel}…`)
    try {
      await onrename(slot, nextName, previous)
      report(`rename:${slot}`, 'success', `Renamed stored ${channel} to “${nextName}”.`)
    } catch (error) {
      report(`rename:${slot}`, 'error', errorMessage(error, 'Could not rename the patch.'))
    }
  }
</script>

<MenuButton
  label={`${channel} memory`}
  disabled={busy}
  items={[
    { label: `Rename ${channel}…`, onselect: openRename },
    { label: `Export ${channel} as .tsl`, onselect: () => void exportPatch() },
    { label: `Import .tsl into ${channel}…`, onselect: openImport },
  ]}
/>

<dialog class="channel-patch-dialog" bind:this={importDialog} aria-labelledby="channel-import-title">
  <h2 id="channel-import-title">Import into {channel}</h2>
  <form onsubmit={importPatch}>
    <label class="type-select">
      <span>Tone Studio .tsl file</span>
      <input
        bind:this={importInput}
        name="patch-file"
        type="file"
        accept=".tsl"
        required
        onchange={(event) => void readFile(event.currentTarget)}
      />
    </label>
    {#if imported && imported.patches.length > 1}
      <label class="type-select">
        <span>Patch to import</span>
        <select name="patch" bind:value={patchId} required>
          <option value="" disabled>Choose a patch</option>
          {#each imported.patches as patch, index (patch.id)}
            <option value={patch.id}>{index + 1}. {patchImageName(patch.image) || 'Untitled'}</option>
          {/each}
        </select>
      </label>
    {/if}
    <p class="hint warning">
      {chosen ? `“${patchImageName(chosen.image) || 'Untitled'}” will replace` : 'This will replace'} “{expectedName}”
      in {channel}.
    </p>
    {#if chosen}<PatchWarnings image={chosen.image} {model} />{/if}
    {#if importError}<p class="hint error-text" role="alert">{importError}</p>{/if}
    <ExperimentalConsent {model} />
    <div class="page-actions">
      <button class="button" type="button" onclick={() => importDialog.close()}>Cancel</button>
      <button class="button danger" type="submit" disabled={busy || !chosen}>Overwrite {channel}</button>
    </div>
  </form>
</dialog>

<dialog class="channel-patch-dialog" bind:this={renameDialog} aria-labelledby="channel-rename-title">
  <h2 id="channel-rename-title">Rename {channel}</h2>
  <form onsubmit={renamePatch}>
    <label class="type-select">
      <span>Patch name</span>
      <input
        name="patch-name"
        type="text"
        bind:value={nameDraft}
        maxlength="16"
        required
        pattern={'[ -~]*[!-~][ -~]*'}
        aria-describedby="channel-name-hint"
      />
    </label>
    <p class="hint" id="channel-name-hint">Use up to 16 printable ASCII characters.</p>
    <ExperimentalConsent {model} />
    <div class="page-actions">
      <button class="button" type="button" onclick={() => renameDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={busy}>Save name</button>
    </div>
  </form>
</dialog>
