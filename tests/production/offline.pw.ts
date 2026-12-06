import { expect, test } from '@playwright/test'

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
