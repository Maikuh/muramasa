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

{#snippet controls(section: SystemSection, fields: Parameter[])}
  <ParameterControls
    {fields}
    valueFor={(field) => valueFor(section, field)}
    disabled={busy}
    onupdate={(offset, value) => onedit(section, offset, value)}
  />
{/snippet}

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
    {@const fields = visibleSystemFields(id, model, (offset) => displayByte(id, offset))}
    {@const groups = [...new Set(fields.map((field) => field.group))]}
    <section class="inspector" id={`settings-${id}`} data-section={id} aria-labelledby={`settings-${id}-title`}>
      <div class="inspector-head">
        <h2 id={`settings-${id}-title`} tabindex="-1">{systemSectionTitles[id]}</h2>
      </div>
      <div class="inspector-body">
        {#each groups as group, index (group)}
          {#if group}
            {@const titleId = `settings-${id}-group-${index}`}
            <section class="inspector-subsection" aria-labelledby={titleId}>
              <div class="subsection-head"><h3 id={titleId}>{group}</h3></div>
              {@render controls(
                id,
                fields.filter((field) => field.group === group),
              )}
            </section>
          {:else}
            {@render controls(
              id,
              fields.filter((field) => !field.group),
            )}
          {/if}
        {/each}
        {#if id === 'usbAudio'}
          <p class="hint">
            Effect output sets the recording level of the processed sound. If 200% is still too quiet, add gain or
            normalize the track in your recording software, or raise the Global EQ level. Global EQ can also change the
            speaker volume and cause clipping.
          </p>
        {/if}
      </div>
    </section>
  {/each}
</div>
