import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

const publicAssets = readdirSync(new URL('./public', import.meta.url))
  .filter((name) => !name.startsWith('.'))
  .sort()

const offline: Plugin = {
  name: 'muramasa-offline',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8')
      const files = Object.keys(bundle)
        .filter((name) => !name.endsWith('.map'))
        .sort()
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
        type: 'asset',
        fileName: 'service-worker.js',
        source:
          `const buildId = "${hash.digest('hex').slice(0, 16)}"\n` +
          `const precacheFiles = ${JSON.stringify([...files, ...publicAssets])}\n\n` +
          worker,
      })
    },
  },
}

// Only the production page gets a policy: the dev server injects inline scripts for hot reload.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const securityPolicy: Plugin = {
  name: 'muramasa-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy },
      injectTo: 'head',
    },
  ],
}

export default defineConfig({
  base: './',
  build: { license: { fileName: 'dependency-licenses.txt' } },
  plugins: [svelte(), securityPolicy, offline],
})
