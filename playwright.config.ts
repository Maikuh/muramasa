import { defineConfig, devices } from '@playwright/test'

const devUrl = 'http://127.0.0.1:4174'
const previewUrl = 'http://127.0.0.1:4175'

export default defineConfig({
  testMatch: '**/*.pw.ts',
  projects: [
    { name: 'chromium', testDir: './tests/browser', use: { ...devices['Desktop Chrome'], baseURL: devUrl } },
    { name: 'firefox', testDir: './tests/browser', use: { ...devices['Desktop Firefox'], baseURL: devUrl } },
    // The production build registers the service worker, which the dev server skips.
    { name: 'production', testDir: './tests/production', use: { ...devices['Desktop Chrome'], baseURL: previewUrl } },
  ],
  webServer: [
    { command: 'bun run dev --host 127.0.0.1 --port 4174 --strictPort --bypass-lock', url: devUrl },
    { command: 'bun run build && bun run preview --host 127.0.0.1 --port 4175 --strictPort', url: previewUrl },
  ],
})
