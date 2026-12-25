/**
 * 창 나누기 for a Hangul tab (decision 0228): splitting the only open document in the shell does
 * not open a second copy of the file. The editor splits itself into two panes of one document;
 * a press in the other pane makes it the edited one, and a cut in one pane pasted in the other
 * changes the one document once. Real mouse and keyboard events against the production build.
 */
import { test, expect } from '@playwright/test'
import type { ElectronApplication, Frame, Page } from '@playwright/test'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

interface TabsApiOnWindow {
  aiOfficeTabs: {
    list(): Promise<{ id: string; kind: string }[]>
    getSplit(): Promise<unknown>
    tearOff(id: string, screenX: number, screenY: number): Promise<boolean>
    dragTornWindow(screenX: number, screenY: number): void
    endTornDrag(): Promise<void>
  }
}

interface Studio {
  plugins: {
    load(id: string): Promise<unknown>
    invoke(id: string, method: string, args: unknown[]): unknown
  }
}

async function studioFrame(hwp: Page): Promise<Frame> {
  const deadline = Date.now() + 60_000
  for (;;) {
    const frame = hwp.frames().find((f) => f.url().includes('/studio/'))
    if (frame) return frame
    if (Date.now() > deadline) throw new Error('studio frame never loaded')
    await hwp.waitForTimeout(100)
  }
}

async function documentText(frame: Frame): Promise<string> {
  return frame.evaluate(async () => {
    const studio = (window as unknown as { rhwpStudio: Studio }).rhwpStudio
    await studio.plugins.load('ieum-agent')
    return String(await studio.plugins.invoke('ieum-agent', 'readText', []))
  })
}

/** The shell's own tear-off drag, dropped on the window's right edge (as split-view.spec does). */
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

/** The two panes, in page coordinates of the Hangul tab. */
async function panes(hwp: Page, frame: Frame) {
  const box = (await hwp.locator('.hwp-editor-host iframe').boundingBox())!
  const rects = await frame.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    return {
      real: rect(document.getElementById('scroll-container')),
      mirror: rect(document.querySelector('.ieum-split-mirror')),
    }
  })
  const shift = (r: { x: number; y: number; width: number; height: number } | null) =>
    r && { ...r, x: r.x + box.x, y: r.y + box.y }
  return { real: shift(rects.real), mirror: shift(rects.mirror) }
}

test('a lone Hangul tab splits into two panes of one document', async () => {
  test.setTimeout(240_000)
  const launched = await launchShell({ videoDir: 'hwp-live-split', onboardingSeen: true })
  const { app, page } = launched
  try {
    await page.locator('.quick-card', { hasText: 'HWP' }).click()
    const hwp = await waitForPageWithUrl(app, '://hwp/')
    await hwp.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90_000 })
    const frame = await studioFrame(hwp)
    await hwp
      .frameLocator('.hwp-editor-host iframe')
      .locator('#scroll-content canvas')
      .first()
      .waitFor()

    // a line on page 1 and a line on page 2
    const first = (await panes(hwp, frame)).real!
    await hwp.mouse.click(first.x + first.width / 2, first.y + 120)
    await hwp.keyboard.press('Control+Home')
    await hwp.keyboard.type('FIRSTLINE')
    for (let i = 0; i < 55; i++) await hwp.keyboard.press('Enter')
    await hwp.keyboard.type('SECONDLINE')

    const tabs = await page.evaluate(() =>
      (window as unknown as TabsApiOnWindow).aiOfficeTabs.list(),
    )
    const hwpTab = tabs.find((tab) => tab.kind === 'hwp')!
    await dropTabOnRightEdge(app, page, hwpTab.id)

    // no shell split, no second copy: the editor split itself
    await expect
      .poll(() => frame.evaluate(() => document.querySelectorAll('.ieum-split-mirror').length))
      .toBe(1)
    expect(
      await page.evaluate(() => (window as unknown as TabsApiOnWindow).aiOfficeTabs.getSplit()),
    ).toBeNull()
    const after = await page.evaluate(() =>
      (window as unknown as TabsApiOnWindow).aiOfficeTabs.list(),
    )
    expect(after.filter((tab) => tab.kind === 'hwp')).toHaveLength(1)

    // the mirror (right) shows page 1; the edited pane (left) stays at the caret on page 2
    await frame.evaluate(() => {
      document.querySelector('.ieum-split-mirror')!.scrollTop = 0
    })
    await hwp.waitForTimeout(500)
    let p = await panes(hwp, frame)
    expect(p.real!.x).toBeLessThan(p.mirror!.x)
    const page1 = await frame.evaluate(() => {
      const c = document.querySelector('.ieum-split-mirror canvas')!.getBoundingClientRect()
      return { left: c.left, top: c.top, width: c.width }
    })
    const frameBox = (await hwp.locator('.hwp-editor-host iframe').boundingBox())!
    // press on FIRSTLINE in the mirror: it becomes the edited pane
    await hwp.mouse.click(
      Math.min(frameBox.x + page1.left + page1.width * 0.6, p.mirror!.x + p.mirror!.width - 30),
      frameBox.y + page1.top + page1.width * 0.115,
    )
    await hwp.waitForTimeout(300)
    p = await panes(hwp, frame)
    expect(p.real!.x, 'the pressed pane became the edited one').toBeGreaterThan(p.mirror!.x)

    // cut the first line there, paste it after the second line
    await hwp.keyboard.press('End')
    await hwp.keyboard.press('Shift+Home')
    await hwp.keyboard.press('Control+x')
    await hwp.keyboard.press('Control+End')
    await hwp.keyboard.type(' + ')
    await hwp.keyboard.press('Control+v')
    await expect.poll(() => documentText(frame)).toMatch(/SECONDLINE \+ FIRSTLINE/)
    expect((await documentText(frame)).match(/FIRSTLINE/g)).toHaveLength(1)

    // close the split from the View menu's command
    await frame.evaluate(() =>
      (window as unknown as { __ieumSplitWindow(o: string): boolean }).__ieumSplitWindow('off'),
    )
    await expect
      .poll(() => frame.evaluate(() => document.querySelectorAll('.ieum-split-mirror').length))
      .toBe(0)
  } finally {
    await closeAndSaveVideo(launched, 'hwp-live-split')
  }
})
