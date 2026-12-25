import { expect, test, type ElectronApplication } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

async function pickImport(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(
    ({ dialog }, { path, extension }) => {
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions
        const accepted = options.filters?.[0]?.extensions.includes(extension)
        return { canceled: !accepted, filePaths: accepted ? [path] : [] }
      }) as typeof dialog.showOpenDialog
    },
    { path, extension: extname(path).slice(1).toLowerCase() },
  )
}

test('Import pages inserts PNG, JPEG, and PDF at the chosen position', async () => {
  const testInfo = test.info()
  const pdfPath = testInfo.outputPath('document.pdf')
  const otherPath = testInfo.outputPath('appendix.pdf')
  const pngPath = testInfo.outputPath('scan.png')
  const jpgPath = testInfo.outputPath('photo.JPEG')
  const base: [number, number][] = [
    [400, 600],
    [500, 700],
  ]
  const doc = await PDFDocument.create()
  for (const size of base) doc.addPage(size)
  await writeFile(pdfPath, await doc.save({ useObjectStreams: false }))
  const other = await PDFDocument.create()
  other.addPage([330, 440])
  await writeFile(otherPath, await other.save({ useObjectStreams: false }))

  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'pdf-import-pages',
    openFile: pdfPath,
  })
  try {
    const images = await launched.app.evaluate(({ nativeImage }) => {
      const image = nativeImage.createFromBitmap(Buffer.alloc(320 * 480 * 4, 255), {
        width: 320,
        height: 480,
      })
      return {
        png: [...image.toPNG()],
        jpg: [...image.resize({ width: 480, height: 320 }).toJPEG(90)],
      }
    })
    await writeFile(pngPath, Uint8Array.from(images.png))
    await writeFile(jpgPath, Uint8Array.from(images.jpg))

    const page = await waitForPageWithUrl(launched.app, '://pdf/')
    const thumbs = page.locator('.pdf-thumb')
    const sizes = async () =>
      (await PDFDocument.load(await readFile(pdfPath)))
        .getPages()
        .map((p) => [p.getWidth(), p.getHeight()])
    await expect(thumbs).toHaveCount(2)
    await page.getByText('Pages', { exact: true }).first().click()
    await pickImport(launched.app, pngPath)
    await page.getByRole('button', { name: 'Import pages', exact: true }).click()
    await expect(thumbs).toHaveCount(3)
    const afterPng = [base[0], [240, 360], base[1]]
    await expect.poll(sizes).toEqual(afterPng)

    const importAfter = async (index: number, source: string) => {
      await pickImport(launched.app, source)
      await thumbs.nth(index).locator('.pdf-thumb-box').click({ button: 'right' })
      await page
        .locator('.thumb-menu')
        .getByRole('button', { name: 'Import pages', exact: true })
        .click()
    }
    await importAfter(1, jpgPath)
    await expect(thumbs).toHaveCount(4)
    const afterJpg = [base[0], [240, 360], [360, 240], base[1]]
    await expect.poll(sizes).toEqual(afterJpg)

    await expect(async () => {
      await page.keyboard.press('ControlOrMeta+z')
      await expect.poll(sizes, { timeout: 1500 }).toEqual(afterPng)
    }).toPass({ timeout: 15_000 })
    await expect(thumbs).toHaveCount(3)

    await importAfter(1, otherPath)
    await expect(thumbs).toHaveCount(4)
    await expect.poll(sizes).toEqual([base[0], [240, 360], [330, 440], base[1]])
  } finally {
    await closeAndSaveVideo(launched, 'pdf-import-pages')
  }
})
