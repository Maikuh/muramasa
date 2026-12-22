import { backupSettingTitles } from './amp-backup.ts'
import type { BackupRestore } from './amp-backup.ts'
import { KatanaSession } from './katana.ts'
import { EditRejectedError } from './patch-io.ts'
import type { Snapshot } from './katana.ts'
import { ConnectionCanceledError, usbUnavailableReason } from './midi-ports.ts'
import type { PortChoice, PortRequest } from './midi-ports.ts'
import { channels } from './katana-model.ts'
import { bypassOffset, controlNeedsFullPatch } from './mkii.ts'
import type { BypassBlock, LiveBlock } from './mkii.ts'
import type { SystemSection, SystemSettings } from './system-settings.ts'
import { patchImageName } from './patch-image.ts'
import type { PatchImage } from './patch-image.ts'
import { planPatchRefresh } from './patch-sync.ts'
import { unpack7 } from './sysex.ts'
import { Notices } from './notices.svelte.ts'
import type { Report } from './notices.svelte.ts'
import { errorMessage } from './text.ts'

export type ControlEdit =
  | { kind: 'patch'; block: LiveBlock; offset: number; value: number }
  | { kind: 'bypass'; block: BypassBlock; offset: number; value: number }
  | { kind: 'settings'; block: SystemSection; offset: number; value: number }

function errorText(error: unknown) {
  return errorMessage(error, 'The Katana connection failed.')
}

const portChoiceKey = 'muramasa.midi-ports.v1'

interface RememberedPorts {
  input: string
  output: string
}

function readRememberedPorts(): RememberedPorts | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(portChoiceKey) ?? 'null')
    return typeof value?.input === 'string' && typeof value?.output === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

function writeRememberedPorts(ports: RememberedPorts | undefined) {
  try {
    if (ports) localStorage.setItem(portChoiceKey, JSON.stringify(ports))
    else localStorage.removeItem(portChoiceKey)
  } catch {
    // The picker opens again next time if browser storage is unavailable.
  }
}

export type PendingPortRequest = PortRequest & {
  remembered?: RememberedPorts
  resolve: (choice: PortChoice | undefined) => void
}

/** USB session state and the serialized amp operations the editor runs on it. */
export class UsbConnection {
  readonly unavailable = usbUnavailableReason()
  session = $state<KatanaSession>()
  snapshot = $state<Snapshot>()
  settings = $state<SystemSettings>()
  channelNames = $state<string[]>([])
  channelNamesStale = $state(false)
  busy = $state(false)
  /** A write to stored memories or amp settings is running, so leaving the page could leave it partial. */
  writingMemory = $state(false)
  needsRead = $state(false)
  controlEdits = $state.raw<ControlEdit[]>([])
  /** The amp's current sound changed since it was last recalled or saved. */
  edited = $state(false)
  recalling = $state<number>()
  portRequest = $state<PendingPortRequest>()

  readonly livePending = $derived.by(() => {
    const pending: Partial<Record<LiveBlock, Record<number, number>>> = {}
    for (const edit of this.controlEdits) {
      if (edit.kind !== 'settings' && (edit.kind === 'bypass' || !controlNeedsFullPatch(edit.block, edit.offset))) {
        ;(pending[edit.block] ??= {})[edit.offset] = edit.value
      }
    }
    return pending
  })

  readonly settingsPending = $derived.by(() => {
    const pending: Partial<Record<SystemSection, Record<number, number>>> = {}
    for (const edit of this.controlEdits) {
      if (edit.kind === 'settings') (pending[edit.block] ??= {})[edit.offset] = edit.value
    }
    return pending
  })

  readonly patchControlsBusy = $derived(
    this.needsRead ||
      (this.busy &&
        (!this.controlEdits.length ||
          this.controlEdits[0].kind === 'settings' ||
          this.controlEdits.some((edit) => edit.kind === 'patch' && controlNeedsFullPatch(edit.block, edit.offset)))),
  )

  readonly settingsControlsBusy = $derived(this.busy && this.controlEdits[0]?.kind !== 'settings')

  readonly notices: Notices
  readonly #report: Report
  readonly #onshow: () => void
  readonly #patchUpdates = new Map<number, number>()
  readonly #channelUpdates = new Set<number>()
  #patchSyncTimer: number | undefined

  /** `onshow` runs when an operation moves the editor to the amp's current sound. */
  constructor(onshow: () => void, notices = new Notices()) {
    this.#onshow = onshow
    this.notices = notices
    this.#report = notices.reporter('amp')
  }

  connect = async () => {
    this.busy = true
    this.notices.clear('connection')
    this.notices.clearStatus()
    let chosen: (RememberedPorts & { remembered: boolean }) | undefined
    this.#rememberedChoice = undefined
    try {
      let connected: KatanaSession | undefined
      connected = await KatanaSession.connect(
        () => {
          if (!connected || this.session !== connected) return
          this.end()
          this.#report('connection', 'error', 'The USB connection ended. Reconnect the Katana to continue.')
        },
        (offset, data) => {
          if (connected && this.session === connected) this.#schedulePatchSync(offset, data)
        },
        () => {
          // A full read covers earlier notices. Keep notices received during the read.
          if (connected && this.session === connected) this.#clearPatchUpdates()
        },
        async (request) => {
          const choice = await this.#choosePorts(request)
          if (choice) {
            const name = (list: typeof request.inputs, id: string) => list.find((port) => port.id === id)?.name ?? ''
            chosen = {
              input: name(request.inputs, choice.input),
              output: name(request.outputs, choice.output),
              remembered: choice === this.#rememberedChoice,
            }
          }
          return choice
        },
      )
      this.session = connected
      this.snapshot = await connected.snapshot()
      this.channelNames = await connected.channelNames()
      // Remember a picked pair only once it has proven to be a working Katana.
      if (chosen) writeRememberedPorts({ input: chosen.input, output: chosen.output })
      this.#onshow()
    } catch (error) {
      this.end()
      // A remembered pair that fails would otherwise be retried without asking forever.
      if (chosen?.remembered) writeRememberedPorts(undefined)
      if (!(error instanceof ConnectionCanceledError)) this.#report('connection', 'error', errorText(error))
    } finally {
      this.busy = false
      this.#queuePatchSync()
    }
  }

  #rememberedChoice: PortChoice | undefined

  #choosePorts(request: PortRequest) {
    const remembered = readRememberedPorts()
    const only = (ports: typeof request.inputs, name?: string) => {
      const matches = ports.filter((port) => port.name === name)
      return matches.length === 1 ? matches[0] : undefined
    }
    const input = only(request.inputs, remembered?.input)
    const output = only(request.outputs, remembered?.output)
    // With several Katanas connected, only the user knows which one to edit, and their ports can share a name.
    if (request.reason === 'none' && input && output) {
      this.#rememberedChoice = { input: input.id, output: output.id }
      return Promise.resolve(this.#rememberedChoice)
    }
    return new Promise<PortChoice | undefined>((resolve) => {
      this.portRequest = {
        ...request,
        remembered,
        resolve: (choice) => {
          this.portRequest = undefined
          resolve(choice)
        },
      }
    })
  }

  end = () => {
    this.portRequest?.resolve(undefined)
    this.#clearPatchUpdates()
    window.clearTimeout(this.#patchSyncTimer)
    this.#patchSyncTimer = undefined
    this.session?.close()
    this.session = undefined
    this.snapshot = undefined
    this.needsRead = false
    this.edited = false
    this.recalling = undefined
    this.controlEdits = []
    this.settings = undefined
    this.channelNames = []
    this.channelNamesStale = false
    this.notices.clear('patch', 'settings', 'edit')
  }

  disconnect = () => {
    this.end()
    this.notices.clearStatus()
  }

  readSettings = () =>
    this.#run(async (device) => {
      this.settings = await device.settings()
      this.#report('settings', 'status', 'Read amp settings.')
    }, 'settings')

  readPatch = () =>
    this.#run(async (device) => {
      this.snapshot = await device.snapshot()
      this.#report('patch', 'status', 'Read the current patch from the amp.')
    })

  runMemoryOperation = async <T>(
    operation: (device: KatanaSession) => Promise<T>,
    refreshNames?: 'always' | 'on-error',
    writes = false,
  ) => {
    const device = this.session
    if (!device || this.busy) throw new Error('Connect the Katana and wait for other USB operations to finish.')
    this.busy = true
    this.writingMemory = writes
    try {
      return await operation(device)
    } catch (error) {
      if (refreshNames === 'on-error' && this.session === device) await this.refreshChannelNames(device)
      throw error
    } finally {
      try {
        if (refreshNames === 'always' && this.session === device) await this.refreshChannelNames(device)
      } finally {
        this.busy = false
        this.writingMemory = false
        this.#queuePatchSync()
      }
    }
  }

  refreshChannelNames = async (device: KatanaSession) => {
    try {
      const names = await device.channelNames()
      if (this.session !== device) return
      this.channelNames = names
      this.channelNamesStale = false
    } catch {
      if (this.session === device) this.channelNamesStale = true
    }
  }

  writeMemory = async (slot: number, image: PatchImage, expectedName: string) => {
    await this.runMemoryOperation(
      async (device) => {
        const verified = await device.writeMemory(slot, image, expectedName)
        if (this.session === device) this.channelNames[slot] = patchImageName(verified) || channels[slot]
        await this.#refreshActiveSlot(device, [slot])
      },
      'on-error',
      true,
    )
  }

  writeCurrentPatch = async (sourceSlot: number, slot: number, name: string, expectedName: string) => {
    await this.runMemoryOperation(
      async (device) => {
        const verified = await device.writeCurrentPatch(sourceSlot, slot, name, expectedName)
        if (this.session === device) {
          this.channelNames[slot] = patchImageName(verified) || channels[slot]
          this.edited = false
        }
        await this.#refreshActiveSlot(device, [slot])
      },
      'on-error',
      true,
    )
  }

  renameMemory = async (slot: number, name: string, expectedName: string) => {
    await this.runMemoryOperation(
      async (device) => {
        const verified = await device.renameMemory(slot, name, expectedName)
        if (this.session === device) this.channelNames[slot] = verified
      },
      'on-error',
      true,
    )
  }

  restoreBackup = (backup: BackupRestore, names: string[], progress: (message: string) => void) =>
    this.runMemoryOperation(
      async (device) => {
        try {
          await device.restoreAmpBackup(
            backup,
            names,
            (slot) => progress(`Verified ${channels[slot]}…`),
            (section) => progress(`Verified ${backupSettingTitles[section]}…`),
          )
        } finally {
          await this.#refreshActiveSlot(
            device,
            backup.patches.map(({ slot }) => slot),
          )
          if (backup.settings && Object.keys(backup.settings).length) {
            this.settings = undefined
          }
        }
      },
      backup.patches.length ? 'always' : undefined,
      true,
    )

  previewPatch = (image: PatchImage) => {
    const expected = this.snapshot
    if (!this.session || !expected || this.busy) return
    this.#onshow()
    void this.#run(async (device) => {
      this.snapshot = await device.previewPatch(image, expected.slot)
      this.edited = true
      this.#report('patch', 'status', 'Loaded the Live Set tone into the temporary patch.')
    })
  }

  /** `reload` reloads the active channel's stored sound, discarding unsaved edits. */
  recall = (slot: number, reload = false) => {
    if (!this.session || this.busy) return
    this.#onshow()
    if (!reload && slot === this.snapshot?.slot && !this.needsRead) return
    const knownSlot = this.needsRead || this.#channelUpdates.size ? undefined : this.snapshot?.slot
    return this.#run(async (device) => {
      this.recalling = slot
      this.#report('patch', 'status', `Recalling ${channels[slot]}…`)
      try {
        const recalled = await device.recall(slot, knownSlot, reload)
        this.snapshot = recalled
        this.edited = false
        this.#report('patch', 'status', `${reload ? 'Reloaded' : 'Recalled'} ${recalled.channel}.`)
      } finally {
        this.recalling = undefined
      }
    })
  }

  enqueueControl = (edit: ControlEdit) => {
    if (
      !this.session ||
      (edit.kind === 'settings'
        ? !this.settings || this.settingsControlsBusy
        : !this.snapshot || this.patchControlsBusy)
    )
      return
    const tail = this.controlEdits.at(-1)
    // Replace an unsent edit to the same control without reordering other controls.
    const sameControl = tail?.kind === edit.kind && tail.block === edit.block && tail.offset === edit.offset
    if (sameControl && tail.value === edit.value) return
    const replace = this.controlEdits.length > 1 && sameControl
    if (edit.kind !== 'settings') this.edited = true
    this.controlEdits = [...(replace ? this.controlEdits.slice(0, -1) : this.controlEdits), edit]
    if (this.busy) return

    void this.#run(
      async (device) => {
        this.#report('edit', 'status', 'Updating amp…')
        try {
          while (this.session === device && this.controlEdits.length) {
            const next = this.controlEdits[0]
            if (next.kind === 'settings' && this.settings) {
              const verified = await device.applySettings(
                next.block,
                { [next.offset]: next.value },
                this.settings[next.block],
              )
              if (this.session === device) this.settings = { ...this.settings, [next.block]: verified }
            } else if (next.kind !== 'settings' && this.snapshot) {
              const verified =
                next.kind === 'bypass'
                  ? await device.setBlockEnabled(next.block, Boolean(next.value), this.snapshot)
                  : await device.applyControl(next.block, next.offset, next.value, this.snapshot)
              if (this.session === device) this.snapshot = verified
            }
            this.controlEdits = this.controlEdits.slice(1)
          }
          if (this.session === device) this.#report('edit', 'status', 'Changes verified on the amp.')
        } finally {
          this.controlEdits = []
        }
      },
      edit.kind === 'settings' ? 'settings' : 'patch',
    )
  }

  toggleLive = (block: BypassBlock) => {
    if (!this.snapshot) return
    const current = this.livePending[block]?.[bypassOffset] ?? this.snapshot.patch[block][bypassOffset]
    this.enqueueControl({ kind: 'bypass', block, offset: bypassOffset, value: Number(current === 0) })
  }

  async #run(action: (device: KatanaSession) => Promise<void>, scope: 'patch' | 'settings' | 'sync' = 'patch') {
    const device = this.session
    if (!device || this.busy) return
    const key = scope === 'settings' ? 'settings' : 'patch'
    this.busy = true
    if (scope !== 'sync') this.notices.clearStatus()
    try {
      await action(device)
      if (scope === 'patch') this.needsRead = false
      this.notices.clear(key)
    } catch (error) {
      // Ending the session already reported why.
      if (this.session !== device) return
      if (error instanceof EditRejectedError) {
        // Nothing reached the amp, so the current readback stays valid.
        this.#report('edit', 'error', errorText(error))
        return
      }
      if (scope === 'settings') this.settings = undefined
      else this.needsRead = true
      this.#report(key, 'error', errorText(error))
    } finally {
      this.busy = false
      this.#queuePatchSync()
    }
  }

  // Reread the sound in the editor when a write may have replaced the slot it shows.
  async #refreshActiveSlot(device: KatanaSession, slots: readonly number[]) {
    if (this.session !== device || !this.snapshot || !slots.includes(this.snapshot.slot)) return
    try {
      const current = await device.snapshot()
      if (this.session === device) this.snapshot = current
    } catch {
      if (this.session !== device) return
      this.needsRead = true
      this.#report('patch', 'warning', 'Could not reread the current sound. Refresh the patch to keep editing.')
    }
  }

  #clearPatchUpdates() {
    this.#patchUpdates.clear()
    this.#channelUpdates.clear()
  }

  #schedulePatchSync(offset: number | undefined, data: Uint8Array) {
    if (offset === undefined) {
      if (data.length === 2) this.#channelUpdates.add(unpack7(data))
    } else {
      data.forEach((value, index) => this.#patchUpdates.set(offset + index, value))
    }
    this.#queuePatchSync()
  }

  #queuePatchSync() {
    const device = this.session
    if (
      !device ||
      !(this.#patchUpdates.size || this.#channelUpdates.size) ||
      this.busy ||
      this.needsRead ||
      this.#patchSyncTimer !== undefined ||
      !this.snapshot
    )
      return
    this.#patchSyncTimer = window.setTimeout(() => {
      this.#patchSyncTimer = undefined
      const previous = this.snapshot
      if (this.session !== device || !previous || this.needsRead || this.busy) return
      const recalled = this.#channelUpdates.size > 0
      const refresh = planPatchRefresh(previous, device.model, this.#channelUpdates, this.#patchUpdates)
      this.#clearPatchUpdates()
      if (refresh !== 'snapshot' && !refresh.length) return
      void this.#run(async () => {
        const current = refresh === 'snapshot' ? await device.snapshot() : await device.refreshBlocks(previous, refresh)
        this.snapshot = current
        if (current.slot !== previous.slot) {
          this.edited = false
          this.#report('patch', 'status', `Recalled ${current.channel} on the amp.`)
        } else if (current.slot !== 0) {
          // Selecting the same channel on the amp reloads it. Panel follows the amp's knobs, so it has nothing to save.
          this.edited = !recalled
        }
      }, 'sync')
    }, 180)
  }
}
