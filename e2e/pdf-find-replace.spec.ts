import { test, expect } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { launchShell, waitForPageWithUrl, closeAndSaveVideo, screenshotPath } from './helpers'

async function report(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage([420, 300])
    page.drawText('The draft plan replaces the old plan.', { x: 50, y: 220, size: 14, font })
    page.drawText('Every plan needs an owner.', { x: 50, y: 190, size: 14, font })
  }
  return doc.save()
}

/** Text of every page of the file, lines joined by single spaces */
async function fileText(path: string): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await readFile(path)), verbosity: 0 })
    .promise
  const pages: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent()
    pages.push(
      items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
  }
  return pages
}

test('find and replace edits the PDF text, in one undo step, and saves it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-pdf-find-replace-'))
  const pdfPath = join(dir, 'report.pdf')
  await writeFile(pdfPath, await report())

  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'pdf-find-replace',
    openFile: pdfPath,
  })
  try {
    const pdf = await waitForPageWithUrl(launched.app, '://pdf/')
    await expect(pdf.locator('.pdf-thumb')).toHaveCount(2, { timeout: 30_000 })

    // Ctrl+H opens the bar with the replace row
    await pdf.keyboard.press('Control+h')
    await pdf.locator('.pdf-search-bar .pdf-search-input').first().fill('plan')
    await expect(pdf.locator('.pdf-search-count')).toHaveText('1 / 6')
    const replacement = pdf.getByPlaceholder('Replace with')
    await replacement.fill('proposal')

    // one hit: it leaves the list and the next one becomes current
    await pdf.getByRole('button', { name: 'Replace', exact: true }).last().click()
    await expect(pdf.locator('.pdf-replace-status')).toHaveText('Replaced: 1.')
    await expect(pdf.locator('.pdf-search-count')).toHaveText('1 / 5')
    await expect(pdf.locator('.pdf-page .pdf-textedit-preview')).toContainText(
      'The draft proposal replaces the old plan.',
    )

    await pdf.getByRole('button', { name: 'Replace All' }).click()
    await expect(pdf.locator('.pdf-replace-status')).toHaveText('Replaced: 5.')
    await expect(pdf.locator('.pdf-search-count')).toHaveText('No results')
    await pdf.screenshot({ path: screenshotPath('pdf-find-replace-done') })

    // all five come back with one undo
    await pdf.locator('.pdf-thumb').first().click()
    await pdf.keyboard.press('ControlOrMeta+z')
    await expect(pdf.locator('.pdf-search-count')).toHaveText(/ \/ 5$/)
    await pdf.getByRole('button', { name: 'Replace All' }).click()
    await expect(pdf.locator('.pdf-search-count')).toHaveText('No results')

    await pdf.keyboard.press('ControlOrMeta+s')
    const page = 'The draft proposal replaces the old proposal. Every proposal needs an owner.'
    await expect.poll(() => fileText(pdfPath), { timeout: 20_000 }).toEqual([page, page])

    // the reloaded file is searched anew: the old word is gone, the new one is found
    await pdf.locator('.pdf-search-bar .pdf-search-input').first().fill('proposal')
    await expect(pdf.locator('.pdf-search-count')).toHaveText('1 / 6')
    await pdf.screenshot({ path: screenshotPath('pdf-find-replace-saved') })

    // Escape closes the bar; Ctrl+F opens it without the replace row
    await replacement.press('Escape')
    await expect(pdf.locator('.pdf-search-bar')).toHaveCount(0)
    await pdf.keyboard.press('ControlOrMeta+f')
    await expect(pdf.locator('.pdf-search-bar')).toBeVisible()
    await expect(pdf.locator('.pdf-replace-row')).toHaveCount(0)
  } finally {
    await closeAndSaveVideo(launched, 'pdf-find-replace')
  }
})
