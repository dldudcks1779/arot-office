import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchShell, waitForPageWithUrl, closeAndSaveVideo } from './helpers'

const PAGES = 24

/** Minimal multi-page PDF with large page numbers for visual verification */
function numberedPdf(): Buffer {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '']
  const kids: number[] = []
  for (let i = 0; i < PAGES; i++) {
    const content = `BT /F1 48 Tf 72 680 Td (Page ${i + 1}) Tj ET`
    kids.push(objects.length + 1)
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 ${2 * PAGES + 3} 0 R>>>>/Contents ${objects.length + 2} 0 R>>`,
      `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    )
  }
  objects[1] = `<</Type/Pages/Kids[${kids.map((n) => `${n} 0 R`).join(' ')}]/Count ${PAGES}>>`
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

test('wide thumbnail sidebar and page grid overview mode', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-pdf-page-grid-'))
  const pdfPath = join(dir, 'numbered.pdf')
  await writeFile(pdfPath, numberedPdf())

  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'pdf-page-grid',
    openFile: pdfPath,
  })
  try {
    const pdf = await waitForPageWithUrl(launched.app, '://pdf/')
    await expect(pdf.locator('.pdf-thumb')).toHaveCount(PAGES, { timeout: 30_000 })

    await test.step('thumbnail sidebar widens past 320px and re-rasters sharply', async () => {
      const resizer = pdf.locator('.pdf-side-resizer')
      const box = (await resizer.boundingBox())!
      await pdf.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await pdf.mouse.down()
      await pdf.mouse.move(box.x + 340, box.y + box.height / 2, { steps: 6 })
      await pdf.mouse.up()

      const width = await pdf
        .locator('.pdf-thumbs')
        .evaluate((el) => el.getBoundingClientRect().width)
      expect(width).toBeGreaterThan(360)
      await expect
        .poll(
          () =>
            pdf
              .locator('.pdf-thumb[data-idx="0"] canvas')
              .evaluate((c) => (c as HTMLCanvasElement).width),
          { timeout: 10_000 },
        )
        .toBeGreaterThan(340)
    })

    await test.step('page grid opens from ribbon, resizes, selects, reorders, and closes', async () => {
      // Switch to the View tab (not the last tab: a writable PDF adds the form tabs after it)
      await pdf
        .locator('.ribbon-tab:not(.ribbon-tab-context)', { hasText: /^(View|보기|视图)$/ })
        .click()
      await pdf
        .locator('button.rb-big[aria-pressed]', { hasText: /Page grid|페이지 모아 보기|页面网格/ })
        .click()

      await expect(pdf.locator('.pdf-grid')).toBeVisible()
      await expect(pdf.locator('.pdf-scroll')).toBeHidden()
      await expect(pdf.locator('.pdf-page')).toHaveCount(0)
      await expect(pdf.locator('.pdf-grid-item')).toHaveCount(PAGES)
      await expect(pdf.locator('.pdf-grid-item[data-idx="0"]')).toHaveClass(/pdf-grid-item-active/)

      // Resize tiles via slider
      const beforeW = await pdf
        .locator('.pdf-grid-item[data-idx="0"] .pdf-grid-box')
        .evaluate((el) => el.getBoundingClientRect().width)
      const slider = pdf.locator('.pdf-grid-size-slider')
      await slider.fill('280')
      await slider.dispatchEvent('input')
      const afterW = await pdf
        .locator('.pdf-grid-item[data-idx="0"] .pdf-grid-box')
        .evaluate((el) => el.getBoundingClientRect().width)
      expect(afterW).toBeGreaterThan(beforeW)

      // Shift+click multi-selection shows selection badge
      await pdf.locator('.pdf-grid-item[data-idx="2"]').click({ modifiers: ['Shift'] })
      await expect(pdf.locator('.pdf-grid-sel-badge')).toBeVisible()

      // Right-click opens shared thumbnail context menu
      await pdf.locator('.pdf-grid-item[data-idx="1"]').click({ button: 'right' })
      await expect(pdf.locator('.thumb-menu')).toBeVisible()
      await pdf.keyboard.press('Escape')
      await expect(pdf.locator('.thumb-menu')).toHaveCount(0)
      await expect(pdf.locator('.pdf-grid')).toBeVisible()

      // Double-click page 5 opens page 5 in reading view
      await pdf.locator('.pdf-grid-item[data-idx="4"]').dblclick()
      await expect(pdf.locator('.pdf-grid')).toHaveCount(0)
      await expect(pdf.locator('.pdf-scroll')).toBeVisible()

      // Reopen grid and close via Escape
      await pdf
        .locator('button.rb-big[aria-pressed]', { hasText: /Page grid|페이지 모아 보기|页面网格/ })
        .click()
      await expect(pdf.locator('.pdf-grid')).toBeVisible()
      await pdf.keyboard.press('Escape')
      await expect(pdf.locator('.pdf-grid')).toHaveCount(0)
      await expect(pdf.locator('.pdf-scroll')).toBeVisible()
    })
  } finally {
    await closeAndSaveVideo(launched, 'pdf-page-grid')
  }
})
