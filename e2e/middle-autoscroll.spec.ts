/**
 * Middle-button autoscroll (decision 0200) against the production build, with
 * real mouse events: a middle click leaves the marker and scrolls toward the
 * pointer until a left click ends it — in the PDF pane, the Word page view, the
 * HWP editor's own frame and the Excel grid (a canvas).
 */
import { test, expect } from '@playwright/test'
import type { Frame, Page } from '@playwright/test'
import { join } from 'node:path'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

process.env.GENOFFICE_DEBUG_HOOKS = '1'

/** A PDF of `count` Letter pages with a line of text each */
function longPdf(count: number): Buffer {
  const content = 'BT /F1 28 Tf 72 700 Td (Scroll me) Tj ET'
  const pageIds = Array.from({ length: count }, (_, i) => 3 + i * 2)
  const fontId = 3 + count * 2
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Kids[${pageIds.map((n) => `${n} 0 R`).join(' ')}]/Count ${count}>>`,
  ]
  for (const n of pageIds) {
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 ${fontId} 0 R>>>>/Contents ${n + 1} 0 R>>`,
      `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    )
  }
  objects.push('<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>')
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xrefStart = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xrefStart}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

type Surface = Page | Frame

/** Offset of `surface`'s viewport inside the page, for page.mouse coordinates */
async function frameOffset(page: Page, surface: Surface): Promise<{ x: number; y: number }> {
  if (surface === page) return { x: 0, y: 0 }
  const box = await (await (surface as Frame).frameElement()).boundingBox()
  return { x: box!.x, y: box!.y }
}

/**
 * Middle-clicks at (x, y) of the surface, moves `dy` below, and checks that
 * `read` grows while the marker is up, then that a left click ends it.
 */
async function checkAutoscroll(
  page: Page,
  surface: Surface,
  point: { x: number; y: number },
  read: () => Promise<number>,
) {
  const off = await frameOffset(page, surface)
  const x = off.x + point.x
  const y = off.y + point.y
  await page.mouse.move(x, y)
  const before = await read()
  await page.mouse.down({ button: 'middle' })
  await page.mouse.up({ button: 'middle' })
  await expect(surface.locator('[data-autoscroll-marker]')).toHaveCount(1)
  await page.mouse.move(x, y + 150, { steps: 5 })
  await expect.poll(read, { timeout: 5_000 }).toBeGreaterThan(before + 100)

  await page.mouse.click(x, y + 150)
  await expect(surface.locator('[data-autoscroll-marker]')).toHaveCount(0)
  const stopped = await read()
  await page.waitForTimeout(400)
  expect(await read()).toBe(stopped)
}

test('PDF: a middle click autoscrolls, a middle drag still grabs the page', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-autoscroll-pdf-'))
  const pdfPath = join(dir, 'long.pdf')
  await writeFile(pdfPath, longPdf(12))
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'middle-autoscroll-pdf',
    openFile: pdfPath,
  })
  try {
    const pdf = await waitForPageWithUrl(launched.app, '://pdf/')
    await expect(pdf.locator('.pdf-page').first()).toBeVisible()
    const box = (await pdf.locator('.pdf-scroll').boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + 120 }
    const top = () => pdf.locator('.pdf-scroll').evaluate((el) => el.scrollTop)
    await checkAutoscroll(pdf, pdf, point, top)

    // held and dragged up, the page follows the pointer as before
    const before = await top()
    await pdf.mouse.move(point.x, point.y + 200)
    await pdf.mouse.down({ button: 'middle' })
    await pdf.mouse.move(point.x, point.y + 100, { steps: 4 })
    await pdf.mouse.move(point.x, point.y, { steps: 4 })
    await pdf.mouse.up({ button: 'middle' })
    expect(await top()).toBeGreaterThan(before + 150)
    await expect(pdf.locator('[data-autoscroll-marker]')).toHaveCount(0)
  } finally {
    await closeAndSaveVideo(launched)
  }
})

test('Word: a middle click autoscrolls the pages', async () => {
  const launched = await launchShell({
    onboardingSeen: true,
    openFile: join(__dirname, 'assets', 'justify-pagegap-fr.docx'),
    videoDir: 'middle-autoscroll-docs',
  })
  try {
    const docs = await waitForPageWithUrl(launched.app, '://docs/')
    const scroller = docs.locator('.editor-scroll').filter({ has: docs.locator('.ProseMirror') })
    await scroller.waitFor({ timeout: 60_000 })
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeGreaterThan(150)
    // On Linux a middle press over editable text pastes and is left alone, so
    // pick a gutter that sends the event to the document's scroll container.
    const point = await scroller.evaluate((target) => {
      const bounds = target.getBoundingClientRect()
      const y = Math.round(bounds.top + Math.min(100, bounds.height / 3))
      if (y + 150 >= bounds.bottom) return null
      for (let x = Math.ceil(bounds.left + 8); x < bounds.right - 8; x += 8) {
        const el = document.elementFromPoint(x, y)
        if (
          !el ||
          !target.contains(el) ||
          el.closest('[contenteditable="true"], input, textarea, a, button')
        ) {
          continue
        }
        for (let p: Element | null = el; p; p = p.parentElement) {
          const style = getComputedStyle(p)
          const scrolls = /^(auto|scroll|overlay)$/
          if (
            (scrolls.test(style.overflowY) && p.scrollHeight > p.clientHeight + 1) ||
            (scrolls.test(style.overflowX) && p.scrollWidth > p.clientWidth + 1)
          ) {
            if (p === target) return { x, y }
            break
          }
        }
      }
      return null
    })
    if (!point) throw new Error('no scrolling, non-editable spot beside the page')
    await checkAutoscroll(docs, docs, point, () => scroller.evaluate((el) => el.scrollTop))
  } finally {
    await closeAndSaveVideo(launched)
  }
})

test('HWP: a middle click autoscrolls inside the editor frame', async () => {
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'middle-autoscroll-hwp',
    openFile: join(__dirname, 'assets', 'hwp-full-page-table.hwp'),
  })
  try {
    const hwp = await waitForPageWithUrl(launched.app, '://hwp/')
    await hwp.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90_000 })
    let frame: Frame | undefined
    await expect
      .poll(() => (frame = hwp.frames().find((f) => f.url().includes('/studio/'))) !== undefined)
      .toBe(true)
    const studio = frame!
    await studio.locator('#scroll-content canvas').first().waitFor({ timeout: 60_000 })
    const box = (await studio.locator('#scroll-container').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width }
    }))!
    const point = { x: box.x + box.w / 2, y: box.y + 120 }
    const top = () => studio.locator('#scroll-container').evaluate((el) => el.scrollTop)
    await checkAutoscroll(hwp, studio, point, top)
  } finally {
    await closeAndSaveVideo(launched)
  }
})

test('Excel: a middle click autoscrolls the grid', async () => {
  const launched = await launchShell({ onboardingSeen: true, videoDir: 'middle-autoscroll-sheets' })
  try {
    const { app, page } = launched
    await page.locator('.quick-card', { hasText: 'Sheets' }).click()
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
    const firstRow = () =>
      sheets.evaluate(() => {
        const debug = (window as unknown as Record<string, unknown>).__genofficeDebug as {
          univerAPI: {
            getActiveWorkbook(): {
              getActiveSheet(): { getVisibleRange(): { startRow: number } }
            }
          }
        }
        // rows, as pixels: 20 a row is enough for "it moved a lot"
        return debug.univerAPI.getActiveWorkbook().getActiveSheet().getVisibleRange().startRow * 20
      })
    await checkAutoscroll(sheets, sheets, { x: grid.x + 300, y: grid.y + 120 }, firstRow)
  } finally {
    await closeAndSaveVideo(launched)
  }
})
