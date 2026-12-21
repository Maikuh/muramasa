import { expect, test } from '@playwright/test'
import { installAmp } from './install-amp.ts'

for (const [family, model, patch] of [
  ['mk1', 'Katana-100', 'Mk1 lead'],
  ['gen3', 'Katana-100 Gen 3', 'Gen 3 lead'],
] as const) {
  test(`edits a ${model} after an experimental support notice`, async ({ page }) => {
    await page.addInitScript(installAmp, { family })
    await page.goto('/')
    await page.getByRole('button', { name: 'Connect USB', exact: true }).click()

    const notice = page.getByRole('dialog', { name: 'Experimental support' })
    await expect(notice).toBeVisible()
    await notice.getByRole('button', { name: 'Continue' }).click()
    await expect(notice).toBeHidden()
    await expect(page.getByRole('heading', { name: patch })).toBeVisible()
    await expect(page.getByRole('complementary').getByText('Experimental support')).toBeVisible()

    const gain = page.getByRole('spinbutton', { name: 'Gain value', exact: true })
    await gain.fill('52')
    await gain.press('Tab')
    await expect(page.getByText('Changes verified on the amp.')).toBeVisible()

    await page.getByRole('button', { name: 'Write to amp' }).click()
    const write = page.getByRole('dialog', { name: 'Write current sound to amp' })
    await write.getByRole('combobox', { name: 'Destination channel' }).selectOption({ index: 1 })
    const consent = write.getByRole('checkbox', { name: /experimental/ })
    // The browser blocks the submit until the box is checked.
    expect(await consent.evaluate((input: HTMLInputElement) => input.form!.checkValidity())).toBe(false)
    await consent.check()
    await write.getByRole('button', { name: /^Overwrite/ }).click()
    await expect(write).toBeHidden()
    await expect(page.getByText(/and verified it on the amp\./)).toBeVisible()
  })
}
