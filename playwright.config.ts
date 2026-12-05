import { defineConfig } from '@playwright/test'

const url = 'http://127.0.0.1:4174'

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.pw.ts',
  use: { baseURL: url },
  webServer: {
    command: 'bun run dev --host 127.0.0.1 --port 4174 --strictPort --bypass-lock',
    url,
  },
})
