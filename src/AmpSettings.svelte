<script lang="ts">
  import ParameterControls from './ParameterControls.svelte'
  import type { KatanaModel } from './lib/katana-model.ts'
  import { systemFields, systemSectionTitles, visibleSystemFields } from './lib/system-settings.ts'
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
  const sections: SystemSection[] = ['globalEq', 'lineOut', 'powerAmpIn', 'powerControl', 'usbAudio', 'gafc', 'midi']
  const visibleSections = $derived(sections.filter((id) => systemFields(id, model).length))
  let current = $state<SystemSection>()

  // Highlight the section nearest the top of the viewport as the page scrolls.
  $effect(() => {
    const ids = visibleSections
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
</script>

<nav class="settings-nav" aria-label="Amp settings sections">
  {#each visibleSections as id (id)}
    <a
      href={`#settings-${id}`}
      aria-current={current === id ? 'location' : undefined}
      onclick={(event) => jump(event, id)}
    >
      {systemSectionTitles[id]}
    </a>
  {/each}
</nav>
<div class="settings-sections">
  {#each visibleSections as id (id)}
    <section class="inspector" id={`settings-${id}`} data-section={id} aria-labelledby={`settings-${id}-title`}>
      <div class="inspector-head">
        <h2 id={`settings-${id}-title`} tabindex="-1">{systemSectionTitles[id]}</h2>
      </div>
      <div class="inspector-body">
        <ParameterControls
          fields={visibleSystemFields(id, model, (offset) => displayByte(id, offset))}
          valueFor={(field) => valueFor(id, field)}
          disabled={busy}
          onupdate={(offset, value) => onedit(id, offset, value)}
        />
      </div>
    </section>
  {/each}
</div>
