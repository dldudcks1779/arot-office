/**
 * The same-document split of a saved deck (decision 0228): the second pane attaches to the open
 * deck's session instead of reading the file again (slides-main.ts openAndBuild), so a slide added
 * in one pane shows in the other at once. Real keyboard events against the production build.
 */
import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { copyFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell } from './helpers'

const ADD_SLIDE = process.platform === 'darwin' ? 'Meta+m' : 'Control+m'
const DECK = join(__dirname, '../packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

interface TabsApiOnWindow {
  aiOfficeTabs: {
    list(): Promise<{ id: string; kind: string }[]>
    getSplit(): Promise<{ aTabId: string; bTabId: string } | null>
    tearOff(id: string, screenX: number, screenY: number): Promise<boolean>
    dragTornWindow(screenX: number, screenY: number): void
    endTornDrag(): Promise<void>
  }
}

async function dropTabOnRightEdge(app: ElectronApplication, shell: Page, tabId: string) {
  const bounds = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getContentBounds(),
  )
  const target = { x: bounds.x + bounds.width - 8, y: bounds.y + Math.round(bounds.height / 2) }
  const middle = {
    x: bounds.x + Math.round(bounds.width / 2),
    y: bounds.y + Math.round(bounds.height / 2),
  }
  const torn = await shell.evaluate(
    (id) => (window as unknown as TabsApiOnWindow).aiOfficeTabs.tearOff(id, 500, 400),
    tabId,
  )
  expect(torn, 'the tab was torn off').toBe(true)
  const move = (p: { x: number; y: number }) =>
    shell.evaluate(
      (q) => (window as unknown as TabsApiOnWindow).aiOfficeTabs.dragTornWindow(q.x, q.y),
      p,
    )
  await move(target)
  await expect(async () => {
    if ((await shell.locator('.tab-split-hint').count()) === 0) {
      await move(middle)
      await move(target)
    }
    await expect(shell.locator('.tab-split-hint')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await shell.evaluate(() => (window as unknown as TabsApiOnWindow).aiOfficeTabs.endTornDrag())
}

async function slidesPages(app: ElectronApplication): Promise<Page[]> {
  const pages: Page[] = []
  for (const page of app.windows()) {
    const href = await page.evaluate(() => window.location.href).catch(() => '')
    if (href.includes('://slides/')) pages.push(page)
  }
  return pages
}

test('both panes of one saved deck show a slide added in either', async () => {
  test.setTimeout(240_000)
  const dir = await mkdtemp(join(tmpdir(), 'ieum-live-split-'))
  const deck = join(dir, 'deck.pptx')
  await copyFile(DECK, deck)
  const launched = await launchShell({
    videoDir: 'slides-live-split',
    onboardingSeen: true,
    openFile: deck,
  })
  const { app } = launched
  try {
    // the first window may be the deck's view: the tab strip is the page with the tabs API
    let page: Page | undefined
    await expect
      .poll(async () => {
        for (const candidate of app.windows()) {
          const has = await candidate
            .evaluate(() => Boolean((window as unknown as Partial<TabsApiOnWindow>).aiOfficeTabs))
            .catch(() => false)
          if (has) page = candidate
        }
        return Boolean(page)
      })
      .toBe(true)
    if (!page) throw new Error('no tab strip')
    await expect.poll(async () => (await slidesPages(app)).length, { timeout: 60_000 }).toBe(1)
    const [first] = await slidesPages(app)
    await expect(first.locator('.thumb').first()).toBeVisible({ timeout: 60_000 })
    const count = await first.locator('.thumb').count()

    const tabs = await page.evaluate(() =>
      (window as unknown as TabsApiOnWindow).aiOfficeTabs.list(),
    )
    await dropTabOnRightEdge(app, page, tabs.find((tab) => tab.kind === 'slides')!.id)
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as TabsApiOnWindow).aiOfficeTabs.getSplit()),
      )
      .not.toBeNull()
    await expect.poll(async () => (await slidesPages(app)).length, { timeout: 60_000 }).toBe(2)
    const panes = await slidesPages(app)
    for (const pane of panes)
      await expect(pane.locator('.thumb')).toHaveCount(count, { timeout: 60_000 })

    // add a slide in one pane: the other shows it too
    const [a, b] = panes
    await a.locator('.thumb').first().click()
    await a.keyboard.press(ADD_SLIDE)
    await expect(a.locator('.thumb')).toHaveCount(count + 1)
    await expect(b.locator('.thumb')).toHaveCount(count + 1)
  } finally {
    await closeAndSaveVideo(launched, 'slides-live-split')
  }
})

test('both panes of one untitled deck show a slide added in either', async () => {
  test.setTimeout(240_000)
  const launched = await launchShell({
    videoDir: 'slides-live-split-untitled',
    onboardingSeen: true,
  })
  const { app, page } = launched
  try {
    await page.locator('.quick-card', { hasText: 'Slides' }).first().click()
    await expect.poll(async () => (await slidesPages(app)).length, { timeout: 60_000 }).toBe(1)
    const [first] = await slidesPages(app)
    await expect(first.locator('.thumb').first()).toBeVisible({ timeout: 60_000 })
    await first.locator('.thumb').first().click()
    await first.keyboard.press(ADD_SLIDE)
    await expect(first.locator('.thumb')).toHaveCount(2)

    const tabs = await page.evaluate(() =>
      (window as unknown as TabsApiOnWindow).aiOfficeTabs.list(),
    )
    await dropTabOnRightEdge(app, page, tabs.find((tab) => tab.kind === 'slides')!.id)
    await expect.poll(async () => (await slidesPages(app)).length, { timeout: 60_000 }).toBe(2)
    const panes = await slidesPages(app)
    // the second pane is the same deck, not a new blank one
    for (const pane of panes)
      await expect(pane.locator('.thumb')).toHaveCount(2, { timeout: 60_000 })
    const other = panes.find((pane) => pane !== first)!
    await other.locator('.thumb').first().click()
    await other.keyboard.press(ADD_SLIDE)
    await expect(other.locator('.thumb')).toHaveCount(3)
    await expect(first.locator('.thumb')).toHaveCount(3)
  } finally {
    await closeAndSaveVideo(launched, 'slides-live-split-untitled')
  }
})
