<script lang="ts">
  import ExperimentalConsent from './ExperimentalConsent.svelte'
  import PatchWarnings from './PatchWarnings.svelte'
  import { backupSettingSections, backupSettingTitles, decodeAmpBackup, encodeAmpBackup } from './lib/amp-backup.ts'
  import type { AmpBackupImage, BackupRestore } from './lib/amp-backup.ts'
  import { download } from './lib/download.ts'
  import { readImportFile } from './lib/import-file.ts'
  import { channels, hasSlot } from './lib/katana-model.ts'
  import type { KatanaModel } from './lib/katana-model.ts'
  import type { Report } from './lib/notices.svelte.ts'
  import { decodeMemoryBackup, patchImageName } from './lib/patch-image.ts'
  import { systemFields } from './lib/system-settings.ts'
  import { errorMessage } from './lib/text.ts'

  interface Props {
    model?: KatanaModel
    busy: boolean
    names: string[]
    onampbackup: (progress: (count: number) => void) => Promise<AmpBackupImage>
    onrestore: (backup: BackupRestore, names: string[], progress: (message: string) => void) => Promise<void>
    /** Progress to show in this panel. */
    status: string
    report: Report
  }

  let { model, busy, names, onampbackup, onrestore, status, report }: Props = $props()
  const connected = $derived(!!model)
  let restoreDialog: HTMLDialogElement
  type RestoreSource = BackupRestore & { name: string }
  let backup = $state.raw<RestoreSource>()
  let restoreSource = $state.raw<RestoreSource>()
  let restoreNames = $state.raw<string[]>([])
  let backupSelection = 0
  const restoreSettings = $derived(availableBackupSettings(restoreSource, model))

  async function backUp() {
    if (!model || busy) return
    const count = model.memorySlots.length
    report('backup', 'status', 'Reading amp-wide settings…')
    try {
      const backupImage = await onampbackup((read) => {
        report('backup', 'status', `Read ${read} of ${count + 1} amp slots…`)
      })
      const date = new Intl.DateTimeFormat('sv-SE').format(new Date())
      download(
        encodeAmpBackup(backupImage.patches, backupImage.system, backupImage.model),
        `muramasa-backup-${date}.alb`,
      )
      report('backup', 'success', `Downloaded an amp backup with Panel, all ${count} memories, and amp-wide settings.`)
    } catch (error) {
      report('backup', 'error', errorMessage(error, 'Could not back up the amp.'))
    }
  }

  async function selectBackup(input: HTMLInputElement) {
    const file = input.files?.[0]
    const selection = ++backupSelection
    if (!file) return
    input.value = ''
    backup = undefined
    report('open-backup', 'status', `Reading ${file.name}…`)
    try {
      const text = await readImportFile(file)
      if (selection !== backupSelection) return
      const data = /\.alb$/i.test(file.name)
        ? decodeAmpBackup(text)
        : {
            patches: decodeMemoryBackup(text).map((image, index) => ({ slot: index + 1, image })),
          }
      backup = { name: file.name, ...data }
      report('open-backup', 'status', `Loaded ${file.name}. Review the restore before writing.`)
    } catch (error) {
      if (selection === backupSelection) {
        report('open-backup', 'error', errorMessage(error, 'Could not open the backup.'))
      }
    }
  }

  /** Checks a backup against the connected amp and asks before restoring it. */
  export function review(source: RestoreSource | undefined) {
    const amp = model
    if (!source || !amp || busy) return
    if (source.patches.some(({ slot }) => !hasSlot(amp, slot))) {
      report(
        'restore',
        'warning',
        `This backup contains channels unavailable on ${amp.name}. Import it as a Live Set to transfer individual tones.`,
      )
      return
    }
    if (!source.patches.length && !availableBackupSettings(source, amp).length) {
      report('restore', 'warning', `This backup has no settings available on ${amp.name}.`)
      return
    }
    restoreSource = source
    restoreNames = channels.map((channel, slot) => names[slot] || channel)
    restoreDialog.showModal()
  }

  function availableBackupSettings(source?: BackupRestore, amp?: KatanaModel) {
    if (source?.family && amp && source.family !== amp.family) return []
    return backupSettingSections.filter((section) => {
      const values = source?.settings?.[section]
      return values && systemFields(section, amp).some(({ offset }) => Object.hasOwn(values, offset))
    })
  }

  async function restore(event: SubmitEvent) {
    event.preventDefault()
    if (!restoreSource || !connected || busy) return
    restoreDialog.close()
    report('restore', 'status', 'Checking restore destinations…')
    try {
      await onrestore(restoreSource, restoreNames, (message) => {
        report('restore', 'status', message)
      })
      report('restore', 'success', `Restored and verified ${restoreSource.name}.`)
    } catch (error) {
      report('restore', 'error', errorMessage(error, 'Could not restore the amp backup.'))
    }
  }
</script>

<section class="inspector live-sets" aria-labelledby="memories-title">
  <div class="inspector-head"><h2 id="memories-title">Amp backup</h2></div>
  <div class="inspector-body">
    <div class="live-set-actions">
      <button class="button" type="button" disabled={!connected || busy} onclick={() => void backUp()}>
        Download backup
      </button>
      <label class="type-select">
        <span>Open an amp backup</span>
        <input type="file" accept=".alb,.json" onchange={(event) => void selectBackup(event.currentTarget)} />
      </label>
      {#if backup}
        <button class="button" type="button" disabled={!connected || busy} onclick={() => review(backup)}>
          Review restore
        </button>
      {/if}
    </div>
    <p class="page-meta status-line" role="status">{status}</p>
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
            <PatchWarnings {image} {model} {filled} />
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
    {#if restoreSource?.skipped?.length}
      <p class="hint warning">
        Unsupported values that won’t be restored: {restoreSource.skipped.join(', ')}. The amp keeps its current
        settings for these.
      </p>
    {/if}
    <ExperimentalConsent {model} />
    <div class="page-actions">
      <button class="button" type="button" onclick={() => restoreDialog.close()}>Cancel</button>
      <button class="button danger" type="submit" disabled={busy || !connected}>Overwrite amp data</button>
    </div>
  </form>
</dialog>
