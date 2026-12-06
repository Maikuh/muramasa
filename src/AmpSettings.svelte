<script lang="ts">
  import ParameterControls from './ParameterControls.svelte'
  import type { KatanaModel } from './lib/katana-model.ts'
  import { eqPresetBases, micPresetBases, systemFields, systemOffsets } from './lib/mkii.ts'
  import { parameterValue } from './lib/parameter-codec.ts'
  import type { Parameter, SystemSection, SystemSettings } from './lib/mkii.ts'

  interface Props {
    model: KatanaModel
    settings: SystemSettings
    pending: Partial<Record<SystemSection, Record<number, number>>>
    busy: boolean
    onedit: (section: SystemSection, offset: number, value: number) => void
  }

  let { model, settings, pending, busy, onedit }: Props = $props()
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
    return pending[section]?.[field.offset] ?? parameterValue(settings[section], field)
  }

  function displayByte(section: SystemSection, offset: number) {
    return pending[section]?.[offset] ?? settings[section][offset]
  }

  function visibleFields(section: SystemSection) {
    const fields = systemFields(section, model)
    if (section === 'globalEq') {
      const preset = eqPresetBases[displayByte(section, systemOffsets.eqPreset)]
      const graphic = displayByte(section, preset) === 1
      return [
        ...fields.filter(({ offset }) => offset === systemOffsets.eqSwitch || offset === systemOffsets.eqPreset),
        ...fields.filter(
          ({ offset }) =>
            offset >= preset && offset < preset + 24 && (offset < preset + 2 || offset >= preset + 13 === graphic),
        ),
      ]
    }
    if (section !== 'lineOut') return fields
    const custom = displayByte(section, systemOffsets.customSwitch) === 1
    const memory = micPresetBases[displayByte(section, systemOffsets.customPreset)]
    return [
      ...fields.filter(
        ({ offset }) =>
          offset === systemOffsets.customSwitch ||
          offset === (custom ? systemOffsets.customPreset : systemOffsets.airFeel),
      ),
      ...fields.filter(({ offset }) => custom && offset >= memory && offset < memory + 3),
    ]
  }
</script>

<div class="settings-sections">
  {#each visibleSections as { id, title } (id)}
    <section class="inspector" aria-labelledby={id}>
      <div class="inspector-head">
        <h2 {id}>{title}</h2>
      </div>
      <div class="inspector-body">
        <ParameterControls
          fields={visibleFields(id)}
          valueFor={(field) => valueFor(id, field)}
          disabled={busy}
          onupdate={(offset, value) => onedit(id, offset, value)}
        />
      </div>
    </section>
  {/each}
</div>
