import { plugin } from 'bun'
import { compileModule } from 'svelte/compiler'
import { setDebugLogging } from '../../src/lib/log.ts'

setDebugLogging(false)

// Compile rune modules the way the Vite plugin does, so state classes run under Bun.
plugin({
  name: 'svelte-runes',
  setup(build) {
    build.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path }) => {
      const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(await Bun.file(path).text())
      return { contents: compileModule(js, { filename: path, generate: 'client' }).js.code, loader: 'js' }
    })
  },
})
