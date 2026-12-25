import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { launchShell, waitForPageWithUrl, closeAndSaveVideo, screenshotPath } from './helpers'

/** Two pages whose only ink sits near the top edge, so a half turn moves it to the bottom */
async function topInkPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const n of [1, 2])
    doc.addPage([612, 792]).drawText(`Page ${n}`, { x: 72, y: 680, size: 72, font })
  return doc.save()
}

/** Vertical center of the dark pixels in a page thumbnail, 0 (top) to 1 (bottom) */
const inkCenter = (pdf: Page, idx: number) =>
  pdf.locator(`.pdf-thumb[data-idx="${idx}"] canvas`).evaluate((el) => {
    const c = el as HTMLCanvasElement
    const { data, width, height } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    let sum = 0
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 128 || data[i]! > 100) continue
      sum += Math.floor(i / 4 / width)
      n++
    }
    return n ? sum / n / height : -1
  })

test('a page turns 180 degrees from the ribbon and the thumbnail menu, and saves that way', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-pdf-rotate-180-'))
  const pdfPath = join(dir, 'rotate.pdf')
  await writeFile(pdfPath, await topInkPdf())

  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'pdf-rotate-180',
    openFile: pdfPath,
  })
  try {
    const pdf = await waitForPageWithUrl(launched.app, '://pdf/')
    await expect(pdf.locator('.pdf-thumb')).toHaveCount(2, { timeout: 30_000 })
    await expect.poll(() => inkCenter(pdf, 0)).toBeGreaterThan(0)
    expect(await inkCenter(pdf, 0)).toBeLessThan(0.5)

    // Ribbon: the current page only
    await pdf.locator('.ribbon-tab', { hasText: /^Pages$/ }).click()
    await pdf.locator('button.rb-small', { hasText: '180°' }).click()
    await expect.poll(() => inkCenter(pdf, 0)).toBeGreaterThan(0.5)
    expect(await inkCenter(pdf, 1)).toBeLessThan(0.5)
    await pdf.screenshot({ path: screenshotPath('pdf-rotate-180-ribbon') })

    // Thumbnail menu: the page under the pointer
    await pdf.locator('.pdf-thumb[data-idx="1"]').click({ button: 'right' })
    await pdf.screenshot({ path: screenshotPath('pdf-rotate-180-menu') })
    await pdf.locator('.thumb-menu button', { hasText: '180°' }).click()
    await expect(pdf.locator('.thumb-menu')).toHaveCount(0)
    await expect.poll(() => inkCenter(pdf, 1)).toBeGreaterThan(0.5)

    await pdf.keyboard.press('ControlOrMeta+s')
    await expect
      .poll(async () =>
        (await PDFDocument.load(await readFile(pdfPath)))
          .getPages()
          .map((p) => p.getRotation().angle),
      )
      .toEqual([180, 180])
  } finally {
    await closeAndSaveVideo(launched, 'pdf-rotate-180')
  }
})
