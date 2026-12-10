import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4174'
const ci = !!process.env.CI

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.pw.ts',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], baseURL } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], baseURL } },
  ],
  webServer: {
    command: 'bun run dev --host 127.0.0.1 --port 4174 --strictPort --bypass-lock',
    url: baseURL,
    reuseExistingServer: !ci,
  },
})
