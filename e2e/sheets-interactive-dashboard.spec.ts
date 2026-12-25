import { test, expect, type ElectronApplication } from '@playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell, stubAiReady, waitForPageWithUrl } from './helpers'

/**
 * End-to-end regression for file-backed new spreadsheet + pasted user data +
 * AI read/reply flow. Uses `stubAiReady` plus a scripted `ai:stream` handler so
 * no real subscription CLI (`claude` / `codex` / `agy`) is ever invoked.
 */

async function installScriptedReadStream(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain, webContents }) => {
    const proto = Object.getPrototypeOf(webContents.getAllWebContents()[0]) as {
      send: (channel: string, ...args: unknown[]) => void
    }
    const realSend = proto.send
    let turn = 0
    ipcMain.removeHandler('ai:stream')
    ipcMain.handle(
      'ai:stream',
      (
        event,
        request: { requestId: string; messages: Array<{ role: string; content: unknown }> },
      ) => {
        const send = (chunk: Record<string, unknown>) =>
          realSend.call(event.sender, 'ai:stream-chunk', {
            requestId: request.requestId,
            ...chunk,
          })
        turn += 1
        if (turn === 1) {
          send({
            type: 'tool-call',
            toolCall: {
              id: 'dash-read-1',
              name: 'read_range',
              input: { range: 'A1:B3' },
            },
          })
          send({ type: 'done' })
          return
        }
        const rawMessages = JSON.stringify(request.messages)
        const sawRegion = rawMessages.includes('Seoul') && rawMessages.includes('120')
        send({
          type: 'delta',
          text: sawRegion
            ? 'Read pasted table: Seoul=120, Busan=85.'
            : 'Could not read pasted cells.',
        })
        send({ type: 'done' })
      },
    )
  })
}

test.describe('sheets: interactive dashboard & pasted data AI read', () => {
  test('new sheet paste is immediately readable by the AI assistant', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'genoffice-sheets-dashboard-'))
    const launched = await launchShell({
      onboardingSeen: true,
      videoDir: 'sheets-interactive-dashboard',
      recordVideo: false,
    })
    try {
      const { app, page } = launched
      await app.evaluate(({ app: electronApp }, dir) => {
        electronApp.setPath('documents', dir)
      }, scratch)

      await expect(page.locator('.quick-card').nth(1)).toContainText('Sheets')
      await page.locator('.quick-card').nth(1).click()

      const sheets = await waitForPageWithUrl(app, '://sheets/')
      await sheets.waitForFunction(() => document.body.textContent?.includes('Sheet1'), null, {
        timeout: 30_000,
      })
      await sheets.waitForTimeout(1_200)

      // Stub AI before interacting with the AI panel so no real CLI is reached.
      await stubAiReady(app)
      await installScriptedReadStream(app)

      // Paste tabular data into A1:B3 via clipboard.
      await app.evaluate(({ clipboard }) => {
        clipboard.writeText('Region\tSales\nSeoul\t120\nBusan\t85')
      })
      const grid = await sheets.evaluate(() => {
        for (const canvas of document.querySelectorAll('canvas')) {
          const rect = canvas.getBoundingClientRect()
          if (rect.width > 500 && rect.height > 300) return { x: rect.x, y: rect.y }
        }
        return null
      })
      if (!grid) throw new Error('worksheet canvas not found')
      await sheets.mouse.click(grid.x + 46 + 43, grid.y + 24 + 12)
      await expect(sheets.locator('[data-u-comp="defined-name"] input')).toHaveValue('A1')
      await sheets.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v')
      await sheets.waitForTimeout(500)

      // Open the AI panel if collapsed, send a prompt, and verify AI reads the pasted values.
      const composer = sheets.locator('.copilot textarea')
      if (!(await composer.isVisible())) {
        await sheets.locator('.ai-rail, .ribbon .ai-entry').first().click()
      }
      await expect(composer).toBeVisible({ timeout: 10_000 })
      await composer.fill('Summarize the pasted table')
      await composer.press('Enter')

      await expect(sheets.locator('.ai-msg-assistant').last()).toContainText(
        'Read pasted table: Seoul=120, Busan=85.',
        { timeout: 15_000 },
      )
    } finally {
      await closeAndSaveVideo(launched, 'sheets-interactive-dashboard')
    }
  })
})
