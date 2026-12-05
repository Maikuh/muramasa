<script lang="ts">
  import ParameterControls from './ParameterControls.svelte'
  import type { KatanaModel } from './lib/katana-model.ts'
  import { eqPresetBases, micPresetBases, parameterValue, systemFields, systemOffsets } from './lib/mkii.ts'
  import type { Parameter, SystemSection, SystemSettings } from './lib/mkii.ts'

  interface Props {
    model: KatanaModel
    settings: SystemSettings
    draft: Partial<Record<SystemSection, Record<number, number>>>
    busy: boolean
    onstage: (section: SystemSection, offset: number, value: number) => void
    onapply: (section: SystemSection) => void
  }

  let { model, settings, draft, busy, onstage, onapply }: Props = $props()
  const sections = [
    { id: 'globalEq', title: 'Global EQ' },
    { id: 'lineOut', title: 'Line Out' },
    { id: 'powerAmpIn', title: 'Power Amp In' },
    { id: 'powerControl', title: 'Power Control' },
    { id: 'usbAudio', title: 'USB Audio' },
    { id: 'gafc', title: 'GA-FC function switches' },
    { id: 'midi', title: 'MIDI' },
  ] as const
  const visibleSections = $derived(sections.filter(({ id }) => systemFields(id, model).length))

  function valueFor(section: SystemSection, field: Parameter) {
    return draft[section]?.[field.offset] ?? parameterValue(settings[section], field)
  }

  function stagedByte(section: SystemSection, offset: number) {
    return draft[section]?.[offset] ?? settings[section][offset]
  }

  function visibleFields(section: SystemSection) {
    const fields = systemFields(section, model)
    if (section === 'globalEq') {
      const preset = eqPresetBases[stagedByte(section, systemOffsets.eqPreset)]
      const graphic = stagedByte(section, preset) === 1
      return [
        ...fields.filter(({ offset }) => offset === systemOffsets.eqSwitch || offset === systemOffsets.eqPreset),
        ...fields.filter(({ offset }) => offset >= preset && offset < preset + 24
          && (offset < preset + 2 || (offset >= preset + 13) === graphic)),
      ]
    }
    if (section !== 'lineOut') return fields
    const custom = stagedByte(section, systemOffsets.customSwitch) === 1
    const memory = micPresetBases[stagedByte(section, systemOffsets.customPreset)]
    return [
      ...fields.filter(({ offset }) => offset === systemOffsets.customSwitch
        || offset === (custom ? systemOffsets.customPreset : systemOffsets.airFeel)),
      ...fields.filter(({ offset }) => custom && offset >= memory && offset < memory + 3),
    ]
  }
</script>

<div class="settings-sections">
  {#each visibleSections as { id, title } (id)}
    {@const pending = systemFields(id, model).some((field) => valueFor(id, field) !== parameterValue(settings[id], field))}
    <section class="inspector" aria-labelledby={id}>
      <div class="inspector-head">
        <h2 id={id}>{title}</h2>
        <button class="button primary" aria-label={`Apply ${title} edits`} disabled={busy || !pending}
          onclick={() => onapply(id)}>Apply edits</button>
      </div>
      <div class="inspector-body">
        <ParameterControls fields={visibleFields(id)} valueFor={(field) => valueFor(id, field)} disabled={busy}
          onupdate={(offset, value) => onstage(id, offset, value)} />
      </div>
    </section>
  {/each}
</div>
