import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

const publicAssets = ['brand-mark.svg', 'manifest.webmanifest', 'app-192.png', 'app-512.png']

const offline: Plugin = {
  name: 'muramasa-offline',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8')
      const files = Object.keys(bundle).filter((name) => !name.endsWith('.map')).sort()
      if (!files.includes('index.html')) this.error('Cannot precache Muramasa without the generated index.html.')
      const hash = createHash('sha256').update(worker)
      for (const name of files) {
        const output = bundle[name]
        hash.update(name).update(output.type === 'asset' ? output.source : output.code)
      }
      for (const name of publicAssets) {
        hash.update(name).update(readFileSync(new URL(`./public/${name}`, import.meta.url)))
      }
      this.emitFile({
        type: 'asset', fileName: 'service-worker.js',
        source: `const buildId = "${hash.digest('hex').slice(0, 16)}"\n`
          + `const precacheFiles = ${JSON.stringify([...files, ...publicAssets])}\n\n` + worker,
      })
    },
  },
}

export default defineConfig({
  base: './',
  build: { license: { fileName: 'dependency-licenses.txt' } },
  plugins: [svelte(), offline],
})
