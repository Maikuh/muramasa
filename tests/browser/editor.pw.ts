import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { gafcPatchLayout, patchImageLayout } from '../../src/lib/patch-image.ts'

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

function installAmp(options?: { modelCode?: number; holdFirstSystemRead?: boolean }) {
  const modelCode = options?.modelCode ?? 0x06
  let holdFirstSystemRead = options?.holdFirstSystemRead ?? true
  class Port extends EventTarget {
    name = 'KATANA'
    state = 'connected'
    async open() {
      return this
    }
    async close() {
      return this
    }
  }

  localStorage.setItem('muramasa.usb-setup-acknowledged.v1', 'true')
  let slot = 5
  let failNameRefresh = false
  document.addEventListener('fail-name-refresh', () => {
    failNameRefresh = true
  })
  const stored = Array.from({ length: 9 }, (_, channel) => {
    const patch = new Uint8Array(2048)
    patch.set(Array.from(`Stored patch ${channel}`.padEnd(16), (letter) => letter.charCodeAt(0)))
    return patch
  })
  const live = new Uint8Array(2048)
  const system = new Uint8Array(128 ** 3)
  const programs = [4, 0, 1, 2, 3, 5, 6, 7, 8]
  system.set(programs, 2 * 128 ** 2 + 12)
  let recalls = 0
  let changeDuringRecallRead = false
  document.addEventListener('change-during-recall-read', () => {
    changeDuringRecallRead = true
  })
  let heldRecall: number | undefined
  let holdRecall = false
  document.addEventListener('hold-recall', () => {
    holdRecall = true
  })
  document.addEventListener('release-recall', () => {
    holdRecall = false
    if (heldRecall !== undefined) recallSlot(heldRecall)
  })
  let holdNextControlReply = false
  document.addEventListener('hold-control-reply', () => {
    holdNextControlReply = true
  })
  const fxColor = 804 + 23
  let colorWrites = 0
  let snapshotReads = 0
  let storedNameReads = 0
  const currentName = () => Array.from(`Current patch ${slot}`.padEnd(16), (letter) => letter.charCodeAt(0))
  const input = new Port()
  const emit = (bytes: number[]) =>
    queueMicrotask(() => {
      input.dispatchEvent(new MessageEvent('midimessage', { data: Uint8Array.from(bytes) }))
    })
  function reply(address: number[], data: number[]) {
    const body = [...address, ...data]
    const checksum = (128 - (body.reduce((sum, byte) => sum + byte, 0) % 128)) % 128
    emit([0xf0, 0x41, 0, 0, 0, 0, 0x33, 0x12, ...body, checksum, 0xf7])
  }
  // Like the hardware, echo PATCH NUM and push the whole patch in 241-byte messages after a switch.
  function streamCurrentPatch() {
    reply([0, 1, 0, 0], [0, slot])
    const bytes = live.slice()
    bytes.set(currentName())
    for (const [from, to] of [
      [0, 964],
      [1024, 1992],
    ]) {
      for (let start = from; start < to; start += 241) {
        reply([0x60, 0, start >> 7, start & 0x7f], Array.from(bytes.subarray(start, Math.min(start + 241, to))))
      }
    }
    if (recalls && changeDuringRecallRead) {
      changeDuringRecallRead = false
      live[0x22] = 68
      reply([0x60, 0, 0, 0x22], [68])
    }
  }
  document.addEventListener('repeat-recalled-patch', streamCurrentPatch)
  document.addEventListener('change-gain-in-shared-stream', () => {
    live[0x22] = 79
    streamCurrentPatch()
  })
  document.addEventListener('change-model-and-gain', () => {
    live[0x21] = 1
    live[0x22] = 80
    reply([0x60, 0, 0, 0x22], [80])
  })
  document.addEventListener('change-panel-gain', () => {
    live[0x22] = 78
    reply([0x60, 0, 0, 0x22], [78])
  })
  document.addEventListener('rename-memory-externally', () => {
    stored[5].set(Array.from('External B1'.padEnd(16), (letter) => letter.charCodeAt(0)))
  })

  function recallSlot(target: number) {
    slot = target
    live.set(stored[slot])
    document.documentElement.dataset.recalls = String(++recalls)
    streamCurrentPatch()
  }
  const output = Object.assign(new Port(), {
    send(bytes: number[]) {
      if (bytes[1] === 0x7e) {
        emit([0xf0, 0x7e, 0, 6, 2, 0x41, 0x33, 3, 0, 0, modelCode, 0, 0, 0, 0xf7])
        return
      }
      const address = bytes.slice(8, 12)
      const [high, middle, low, offset] = address
      const linear = low * 128 + offset
      if (bytes[7] === 0x12 && high === 0 && middle === 1 && low === 0 && offset === 0) {
        if (holdRecall) heldRecall = bytes[13]
        else recallSlot(bytes[13])
        return
      }
      if (bytes[7] === 0x12 && high === 0x10) {
        stored[middle].set(bytes.slice(12, -2), linear)
        const root = document.documentElement
        root.dataset.storedWriteSlot = String(middle)
        root.dataset.storedGain = String(stored[middle][0x22])
        return
      }
      if (bytes[7] === 0x12 && high === 0x60 && linear === fxColor) {
        live[fxColor] = bytes[12]
        live[384 + 1] = 3
        document.documentElement.dataset.colorWrites = String(++colorWrites)
        // Switching color also changes the active model and may emit both updates.
        reply(address, [live[fxColor]])
        reply([0x60, 0, 3, 0], [live[384], live[385]])
        return
      }
      if (bytes[7] === 0x12 && high === 0x60) {
        live.set(bytes.slice(12, -2), linear)
        document.documentElement.dataset.patchWrites = String(
          Number(document.documentElement.dataset.patchWrites ?? 0) + 1,
        )
        return
      }
      if (bytes[7] === 0x12 && high === 0) {
        system.set(bytes.slice(12, -2), middle * 128 ** 2 + linear)
        document.documentElement.dataset.systemWrite = String(bytes[12])
        return
      }
      if (bytes[7] !== 0x11) return
      if (high === 0x10 && middle === 1 && failNameRefresh) {
        failNameRefresh = false
        return
      }
      const size = bytes.slice(12, -2).reduce((number, byte) => number * 128 + byte, 0)
      let data = Array<number>(size).fill(0)
      if (high === 0x7f) data = [8]
      else if (high === 0 && middle === 1) data = [0, slot]
      else if (high === 0x10) {
        if (linear === 0 && size === 16) document.documentElement.dataset.storedNameReads = String(++storedNameReads)
        data = Array.from(stored[middle].subarray(linear, linear + size))
      } else if (high === 0x60 && linear === 0 && size >= 16) {
        document.documentElement.dataset.snapshotReads = String(++snapshotReads)
        data = [...currentName(), ...live.subarray(16, size)]
      } else if (high === 0x60) data = Array.from(live.subarray(linear, linear + size))
      else if (high === 0)
        data = Array.from(system.subarray(middle * 128 ** 2 + linear, middle * 128 ** 2 + linear + size))
      if (high === 0x60 && linear === 0x22 && holdNextControlReply) {
        holdNextControlReply = false
        document.addEventListener('release-control-reply', () => reply(address, data), { once: true })
        return
      }
      if (high === 0 && middle === 0 && holdFirstSystemRead) {
        holdFirstSystemRead = false
        document.addEventListener('release-backup', () => reply(address, data), { once: true })
        return
      }
      reply(address, data)
    },
  })
  const access = Object.assign(new EventTarget(), {
    sysexEnabled: true,
    inputs: new Map([['editor', input]]),
    outputs: new Map([['editor', output]]),
  })
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access })
  document.addEventListener('unplug', () => {
    input.state = output.state = 'disconnected'
    access.dispatchEvent(new Event('statechange'))
  })
  document.addEventListener('change-amp-channel', () => {
    slot = 6
    reply([0, 1, 0, 0], [0, slot])
  })
}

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
  await expect(page.getByRole('status').filter({ hasText: 'The destination changed on the amp.' })).toBeVisible()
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
