<script lang="ts">
  import { errorMessage } from './lib/text.ts'
  import { readImportFile } from './lib/import-file.ts'
  import { download } from './lib/download.ts'
  import { memoryChannelLabel } from './lib/katana-model.ts'
  import type { LiveSet } from './lib/live-sets.ts'
  import { patchImageName } from './lib/patch-image.ts'
  import type { PatchImage } from './lib/patch-image.ts'
  import { exportTsl, importTsl } from './lib/tsl.ts'
  import PatchWarnings from './PatchWarnings.svelte'

  interface Props {
    slot: number
    name: string
    busy: boolean
    oncapture: (slot: number) => Promise<PatchImage>
    onwrite: (slot: number, image: PatchImage, expectedName: string) => Promise<void>
    onrename: (slot: number, name: string, expectedName: string) => Promise<void>
    onstatus: (message: string) => void
  }

  let { slot, name, busy, oncapture, onwrite, onrename, onstatus }: Props = $props()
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
    onstatus(`Writing ${channel}…`)
    try {
      await onwrite(slot, image, destinationName)
      onstatus(`Imported ${patchImageName(image) || 'the patch'} into ${channel}. Switch away and back to load it.`)
    } catch (error) {
      onstatus(errorMessage(error, 'Could not import the patch.'))
    }
  }

  async function exportPatch() {
    onstatus(`Reading stored ${channel}…`)
    try {
      const image = await oncapture(slot)
      const patchName = patchImageName(image) || 'Untitled'
      const filename = `${channel} - ${patchName.replace(/[^\w .-]/g, '_')}.tsl`
      download(exportTsl({ id: channel, name: patchName, patches: [{ id: channel, image }] }), filename)
      onstatus(`Exported ${channel} as ${filename}.`)
    } catch (error) {
      onstatus(errorMessage(error, 'Could not export the patch.'))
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
    onstatus(`Renaming ${channel}…`)
    try {
      await onrename(slot, nextName, previous)
      onstatus(`Renamed stored ${channel} to “${nextName}”.`)
    } catch (error) {
      onstatus(errorMessage(error, 'Could not rename the patch.'))
    }
  }
</script>

<section class="channel-patch-actions" aria-labelledby="channel-patch-title">
  <h2 id="channel-patch-title">Stored {channel} <span class="meta-divider">·</span> {name}</h2>
  <div class="page-actions">
    <button class="button" type="button" disabled={busy} onclick={openImport}>Import .tsl</button>
    <button class="button" type="button" disabled={busy} onclick={exportPatch}>Export .tsl</button>
    <button class="button" type="button" disabled={busy} onclick={openRename}>Rename</button>
  </div>
</section>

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
    <p class="hint">
      {chosen ? `“${patchImageName(chosen.image) || 'Untitled'}” will replace` : 'This will replace'} “{expectedName}”
      in {channel}.
    </p>
    {#if chosen}<PatchWarnings image={chosen.image} />{/if}
    {#if importError}<p class="hint error-text" role="alert">{importError}</p>{/if}
    <div class="page-actions">
      <button class="button" type="button" onclick={() => importDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={busy || !chosen}>Overwrite {channel}</button>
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
    <div class="page-actions">
      <button class="button" type="button" onclick={() => renameDialog.close()}>Cancel</button>
      <button class="button primary" type="submit" disabled={busy}>Save name</button>
    </div>
  </form>
</dialog>
