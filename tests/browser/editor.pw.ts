import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { gafcPatchLayout, patchImageLayout } from '../../src/lib/patch-image.ts'
import { installAmp } from './install-amp.ts'

const liveSetsKey = 'muramasa.live-sets.v1'

async function openLibrary(page: Page) {
  await page.getByRole('button', { name: 'Library', exact: true }).click()
}

async function createSet(page: Page, name: string) {
  await page.getByLabel('New Live Set name').fill(name)
  await page.getByRole('button', { name: 'Create set' }).click()
}

test('shows Live Sets saved in another tab before saving more', async ({ page, context }) => {
  const other = await context.newPage()
  await page.goto('/')
  await other.goto('/')
  await openLibrary(page)
  await openLibrary(other)

  await createSet(page, 'First tab')
  await expect(page.getByRole('status').filter({ hasText: 'Created First tab.' })).toBeVisible()
  await expect(other.getByText('This Live Set is empty.')).toBeVisible()
  await createSet(other, 'Second tab')
  await expect(other.getByText('Created Second tab.')).toBeVisible()
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), liveSetsKey)).toMatchObject([
    { name: 'First tab' },
    { name: 'Second tab' },
  ])
})

test('adds to Live Sets saved elsewhere but rejects a stale rename', async ({ page }) => {
  await page.goto('/')
  await openLibrary(page)
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), liveSetsKey)
  // A write from this document raises no storage event, so the page keeps its stale copy.
  const writeElsewhere = (sets: unknown) =>
    page.evaluate(({ key, sets }) => localStorage.setItem(key, JSON.stringify(sets)), { key: liveSetsKey, sets })
  await writeElsewhere([{ id: 'other', name: 'Other tab', patches: [] }])
  await createSet(page, 'This tab')
  await expect(page.getByText('Created This tab.')).toBeVisible()
  const sets = await stored()
  expect(sets).toMatchObject([{ name: 'Other tab' }, { name: 'This tab' }])

  await writeElsewhere([{ ...sets[0], name: 'Renamed elsewhere' }, sets[1]])
  await page.getByRole('button', { name: 'Live Set actions' }).click()
  await page.getByRole('menuitem', { name: 'Rename set…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Rename Live Set' })
  await dialog.getByLabel('Live Set name').fill('Renamed here')
  await dialog.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText(/Another tab changed this library/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'This tab' })).toBeVisible()
  expect(await stored()).toMatchObject([{ name: 'Renamed elsewhere' }, { name: 'This tab' }])
})

function storedPatch(id: string, name: string) {
  const image = Object.fromEntries(
    [...patchImageLayout, ...gafcPatchLayout].map(({ key, size }) => [key, Array(size).fill(0)]),
  )
  image.PatchName = Array.from(name.padEnd(16), (letter) => letter.charCodeAt(0))
  return { id, image }
}

test('runs Live Set patch actions from the row menu', async ({ page }) => {
  const sets = [
    { id: 'gig', name: 'Gig', patches: [storedPatch('one', 'One'), storedPatch('two', 'Two')] },
    { id: 'spare', name: 'Spare', patches: [] },
  ]
  await page.addInitScript(
    ({ key, sets }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(sets))
    },
    { key: liveSetsKey, sets },
  )
  await page.goto('/')
  await openLibrary(page)
  const actions = page.getByRole('button', { name: 'Actions for One' })
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), liveSetsKey)
  await actions.focus()
  await actions.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Rename…' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(actions).toBeFocused()
  expect((await stored())[0].patches.map(({ id }: { id: string }) => id)).toEqual(['one', 'two'])

  await actions.click()
  await page.getByRole('menuitem', { name: 'Move down' }).click()
  await expect(page.getByText('Reordered the Live Set.')).toBeVisible()
  expect((await stored())[0].patches.map(({ id }: { id: string }) => id)).toEqual(['two', 'one'])

  await page.getByRole('button', { name: 'Actions for One' }).click()
  await page.getByRole('group', { name: 'Copy to Live Set' }).getByRole('menuitem', { name: 'Spare' }).click()
  await expect(page.getByText('Copied 1 patch.')).toBeVisible()
  expect((await stored())[1].patches).toHaveLength(1)
})

test('preserves unreadable storage until the user explicitly recovers', async ({ page }) => {
  const original = JSON.stringify([{ id: 'good', name: 'Readable set', patches: [] }, { id: 'broken' }])
  await page.goto('/')
  await page.evaluate(({ key, original }) => localStorage.setItem(key, original), { key: liveSetsKey, original })
  await openLibrary(page)
  await expect(page.getByText(/Amp Live Sets contains unreadable data/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download original data' })).toBeVisible()
  await createSet(page, 'New set')
  await expect(page.getByText(/recover unreadable saved data before saving/)).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), liveSetsKey)).toBe(original)
  await page.getByRole('button', { name: 'Keep readable entries' }).click()
  await page
    .getByRole('dialog', { name: 'Keep readable entries' })
    .getByRole('button', { name: 'Keep readable entries' })
    .click()
  await expect(page.getByText('Kept the readable Live Sets.')).toBeVisible()
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), liveSetsKey)).toMatchObject([
    { id: 'good', name: 'Readable set', patches: [] },
  ])
})

const backup = JSON.stringify({
  device: 'KATANA MkII',
  formatRev: '0003',
  userPatch: [],
  system: { 'System%SysEqSel': ['00'] },
})

test('keeps the latest backup when an earlier read finishes last', async ({ page }) => {
  await page.goto('/')
  await openLibrary(page)
  await page.evaluate((backupText) => {
    const read = File.prototype.text
    let finishEarlier: () => void
    File.prototype.text = function () {
      if (this.name !== 'earlier.alb') return read.call(this)
      return new Promise((resolve) => {
        finishEarlier = () => resolve(backupText)
      })
    }
    document.addEventListener('finish-earlier-backup', () => finishEarlier(), { once: true })
  }, backup)

  const input = page.getByLabel('Open an amp backup')
  await input.setInputFiles({ name: 'earlier.alb', mimeType: 'application/json', buffer: Buffer.from(backup) })
  await expect(page.getByText('Reading earlier.alb…')).toBeVisible()
  await input.setInputFiles({ name: 'latest.alb', mimeType: 'application/json', buffer: Buffer.from(backup) })
  await expect(page.getByText(/Loaded latest.alb/)).toBeVisible()
  await page.evaluate(async () => {
    document.dispatchEvent(new Event('finish-earlier-backup'))
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  })
  await expect(page.getByText(/Loaded latest.alb/)).toBeVisible()
})

test('rejects an oversized backup before reading it', async ({ page }) => {
  await page.goto('/')
  await openLibrary(page)
  await page.evaluate(() => {
    File.prototype.text = () => {
      throw new Error('The oversized file was read.')
    }
  })
  await page.getByLabel('Open an amp backup').setInputFiles({
    name: 'large.alb',
    mimeType: 'application/json',
    buffer: Buffer.alloc(2 * 1024 * 1024 + 1),
  })
  await expect(page.getByText(/no larger than 2 MiB/)).toBeVisible()
})

test('refreshes the live patch after a channel notification during backup', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await openLibrary(page)
  await page.getByRole('button', { name: 'Download backup' }).click()
  await expect(page.getByText('Reading amp-wide settings…')).toBeVisible()
  await page.evaluate(() => {
    document.dispatchEvent(new Event('change-amp-channel'))
    document.dispatchEvent(new Event('release-backup'))
  })
  await expect(page.getByText(/Downloaded an amp backup/)).toBeVisible()
  await page.getByRole('button', { name: 'Editor', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 6' })).toBeVisible()
})

test('updates the verified memory name without reading all channel names again', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-stored-name-reads', '8')
  await page.getByRole('button', { name: 'B1 memory', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Rename B1…' }).click()
  await page.getByRole('dialog', { name: 'Rename B1' }).getByLabel('Patch name').fill('New stored name')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText(/Renamed stored .* to “New stored name”/)).toBeVisible()
  await expect(page.getByRole('button', { name: /New stored name/ })).toBeVisible()
  // The destination guard and write verification each read only B1.
  await expect(root).toHaveAttribute('data-stored-name-reads', '10')
})

test('offers a channel-name retry after recovering from a changed destination', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.getByRole('button', { name: 'B1 memory', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Rename B1…' }).click()
  await page.getByRole('dialog', { name: 'Rename B1' }).getByLabel('Patch name').fill('New stored name')
  await page.evaluate(() => {
    document.dispatchEvent(new Event('rename-memory-externally'))
    document.dispatchEvent(new Event('fail-name-refresh'))
  })
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText(/The destination changed on the amp/)).toBeVisible()
  await expect(page.getByText('Could not refresh stored channel names.')).toBeVisible()
  await expect(page.locator('html[data-stored-write-slot]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry channel names' }).click()
  await expect(page.getByRole('button', { name: /External B1/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry channel names' })).toBeHidden()
})

test('switches FX color once without a second snapshot for echoed updates', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.getByRole('button', { name: /^FX,/ }).click()
  await page.clock.install()
  const red = page.getByRole('group', { name: 'Effect color' }).getByRole('button', { name: 'Red' })
  await red.click()
  await expect(red).toHaveAttribute('aria-pressed', 'true')
  // Let the background sync debounce elapse so a duplicate snapshot would be counted.
  await page.clock.fastForward(250)
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-color-writes', '1')
  await expect(root).toHaveAttribute('data-snapshot-reads', '2', { timeout: 500 })
})

test('sends a knob drag on release and accepts a second edit during readback', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByText('USB · Current amp sound')).toBeVisible()
  const gain = page.getByRole('slider', { name: 'Gain', exact: true })
  await gain.scrollIntoViewIfNeeded()
  const bounds = (await gain.boundingBox())!
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height / 2
  await page.evaluate(() => document.dispatchEvent(new Event('hold-control-reply')))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y - 60, { steps: 4 })
  await expect(gain).toHaveValue('40')
  await expect(page.locator('html[data-patch-writes]')).toHaveCount(0)
  await page.mouse.up()

  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '1')
  await expect(page.getByText('Updating amp…')).toBeVisible()
  const volume = page.getByRole('spinbutton', { name: 'Volume value', exact: true })
  await expect(volume).toBeEnabled()
  await volume.fill('45')
  await volume.press('Tab')
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '1')
  await page.evaluate(() => document.dispatchEvent(new Event('release-control-reply')))

  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '2')
  await expect(page.locator('html')).toHaveAttribute('data-snapshot-reads', '1')
  await expect(gain).toHaveValue('40')
  await expect(volume).toHaveValue('45')

  await gain.press('ArrowUp')
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '3')
  await expect(gain).toHaveValue('41')
})

test('sends patch and amp settings as soon as a dropdown option is chosen', async ({ page }) => {
  await page.addInitScript(installAmp, { holdFirstSystemRead: false })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit routing' }).click()
  const pattern = page.getByRole('combobox', { name: 'Chain pattern' })
  await pattern.selectOption({ label: 'Chain 2-1' })
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '1')
  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()
  await expect(pattern).toHaveValue('1')

  await page.getByRole('button', { name: 'Amp settings', exact: true }).click()
  const airFeel = page.getByRole('combobox', { name: 'Air Feel' })
  await airFeel.selectOption({ label: 'Live' })
  await expect(page.locator('html')).toHaveAttribute('data-system-write', '1')
  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()
  await expect(airFeel).toHaveValue('1')
})

test('groups USB levels by stream and describes their direction', async ({ page }) => {
  await page.addInitScript(installAmp, { holdFirstSystemRead: false })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.getByRole('button', { name: 'Amp settings', exact: true }).click()

  const primary = page.getByRole('region', { name: 'Primary stream (processed sound)' })
  const secondary = page.getByRole('region', { name: 'Secondary stream (dry guitar)' })
  await expect(primary.getByRole('slider')).toHaveCount(2)
  await expect(secondary.getByRole('slider')).toHaveCount(2)
  for (const [stream, label, direction] of [
    [primary, 'Effect output', 'Amp to computer'],
    [primary, 'Mix level', 'Computer to amp'],
    [secondary, 'Dry output', 'Amp to computer'],
    [secondary, 'To effects', 'Computer to amp'],
  ] as const)
    await expect(stream.getByRole('slider', { name: label })).toHaveAccessibleDescription(direction)
  await expect(primary.getByRole('combobox', { name: 'USB loopback', exact: true })).toHaveAccessibleDescription(
    'Computer back to computer',
  )
  const effectOutput = primary.getByRole('spinbutton', { name: 'Effect output value in %' })
  await effectOutput.fill('200')
  await effectOutput.press('Enter')
  await expect(primary.getByText('Gain +6.0 dB')).toBeVisible()
  await expect(primary.getByRole('slider', { name: 'Effect output' })).toHaveAttribute(
    'aria-valuetext',
    '200 %, Gain +6.0 dB',
  )
})

test('returns to the start page when the amp is unplugged on Amp settings', async ({ page }) => {
  await page.addInitScript(installAmp, { holdFirstSystemRead: false })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.getByRole('button', { name: 'Amp settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Global EQ' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('unplug')))
  await expect(page.getByRole('heading', { name: 'Connect your Katana' })).toBeVisible()
  await expect(page.getByText('The USB connection ended.')).toBeVisible()
})

test('sends a keyboard-browsed dropdown choice once, on blur', async ({ page }) => {
  await page.addInitScript(installAmp, { holdFirstSystemRead: false })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit routing' }).click()
  const pattern = page.getByRole('combobox', { name: 'Chain pattern' })
  await pattern.focus()
  await pattern.dispatchEvent('keydown', { key: 'ArrowDown' })
  await pattern.selectOption({ label: 'Chain 2-1' })
  await pattern.dispatchEvent('keydown', { key: 'ArrowDown' })
  await pattern.selectOption({ label: 'Chain 3-1' })
  await page.waitForTimeout(200)
  await expect(page.locator('html')).not.toHaveAttribute('data-patch-writes', /.+/)
  await pattern.blur()
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '1')
  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()
  await expect(pattern).toHaveValue('2')
})

test('drops queued edits if the amp changes channels during readback', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('hold-control-reply')))

  const gain = page.getByRole('spinbutton', { name: 'Gain value', exact: true })
  await gain.fill('40')
  await gain.press('Tab')
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '1')
  const volume = page.getByRole('spinbutton', { name: 'Volume value', exact: true })
  await volume.fill('45')
  await volume.press('Tab')

  await page.evaluate(() => {
    document.dispatchEvent(new Event('change-amp-channel'))
    document.dispatchEvent(new Event('release-control-reply'))
  })
  await expect(page.getByText(/The amp changed channels/)).toBeVisible()
  await expect(volume).toBeDisabled()
  await expect(page.locator('html')).toHaveAttribute('data-patch-writes', '1')
  await page.getByRole('button', { name: 'Refresh patch' }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 6' })).toBeVisible()
  await expect(volume).toHaveValue('0')
})

test('writes the edited sound from the editor with an empty Live Set library', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()

  const gain = page.getByRole('spinbutton', { name: 'Gain value', exact: true })
  await gain.fill('52')
  await gain.press('Tab')
  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()

  const write = page.getByRole('button', { name: 'Write to amp', exact: true })
  await write.click()
  const dialog = page.getByRole('dialog', { name: 'Write current sound to amp' })
  await expect(dialog.getByLabel('Destination channel')).toHaveValue('5')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('html[data-stored-write-slot]')).toHaveCount(0)

  await write.click()
  await dialog.getByLabel('Destination channel').selectOption('2')
  await dialog.getByLabel('Patch name').fill('My edited sound')
  await expect(dialog.getByText('This replaces “Stored patch 2” in A2.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Overwrite A2' }).click()

  await expect(page.getByText('Saved “My edited sound” to A2 and verified it on the amp.')).toBeVisible()
  await expect(page.getByRole('button', { name: /CH 2: My edited sound/ })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-stored-write-slot', '2')
  await expect(page.locator('html')).toHaveAttribute('data-stored-gain', '52')
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), liveSetsKey)).toBeNull()
})

test('writes to amp from a captured Live Set patch row', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await openLibrary(page)
  await createSet(page, 'Test tones')
  await expect(page.getByText('Created Test tones.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Write .* to amp$/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Capture patch' }).click()
  await page.getByRole('button', { name: 'Write Current patch 5 to amp' }).click()
  const dialog = page.getByRole('dialog', { name: 'Write patch to amp' })
  await dialog.getByLabel('Destination for Current patch 5').selectOption('1')
  await dialog.getByRole('button', { name: 'Overwrite memory' }).click()
  await expect(page.getByText(/Wrote and verified Current patch 5/)).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-stored-write-slot', '1')
})

test('restores every memory from a Live Set after a review', async ({ page }) => {
  await page.addInitScript(installAmp, { holdFirstSystemRead: false })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await openLibrary(page)
  await createSet(page, 'All tones')
  await expect(page.getByText('Created All tones.')).toBeVisible()
  await page.getByLabel('Capture source').selectOption({ label: 'All 8 stored channels' })
  await page.getByRole('button', { name: 'Capture patch' }).click()
  await expect(page.getByText('Captured all 8 amp memories.')).toBeVisible()
  await page.getByRole('button', { name: 'Actions for Stored patch 8' }).click()
  await page.getByRole('menuitem', { name: 'Rename…' }).click()
  const patchName = page.getByRole('dialog', { name: 'Rename patch' }).getByLabel('Patch name')
  await expect(patchName).toBeFocused()
  await patchName.fill('Encore')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText('Renamed the captured patch.')).toBeVisible()

  await page.getByRole('button', { name: 'Live Set actions' }).click()
  await page.getByRole('menuitem', { name: 'Restore all 8 to the amp…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Restore amp backup' })
  await expect(dialog.getByRole('heading', { name: 'Restore amp backup' })).toBeInViewport()
  await expect(dialog.getByRole('list', { name: 'Amp slots to overwrite' }).getByRole('listitem')).toHaveCount(8)
  await dialog.getByRole('button', { name: 'Overwrite amp data' }).click()
  await expect(page.getByText('Restored and verified All tones.')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-stored-write-slot', '8')
  await expect(page.getByRole('button', { name: /CH 4: Encore/ })).toBeVisible()
})

test('reports a failed memory write after the user leaves the Library', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await openLibrary(page)
  await createSet(page, 'Test tones')
  await expect(page.getByText('Created Test tones.')).toBeVisible()
  await page.getByRole('button', { name: 'Capture patch' }).click()
  await page.getByRole('button', { name: 'Write Current patch 5 to amp' }).click()
  const dialog = page.getByRole('dialog', { name: 'Write patch to amp' })
  await dialog.getByLabel('Destination for Current patch 5').selectOption('5')
  await page.evaluate(() => {
    document.dispatchEvent(new Event('rename-memory-externally'))
    // The failed name refresh keeps the write pending until its read times out.
    document.dispatchEvent(new Event('fail-name-refresh'))
  })
  await dialog.getByRole('button', { name: 'Overwrite memory' }).click()
  await page.getByRole('button', { name: 'Editor', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The destination changed on the amp.' })).toBeVisible()
})

test('builds a bank recall from the amp push without reading the patch again', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.clock.install()
  await page.getByRole('button', { name: /Bank A · CH 1: Stored patch 1/ }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 1' })).toBeVisible()
  await page.clock.fastForward(250)
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-recalls', '1')
  await expect(root).toHaveAttribute('data-snapshot-reads', '1', { timeout: 500 })
})

test('marks the clicked channel as pending until the amp confirms the recall', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('hold-recall')))
  const a1 = page.getByRole('button', { name: /Bank A · CH 1: Stored patch 1/ })
  await a1.click()
  await expect(a1).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('release-recall')))
  await expect(page.getByRole('heading', { name: 'Current patch 1' })).toBeVisible()
  await expect(a1).not.toHaveAttribute('aria-busy')
  await expect(a1).toHaveAttribute('aria-current', 'true')
})

test('applies an amp-side change that arrives after the recall push', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('change-during-recall-read')))
  await page.getByRole('button', { name: /Bank A · CH 1: Stored patch 1/ }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 1' })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Gain', exact: true })).toHaveValue('68')
  await expect(page.locator('html')).toHaveAttribute('data-recalls', '1')
})

for (const [model, modelCode] of [
  ['Katana-100 MkII', 0x06],
  ['Katana-50 MkII', 0x05],
] as const) {
  test(`going to Panel on ${model} ignores a late channel echo and multi-block patch stream`, async ({ page }) => {
    await page.addInitScript(installAmp, { modelCode })
    await page.goto('/')
    await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
    await page.clock.install()
    await page.getByRole('button', { name: 'Panel', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Current patch 0' })).toBeVisible()
    await page.evaluate(() => document.dispatchEvent(new Event('repeat-recalled-patch')))
    await page.clock.fastForward(250)
    const root = page.locator('html')
    await expect(root).toHaveAttribute('data-recalls', '1')
    await expect(root).toHaveAttribute('data-snapshot-reads', '1', { timeout: 500 })
  })
}

test('amp-side gain changes refresh the affected block without reading a full patch', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('change-panel-gain')))
  await expect(page.getByRole('slider', { name: 'Gain', exact: true })).toHaveValue('78')
  await expect(page.locator('html')).toHaveAttribute('data-snapshot-reads', '1')
})

test('picks up a changed tone in a patch stream for the same channel', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('change-gain-in-shared-stream')))
  await expect(page.getByRole('slider', { name: 'Gain', exact: true })).toHaveValue('79')
  await expect(page.locator('html')).toHaveAttribute('data-snapshot-reads', '1')
})

test('rereads the full patch if a scoped refresh discovers a model change', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('change-model-and-gain')))
  await expect(page.getByRole('slider', { name: 'Gain', exact: true })).toHaveValue('80')
  await expect(page.locator('html')).toHaveAttribute('data-snapshot-reads', '2')
})

test('asks before a recall discards unsaved edits', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await expect(page.getByText('Unsaved edits', { exact: true })).toBeHidden()

  const gain = page.getByRole('spinbutton', { name: 'Gain value', exact: true })
  await gain.fill('52')
  await gain.press('Tab')
  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()
  await expect(page.getByText('Unsaved edits', { exact: true })).toBeVisible()

  const recallA1 = page.getByRole('button', { name: /Bank A · CH 1: Stored patch 1/ })
  await recallA1.click()
  const dialog = page.getByRole('dialog', { name: 'Discard unsaved edits?' })
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('html[data-recalls]')).toHaveCount(0)

  await recallA1.click()
  await dialog.getByRole('button', { name: 'Discard and recall' }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 1' })).toBeVisible()
  await expect(page.getByText('Unsaved edits', { exact: true })).toBeHidden()
})

test('reloads the active channel to discard unsaved edits', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()

  const gain = page.getByRole('spinbutton', { name: 'Gain value', exact: true })
  await gain.fill('52')
  await gain.press('Tab')
  await expect(page.getByText('Unsaved edits', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: /Bank B · CH 1: Stored patch 5/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Discard unsaved edits?' })
  await dialog.getByRole('button', { name: 'Discard and reload' }).click()
  await expect(page.getByText('Reloaded Bank B · CH 1.')).toBeVisible()
  await expect(page.getByText('Unsaved edits', { exact: true })).toBeHidden()
})

test('keeps a failed write visible until a retry succeeds', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  const overwriteB1 = async () => {
    await page.getByRole('button', { name: 'Write to amp', exact: true }).click()
    await page.getByRole('button', { name: 'Overwrite B1' }).click()
  }
  await page.evaluate(() => document.dispatchEvent(new Event('rename-memory-externally')))
  await overwriteB1()
  const alert = page.getByRole('alert').filter({ hasText: 'The destination changed on the amp.' })
  await expect(alert).toBeVisible()

  const gain = page.getByRole('spinbutton', { name: 'Gain value', exact: true })
  await gain.fill('52')
  await gain.press('Tab')
  await expect(page.getByText('Changes verified on the amp.')).toBeVisible()
  await expect(alert).toBeVisible()

  await page.setViewportSize({ width: 1000, height: 400 })
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(alert).toBeInViewport()

  await openLibrary(page)
  await createSet(page, 'Test tones')
  await expect(page.getByText('Created Test tones.')).toBeVisible()
  await expect(alert).toBeVisible()

  await page.getByRole('button', { name: 'Editor', exact: true }).click()
  await overwriteB1()
  await expect(page.getByText(/^Saved “/)).toBeVisible()
  await expect(alert).toBeHidden()
})

test('offers to reconnect after the connection ends and can be dismissed', async ({ page }) => {
  await page.addInitScript(installAmp)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect USB', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Current patch 5' })).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('unplug')))
  await expect(page.getByRole('alert')).toHaveText(/The USB connection ended/)
  await expect(page.getByRole('button', { name: 'Reconnect' })).toBeEnabled()
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('main')).toBeFocused()
})

test('hides success toasts after a pause unless the pointer is over them', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await openLibrary(page)
  await createSet(page, 'Test tones')
  const toast = page.getByText('Created Test tones.')
  await expect(toast).toBeVisible()
  await toast.hover()
  await page.clock.fastForward(10_000)
  await expect(toast).toBeVisible()
  await page.mouse.move(0, 0)
  await page.clock.fastForward(5_100)
  await expect(toast).toBeHidden()
})
