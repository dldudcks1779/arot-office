import { test, expect } from '@playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

// the preload exposes window.__genofficeDebug only under this env var; the
// spec needs it to read Univer's visible range through the Facade
process.env.GENOFFICE_DEBUG_HOOKS = '1'

/**
 * Regression for "Ctrl+Shift+Down extends the selection but the viewport
 * stays put" (user report): the reveal on SetSelectionsOperation
 * scrolls to the anchor cell, which never moves while extending, so the
 * grid never followed the selection off-screen. The jump-nav override must
 * scroll the moving edge into view — and back when the selection shrinks.
 */

interface GridState {
  visible: { startRow: number; endRow: number }
  selection: { startRow: number; endRow: number }
}

async function gridState(sheets: Page): Promise<GridState> {
  return sheets.evaluate(() => {
    const debug = (window as unknown as Record<string, unknown>).__genofficeDebug as {
      univerAPI: {
        getActiveWorkbook(): {
          getActiveRange(): { getRange(): { startRow: number; endRow: number } } | null
          getActiveSheet(): { getVisibleRange(): { startRow: number; endRow: number } }
        }
      }
    }
    const workbook = debug.univerAPI.getActiveWorkbook()
    const visible = workbook.getActiveSheet().getVisibleRange()
    const selection = workbook.getActiveRange()?.getRange() ?? { startRow: -1, endRow: -1 }
    return {
      visible: { startRow: visible.startRow, endRow: visible.endRow },
      selection: { startRow: selection.startRow, endRow: selection.endRow },
    }
  })
}

test.describe('sheets: ctrl+shift+arrow scroll follow', () => {
  test('extending the selection to the sheet edge scrolls the moving edge into view', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'genoffice-jump-scroll-'))
    const launched = await launchShell({ onboardingSeen: true, videoDir: 'sheets-jump-scroll' })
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
      await sheets.waitForTimeout(1_500)

      const grid = await sheets.evaluate(() => {
        for (const canvas of document.querySelectorAll('canvas')) {
          const rect = canvas.getBoundingClientRect()
          if (rect.width > 500 && rect.height > 300) return { x: rect.x, y: rect.y }
        }
        return null
      })
      if (!grid) throw new Error('worksheet canvas not found')

      // a lone entry in A1: Ctrl+Shift+Down extends all the way to the last
      // row. Set the value through the Facade — typing it opens the cell
      // editor, whose hidden focus swallows the arrow shortcut afterwards.
      await sheets.evaluate(async () => {
        const debug = (window as unknown as Record<string, unknown>).__genofficeDebug as {
          univerAPI: {
            getActiveWorkbook(): {
              getActiveSheet(): {
                getRange(row: number, column: number): { setValue(v: number): Promise<unknown> }
              }
            }
          }
        }
        await debug.univerAPI.getActiveWorkbook().getActiveSheet().getRange(0, 0).setValue(42)
      })
      await sheets.mouse.click(grid.x + 46 + 43, grid.y + 24 + 12)
      await expect(sheets.locator('[data-u-comp="defined-name"] input')).toHaveValue('A1')
      const before = await gridState(sheets)
      expect(before.visible.startRow).toBe(0)
      expect(before.selection).toEqual({ startRow: 0, endRow: 0 })

      await sheets.keyboard.press('Control+Shift+ArrowDown')
      // the selection extends to the last row and the viewport follows the
      // moving bottom edge off the first screen
      await expect(async () => {
        const after = await gridState(sheets)
        expect(after.selection.startRow).toBe(0)
        expect(after.selection.endRow).toBeGreaterThan(before.visible.endRow)
        expect(after.visible.startRow).toBeGreaterThan(before.visible.endRow)
      }).toPass({ timeout: 10_000 })

      // shrinking back to the anchor must scroll the viewport back up
      await sheets.keyboard.press('Control+Shift+ArrowUp')
      await expect(async () => {
        const back = await gridState(sheets)
        expect(back.selection).toEqual({ startRow: 0, endRow: 0 })
        expect(back.visible.startRow).toBe(0)
      }).toPass({ timeout: 10_000 })
    } finally {
      await closeAndSaveVideo(launched, 'sheets-jump-scroll')
    }
  })
})

/**
 * The open cell editor is a DOM box above the canvas that carries the column
 * names and the frozen rows. Scrolling its cell under them must not lift the
 * editor over them (2026-12-22 report).
 */
test.describe('sheets: open cell editor while scrolling', () => {
  for (const frozenRows of [0, 1]) {
    test(`stays under the column names with ${frozenRows} frozen rows`, async () => {
      const name = `sheets-editor-scroll-${frozenRows}`
      const launched = await launchShell({ onboardingSeen: true, videoDir: name })
      try {
        const { app, page } = launched
        await page.locator('.quick-card').nth(1).click()
        const sheets = await waitForPageWithUrl(app, '://sheets/')
        await sheets.waitForFunction(() => document.body.textContent?.includes('Sheet1'), null, {
          timeout: 30_000,
        })
        await sheets.waitForTimeout(1_500)

        await sheets.evaluate(async (rows) => {
          const debug = (window as unknown as Record<string, unknown>).__genofficeDebug as {
            univerAPI: {
              getActiveWorkbook(): {
                getActiveSheet(): {
                  setRowHeight(row: number, height: number): unknown
                  setFrozenRows(rows: number): unknown
                }
              }
            }
          }
          const sheet = debug.univerAPI.getActiveWorkbook().getActiveSheet()
          await sheet.setRowHeight(1, 200)
          if (rows) await sheet.setFrozenRows(rows)
        }, frozenRows)
        await sheets.waitForTimeout(500)

        const grid = await sheets.evaluate(() => {
          for (const canvas of document.querySelectorAll('canvas')) {
            const rect = canvas.getBoundingClientRect()
            if (rect.width > 500 && rect.height > 300) return { x: rect.x, y: rect.y }
          }
          return null
        })
        if (!grid) throw new Error('worksheet canvas not found')

        // B2, a row tall enough to be cut in half by one wheel step
        const x = grid.x + 46 + 130
        await sheets.mouse.dblclick(x, grid.y + 150)
        await sheets.keyboard.type('note', { delay: 50 })
        const probe = (y: number) =>
          sheets.evaluate(
            ([px, py]) => {
              const box = [...document.querySelectorAll('.univer-absolute.univer-z-10')].find(
                (el) => el.querySelector('canvas') && el.getBoundingClientRect().width > 0,
              )
              if (!box) throw new Error('cell editor not found')
              return {
                top: box.getBoundingClientRect().top,
                bottom: box.getBoundingClientRect().bottom,
                hit: box.contains(document.elementFromPoint(px!, py!)),
              }
            },
            [x, y],
          )
        // the column header and a default row are 20px tall each
        const paneTop = grid.y + 20 + frozenRows * 20
        expect((await probe(grid.y + 150)).hit).toBe(true)

        await sheets.mouse.move(x + 300, grid.y + 300)
        await sheets.mouse.wheel(0, 100)
        await expect(async () => {
          const editor = await probe(grid.y + 12)
          // the cell really is under the header now, and still partly visible
          expect(editor.top).toBeLessThan(paneTop - 10)
          expect(editor.bottom).toBeGreaterThan(paneTop + 20)
          expect(editor.hit).toBe(false)
          expect((await probe(paneTop - 6)).hit).toBe(false)
          expect((await probe(paneTop + 10)).hit).toBe(true)
        }).toPass({ timeout: 10_000 })

        // scrolled back, the editor is whole again and never lost the focus
        await sheets.mouse.wheel(0, -300)
        await expect(async () => {
          expect((await probe(paneTop + 3 + (frozenRows ? 0 : 20))).hit).toBe(true)
        }).toPass({ timeout: 10_000 })
        await sheets.keyboard.type('!')
        await sheets.keyboard.press('Enter')
        await expect
          .poll(() =>
            sheets.evaluate(() => {
              const debug = (window as unknown as Record<string, unknown>).__genofficeDebug as {
                univerAPI: {
                  getActiveWorkbook(): {
                    getActiveSheet(): {
                      getRange(row: number, column: number): { getValue(): unknown }
                    }
                  }
                }
              }
              const sheet = debug.univerAPI.getActiveWorkbook().getActiveSheet()
              return [0, 1, 2].map((column) => sheet.getRange(1, column).getValue()).join('')
            }),
          )
          .toBe('note!')
      } finally {
        await closeAndSaveVideo(launched, name)
      }
    })
  }
})
