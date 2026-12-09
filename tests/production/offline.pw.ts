import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname } from 'node:path'
import { expect, test } from '@playwright/test'

const contentTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
}

test('caches the production app for offline use', async ({ page, context }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('/')
  await expect(page.getByText('Offline ready')).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Connect your Katana' })).toBeVisible()
  await expect(page.getByText('Muramasa v')).toBeVisible()
  expect(errors).toEqual([])
})

test('serves a content security policy that allows the app to run', async ({ page }) => {
  const violations: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text())
  })
  await page.goto('/')
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Amp Live Sets' })).toBeVisible()
  expect(violations).toEqual([])
})

// Playwright cannot route the browser's own worker update check, so a local server swaps the build.
async function serveBuild(run: (origin: string, publishUpdate: () => void) => Promise<void>) {
  const dist = new URL('../../dist/', import.meta.url)
  let worker = await readFile(new URL('service-worker.js', dist), 'utf8')
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1) || 'index.html'
    try {
      const body = path === 'service-worker.js' ? worker : await readFile(new URL(path, dist))
      response.writeHead(200, { 'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream' })
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  try {
    await run(`http://127.0.0.1:${port}/`, () => {
      worker = worker.replace(/const buildId = "\w+"/, 'const buildId = "next-build"')
    })
  } finally {
    server.close()
  }
}

test('applies an update found on a normal reload before the user does anything', async ({ page }) => {
  await serveBuild(async (origin, publishUpdate) => {
    await page.goto(origin)
    await expect(page.getByText('Offline ready')).toBeVisible()
    publishUpdate()
    let loads = 0
    page.on('load', () => loads++)
    await page.reload()
    await expect.poll(() => loads).toBe(2)
    await expect(page.getByText('Offline ready')).toBeVisible()
    await expect(page.getByText('Update available')).toHaveCount(0)
    expect(await page.evaluate(() => caches.keys())).toEqual([expect.stringMatching(/:next-build$/)])
  })
})

test('asks before updating once the user has started working', async ({ page }) => {
  await serveBuild(async (origin, publishUpdate) => {
    await page.goto(origin)
    await expect(page.getByText('Offline ready')).toBeVisible()
    await page.getByRole('button', { name: 'Library', exact: true }).click()
    let loads = 0
    page.on('load', () => loads++)
    publishUpdate()
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update())
    await expect(page.getByText('Update available')).toBeVisible()
    expect(loads).toBe(0)
    await page.getByRole('button', { name: 'Reload to update' }).click()
    await expect.poll(() => loads).toBe(1)
    expect(await page.evaluate(() => caches.keys())).toEqual([expect.stringMatching(/:next-build$/)])
  })
})
