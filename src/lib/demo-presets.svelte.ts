import { libraryId } from './live-sets.ts'
import { defaultNoise, demoLibrary, factoryTones } from './tones.ts'
import type { BlockId, Tone } from './tones.ts'

/** Demo presets saved in this browser, unsaved drafts, and the preset open in the demo editor. */
export class DemoPresets {
  saved = $state.raw(demoLibrary.read())
  drafts = $state<Record<string, Tone>>({})
  selected = $state(factoryTones[0].id)
  block = $state<BlockId>('amp')
  showNoise = $state(false)
  saving = $state(false)

  readonly library = $derived(this.saved.items)
  readonly own = $derived(this.library.find((item) => item.id === this.selected))
  readonly original = $derived(this.own ?? factoryTones.find((item) => item.id === this.selected) ?? factoryTones[0])
  readonly tone = $derived(this.drafts[this.selected] ?? this.original)
  readonly noise = $derived(this.tone.noise ?? defaultNoise)
  readonly changed = $derived(JSON.stringify(this.tone) !== JSON.stringify(this.original))
  readonly unsavedDrafts = $derived(Object.entries(this.drafts).some(([id, draft]) => {
    const saved = this.library.find((item) => item.id === id) ?? factoryTones.find((item) => item.id === id)
    return JSON.stringify(draft) !== JSON.stringify(saved)
  }))

  open = (item: Tone) => {
    this.selected = item.id
    this.block = 'amp'
    this.showNoise = false
  }

  edit = (tone: Tone) => {
    this.drafts[this.selected] = tone
  }

  discard = () => {
    delete this.drafts[this.selected]
  }

  watch = () => demoLibrary.watch(() => { this.saved = demoLibrary.read() })

  saveCopy = (name: string) => this.#save(async () => {
    const copy: Tone = { ...this.tone, name, id: libraryId() }
    this.saved = await demoLibrary.save(this.saved, [...this.library, copy])
    this.selected = copy.id
    return `Saved “${name}” in this browser.`
  })

  rename = (name: string) => this.#save(async () => {
    const id = this.selected
    this.saved = await demoLibrary.save(this.saved, this.library.map((item) => item.id === id ? { ...item, name } : item))
    if (this.drafts[id]) this.drafts[id] = { ...this.drafts[id], name }
    return `Renamed the preset to “${name}”.`
  })

  saveChanges = () => this.#save(async () => {
    const id = this.selected
    const draft = this.drafts[id]
    const edited = this.tone
    this.saved = await demoLibrary.save(this.saved, this.library.map((item) => item.id === id ? edited : item))
    if (this.drafts[id] === draft) delete this.drafts[id]
    return `Saved “${edited.name}” in this browser.`
  })

  remove = () => this.#save(async () => {
    const own = this.own
    if (!own) return ''
    this.saved = await demoLibrary.save(this.saved, this.library.filter((item) => item.id !== own.id))
    delete this.drafts[own.id]
    this.selected = factoryTones[0].id
    return `Deleted “${own.name}” from this browser.`
  })

  recover = async () => {
    try {
      this.saved = await demoLibrary.save(this.saved, this.library, true)
    } catch (error) {
      this.saved = demoLibrary.read()
      throw error
    }
  }

  /** Runs one library change at a time and reloads the stored library if it fails. */
  async #save(change: () => Promise<string>) {
    if (this.saving) return
    this.saving = true
    try {
      return await change()
    } catch (error) {
      this.saved = demoLibrary.read()
      throw error
    } finally {
      this.saving = false
    }
  }
}
