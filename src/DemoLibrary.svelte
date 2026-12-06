<script lang="ts">
  import LibraryRecovery from './LibraryRecovery.svelte'
  import type { DemoPresets } from './lib/demo-presets.svelte.ts'
  import { errorMessage } from './lib/text.ts'
  import { factoryTones } from './lib/tones.ts'
  import type { Tone } from './lib/tones.ts'

  let { presets, onopen, onstatus }: {
    presets: DemoPresets
    onopen: (item: Tone) => void
    onstatus: (message: string) => void
  } = $props()

  let search = $state('')
  const filtered = $derived([...factoryTones, ...presets.library].filter(
    (item) => item.name.toLowerCase().includes(search.trim().toLowerCase()),
  ))

  async function recover() {
    try {
      await presets.recover()
      onstatus('Kept the readable demo presets.')
    } catch (error) {
      onstatus(errorMessage(error, 'The browser could not save the demo presets.'))
    }
  }
</script>

<section class="inspector demo-library" aria-labelledby="demo-library-title">
  <div class="inspector-head">
    <h2 id="demo-library-title">Demo presets</h2>
    <label class="search-field">
      <span>Search demo presets</span>
      <input type="search" bind:value={search} placeholder="Find a preset" />
    </label>
  </div>
  <LibraryRecovery raw={presets.saved.raw} invalid={presets.saved.invalid} label="Demo presets"
    filename="muramasa-demo-presets-original.json" onrecover={recover} />
  <ul class="library-list" role="list">
  {#each filtered as item (item.id)}
    <li>
      <button onclick={() => onopen(item)}>
        <span>{item.name}</span>
        <span>{item.blocks.amp.type}</span>
        <span>{factoryTones.includes(item) ? 'Demo' : 'My presets'}</span>
      </button>
    </li>
  {:else}
    <li class="empty">No presets match your search.</li>
  {/each}
  </ul>
</section>
