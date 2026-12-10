import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4175'
const ci = !!process.env.CI

// The production build registers the service worker, which the dev server skips.
export default defineConfig({
  testDir: './tests/production',
  testMatch: '**/*.pw.ts',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  projects: [{ name: 'production', use: { ...devices['Desktop Chrome'], baseURL } }],
  webServer: {
    command: 'bun run build && bun run preview --host 127.0.0.1 --port 4175 --strictPort',
    url: baseURL,
  },
})
