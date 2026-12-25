/**
 * 창 나누기 for a Markdown tab (decision 0228): splitting the only open document in the shell, or the
 * toolbar's Split, shows one document in two panes. Typing in the edited pane shows in the other;
 * a press in the other pane makes it the edited one with the caret where the press was. Real mouse
 * and keyboard events against the production build.
 */
import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { closeAndSaveVideo, launchShell, screenshotPath, waitForPageWithUrl } from './helpers'

interface TabsApiOnWindow {
  aiOfficeTabs: {
    list(): Promise<{ id: string; kind: string }[]>
    getSplit(): Promise<unknown>
    tearOff(id: string, screenX: number, screenY: number): Promise<boolean>
    dragTornWindow(screenX: number, screenY: number): void
    endTornDrag(): Promise<void>
  }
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

async function boxes(docs: Page) {
  return docs.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    return {
      real: rect(document.querySelector('.editor-scroll:not(.live-split-mirror)')),
      mirror: rect(document.querySelector('.live-split-mirror')),
    }
  })
}

test('a lone Markdown tab splits into two panes of one document', async () => {
  test.setTimeout(240_000)
  const launched = await launchShell({ videoDir: 'markdown-live-split', onboardingSeen: true })
  const { app, page } = launched
  try {
    await page.locator('.quick-card', { hasText: 'Markdown' }).click()
    const docs = await waitForPageWithUrl(app, '://markdown/', 60_000)
    const editor = docs.locator('.editor-scroll:not(.live-split-mirror) .ProseMirror')
    await editor.waitFor({ timeout: 60_000 })
    await editor.click()
    await docs.keyboard.type('FIRSTLINE')
    for (let i = 0; i < 50; i++) await docs.keyboard.press('Enter')
    await docs.keyboard.type('SECONDLINE')

    const tabs = await page.evaluate(() =>
      (window as unknown as TabsApiOnWindow).aiOfficeTabs.list(),
    )
    const docsTab = tabs.find((tab) => tab.kind === 'markdown')!
    await dropTabOnRightEdge(app, page, docsTab.id)

    // no shell split, no second copy: the editor split itself, side by side
    await expect(docs.locator('.live-split-mirror')).toHaveCount(1)
    expect(
      await page.evaluate(() => (window as unknown as TabsApiOnWindow).aiOfficeTabs.getSplit()),
    ).toBeNull()
    let b = await boxes(docs)
    expect(b.real!.x).toBeLessThan(b.mirror!.x)
    // the copy is not editable
    expect(
      await docs.locator('.live-split-mirror [contenteditable="true"]').count(),
      'nothing editable in the copy',
    ).toBe(0)

    // typing in the edited pane shows in the copy
    await docs.keyboard.type('XYZ')
    await expect(docs.locator('.live-split-mirror')).toContainText('SECONDLINEXYZ')

    // show the start in the copy and press on FIRSTLINE there
    await docs.evaluate(() => {
      document.querySelector('.live-split-mirror')!.scrollTop = 0
    })
    await docs.waitForTimeout(200)
    const first = await docs.evaluate(() => {
      const mirror = document.querySelector('.live-split-mirror')!
      const walker = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf('FIRSTLINE') ?? -1
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(node, at + 'FIRSTLINE'.length)
        range.collapse(true)
        const r = range.getBoundingClientRect()
        return { x: r.left, y: r.top + r.height / 2 }
      }
      return null
    })
    expect(first, 'FIRSTLINE is in the copy').not.toBeNull()
    await docs.mouse.click(first!.x - 2, first!.y)
    b = await boxes(docs)
    expect(b.real!.x, 'the pressed pane became the edited one').toBeGreaterThan(b.mirror!.x)

    // cut the first line there and paste it after the second line
    await docs.keyboard.press('End')
    await docs.keyboard.press('Shift+Home')
    await docs.keyboard.press('Control+x')
    await docs.keyboard.press('Control+End')
    await docs.keyboard.type(' + ')
    await docs.keyboard.press('Control+v')
    await expect(editor).toContainText('SECONDLINEXYZ + FIRSTLINE')
    expect(((await editor.textContent()) ?? '').match(/FIRSTLINE/g)).toHaveLength(1)
    await expect(docs.locator('.live-split-mirror')).toContainText('SECONDLINEXYZ + FIRSTLINE')
    await docs.screenshot({ path: screenshotPath('markdown-live-split') })

    // the toolbar's Split button closes it
    const split = docs.locator('button[aria-label="Split"]')
    // a narrow toolbar folds its trailing view tools behind More
    if (!(await split.isVisible())) await docs.locator('button[aria-label="More commands"]').click()
    await split.click()
    await expect(docs.locator('.live-split-mirror')).toHaveCount(0)
  } finally {
    await closeAndSaveVideo(launched, 'markdown-live-split')
  }
})
