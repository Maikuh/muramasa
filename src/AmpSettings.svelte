<script lang="ts">
  import ParameterControls from './ParameterControls.svelte'
  import type { KatanaModel } from './lib/katana-model.ts'
  import {
    eqPresetBases,
    gen3SystemOffsets,
    micPresetBases,
    systemFields,
    systemOffsets,
  } from './lib/system-settings.ts'
  import { parameterValue } from './lib/parameter-codec.ts'
  import type { Parameter } from './lib/mkii.ts'
  import type { SystemSection, SystemSettings } from './lib/system-settings.ts'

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
  let current = $state<SystemSection>()

  // Highlight the section nearest the top of the viewport as the page scrolls.
  $effect(() => {
    const ids = visibleSections.map(({ id }) => id)
    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.section!
          if (entry.isIntersecting) visible.add(id)
          else visible.delete(id)
        }
        current = ids.find((id) => visible.has(id)) ?? current
      },
      { rootMargin: '-64px 0px -55% 0px' },
    )
    for (const id of ids) {
      const section = document.getElementById(`settings-${id}`)
      if (section) observer.observe(section)
    }
    return () => observer.disconnect()
  })

  function jump(event: MouseEvent, id: SystemSection) {
    event.preventDefault()
    const target = document.getElementById(`settings-${id}`)
    target?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    target?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
    current = id
  }

  function valueFor(section: SystemSection, field: Parameter) {
    return pending[section]?.[field.offset] ?? parameterValue(settings[section], field)
  }

  function displayByte(section: SystemSection, offset: number) {
    return pending[section]?.[offset] ?? settings[section][offset]
  }

  function gen3VisibleFields(section: SystemSection, fields: Parameter[]) {
    const offsets = gen3SystemOffsets
    if (section === 'globalEq') {
      const preset = displayByte(section, offsets.eqPreset)
      const each = offsets.eqEach[preset]
      const bands = displayByte(section, each + 1) === 1 ? offsets.eqGraphic[preset] : offsets.eqParametric[preset]
      return fields.filter(
        ({ offset }) =>
          offset === offsets.eqSwitch ||
          offset === offsets.eqPreset ||
          offset === each ||
          offset === each + 1 ||
          (offset >= bands && offset < bands + 11),
      )
    }
    if (section !== 'lineOut') return fields
    const custom = displayByte(section, offsets.customSwitch) === 1
    const mic = offsets.mics[displayByte(section, offsets.customPreset)]
    return fields.filter(
      ({ offset }) =>
        offset === offsets.customSwitch ||
        offset === (custom ? offsets.customPreset : offsets.airFeel) ||
        (custom && offset >= mic && offset < mic + 5),
    )
  }

  function visibleFields(section: SystemSection) {
    const fields = systemFields(section, model)
    if (model?.family === 'gen3') return gen3VisibleFields(section, fields)
    if (model?.family === 'mk1') {
      if (section !== 'globalEq') return fields
      // Offsets 1–11 are the parametric bands, 14 onward the graphic EQ.
      const graphic = displayByte(section, 13) === 1
      return fields.filter(({ offset }) => offset === 0 || offset === 12 || offset === 13 || offset >= 14 === graphic)
    }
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

<nav class="settings-nav" aria-label="Amp settings sections">
  {#each visibleSections as { id, title } (id)}
    <a
      href={`#settings-${id}`}
      aria-current={current === id ? 'location' : undefined}
      onclick={(event) => jump(event, id)}
    >
      {title}
    </a>
  {/each}
</nav>
<div class="settings-sections">
  {#each visibleSections as { id, title } (id)}
    <section class="inspector" id={`settings-${id}`} data-section={id} aria-labelledby={`settings-${id}-title`}>
      <div class="inspector-head">
        <h2 id={`settings-${id}-title`} tabindex="-1">{title}</h2>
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
