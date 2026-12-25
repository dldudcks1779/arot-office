import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import officeCrypto from 'officecrypto-tool'
import { csvToXlsxBufferForOpen } from '../packages/xlsx-gateway/src/gateway/csv-import'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl, screenshotPath } from './helpers'

/**
 * A workbook or deck with an open password asks for it in the password window,
 * opens with the right one, and saves back still encrypted with that password.
 */
const PASSWORD = '열기-pw 1'
const KINDS = [
  {
    ext: 'xlsx',
    url: '://sheets/',
    channel: 'menu:action',
    fixture: async () => (await csvToXlsxBufferForOpen('Name,Score\nAda,10', 'Sheet1')).buffer,
    part: 'xl/workbook.xml',
  },
  {
    ext: 'pptx',
    url: '://slides/',
    channel: 'slides:menu',
    fixture: () =>
      readFile(
        resolve(__dirname, '../packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
      ),
    part: 'ppt/presentation.xml',
  },
]

test.setTimeout(180_000)

async function passwordWindow(app: ElectronApplication): Promise<Page> {
  return waitForPageWithUrl(app, 'pdf-password.html')
}

async function submit(page: Page, password: string): Promise<void> {
  await page.locator('#password').fill(password)
  await page.locator('#ok').click()
}

/**
 * Cancels the password window, which closes that window itself. Playwright can
 * see the close before the click returns and report it as an error; that one
 * error is the success case here, so it is taken instead of failing the test.
 * Anything else (the button missing, the app gone before the click) still fails.
 */
async function cancelPasswordWindow(page: Page): Promise<void> {
  await page
    .locator('#cancel')
    .click()
    .catch((error: unknown) => {
      if (!(error instanceof Error) || !/has been closed/.test(error.message)) throw error
    })
}

for (const { ext, url, channel, fixture, part } of KINDS) {
  test(`encrypted .${ext} asks for its password, opens and saves encrypted`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'genoffice-locked-'))
    const filePath = join(dir, `locked.${ext}`)
    const encrypted = officeCrypto.encrypt(await fixture(), { password: PASSWORD })
    await writeFile(filePath, encrypted)
    const launched = await launchShell({
      onboardingSeen: true,
      videoDir: `open-locked-${ext}`,
      openFile: filePath,
    })
    const { app } = launched
    try {
      const prompt = await passwordWindow(app)
      await expect(prompt.locator('#file')).toContainText(`locked.${ext}`)
      await submit(prompt, 'wrong password')
      await expect(prompt.locator('#error')).toBeVisible({ timeout: 15_000 })
      await prompt.screenshot({ path: screenshotPath(`locked-${ext}-retry`) })
      await submit(prompt, PASSWORD)

      const editor = await waitForPageWithUrl(app, url)
      // the document really opened: its sheet tab / slide text is in the DOM
      await editor.waitForFunction(
        (kind) =>
          kind === 'xlsx'
            ? document.body.textContent?.includes('Sheet1')
            : document.querySelectorAll('[data-slide-index], .slide-thumb, canvas').length > 0,
        ext,
        { timeout: 30_000 },
      )
      await editor.waitForTimeout(1_500)
      await editor.screenshot({ path: screenshotPath(`locked-${ext}-opened`) })

      const before = (await stat(filePath)).mtimeMs
      if (ext === 'xlsx') {
        // a sheets Save with no edits is a no-op: type into A1 first
        const grid = await editor.evaluate(() => {
          for (const canvas of document.querySelectorAll('canvas')) {
            const rect = canvas.getBoundingClientRect()
            if (rect.width > 500 && rect.height > 300) return { x: rect.x, y: rect.y }
          }
          return null
        })
        if (!grid) throw new Error('worksheet canvas not found')
        await editor.mouse.click(grid.x + 46 + 43, grid.y + 24 + 12)
        await editor.keyboard.type('Locked', { delay: 50 })
        await editor.keyboard.press('Enter')
      }
      await app.evaluate(
        ({ webContents }, [u, ch]) => {
          webContents
            .getAllWebContents()
            .find((w) => w.getURL().includes(u))
            ?.send(ch, 'save')
        },
        [url, channel],
      )
      await expect
        .poll(async () => (await stat(filePath)).mtimeMs, { timeout: 20_000 })
        .toBeGreaterThan(before)
      // let an in-flight atomic rename settle before reading
      await editor.waitForTimeout(500)
      const saved = await readFile(filePath)
      expect(saved.subarray(0, 4).toString('hex')).toBe('d0cf11e0')
      expect(officeCrypto.isEncrypted(saved)).toBe(true)
      const plain = await officeCrypto.decrypt(saved, { password: PASSWORD })
      const zip = await JSZip.loadAsync(plain)
      expect(zip.file(part)).not.toBeNull()
      if (ext === 'xlsx') {
        const texts = await Promise.all(
          Object.keys(zip.files)
            .filter((name) => /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name))
            .map((name) => zip.file(name)!.async('string')),
        )
        expect(texts.join('')).toContain('Locked')
      }
      // no plaintext copy was left next to the file
      const siblings = (await import('node:fs')).readdirSync(dir)
      expect(siblings).toEqual([`locked.${ext}`])
    } finally {
      await closeAndSaveVideo(launched, `open-locked-${ext}`)
    }
  })

  test(`cancelling the password for .${ext} leaves the file untouched`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'genoffice-locked-cancel-'))
    const filePath = join(dir, `locked.${ext}`)
    const encrypted = officeCrypto.encrypt(await fixture(), { password: PASSWORD })
    await writeFile(filePath, encrypted)
    const launched = await launchShell({
      onboardingSeen: true,
      videoDir: `open-locked-cancel-${ext}`,
      openFile: filePath,
    })
    try {
      const prompt = await passwordWindow(launched.app)
      await cancelPasswordWindow(prompt)
      const editor = await waitForPageWithUrl(launched.app, url)
      await editor.waitForTimeout(2_000)
      await editor.screenshot({ path: screenshotPath(`locked-${ext}-cancelled`) })
      expect(Buffer.compare(await readFile(filePath), encrypted)).toBe(0)
    } finally {
      await closeAndSaveVideo(launched, `open-locked-cancel-${ext}`)
    }
  })
}

for (const { ext, url, channel, fixture, part } of KINDS) {
  test(`set, change and clear the open password in a .${ext} editor`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'genoffice-password-edit-'))
    const filePath = join(dir, `sample.${ext}`)
    await writeFile(filePath, await fixture())
    const launched = await launchShell({
      onboardingSeen: true,
      videoDir: `edit-password-${ext}`,
      openFile: filePath,
    })
    const { app } = launched
    try {
      const editor = await waitForPageWithUrl(app, url)
      await editor.getByRole('button', { name: 'Review', exact: true }).click()
      const open = async () => {
        await editor.getByRole('button', { name: 'Password to open', exact: true }).click()
        return editor.getByRole('dialog', { name: 'Password to open', exact: true })
      }
      const save = async () =>
        app.evaluate(
          ({ webContents }, [url, channel]) => {
            webContents
              .getAllWebContents()
              .find((wc) => wc.getURL().includes(url))
              ?.send(channel, 'save')
          },
          [url, channel],
        )
      const change = async (password: string) => {
        const dialog = await open()
        await dialog.getByLabel('Password to open', { exact: true }).fill(password)
        await dialog.getByLabel('Confirm password', { exact: true }).fill(password)
        await dialog.getByRole('button', { name: 'Apply protection' }).click()
        await expect(dialog).toHaveCount(0)
        if (ext === 'xlsx') {
          await app.evaluate(({ dialog }) => {
            dialog.showSaveDialog = async () => ({ canceled: true, filePath: '' })
          })
          await expect(
            editor.evaluate(() =>
              window.desktopApi.exportCsv({
                fileName: 'password-check.csv',
                content: 'test',
                hasFormulas: false,
              }),
            ),
          ).rejects.toThrow('Changes apply when you save')
        }
        await save()
        await expect
          .poll(
            async () => {
              try {
                const bytes = await readFile(filePath)
                if (!officeCrypto.isEncrypted(bytes)) return false
                const plain = await officeCrypto.decrypt(bytes, { password })
                return (await JSZip.loadAsync(plain)).file(part) !== null
              } catch {
                return false
              }
            },
            { timeout: 30_000 },
          )
          .toBe(true)
          .catch(async (error: Error) => {
            const status = await editor
              .locator('.workbook-status, .statusbar')
              .first()
              .textContent()
              .catch(() => null)
            throw new Error('Editor status after save: ' + status, { cause: error })
          })
      }
      await change(PASSWORD)
      await change('New password 2')
      const protectedFile = test.info().outputPath(`protected.${ext}`)
      await writeFile(protectedFile, await readFile(filePath))
      await test
        .info()
        .attach(`saved.${ext}`, { path: protectedFile, contentType: 'application/octet-stream' })
      await expect(
        officeCrypto.decrypt(await readFile(filePath), { password: PASSWORD }),
      ).rejects.toThrow()
      const dialog = await open()
      await dialog.getByRole('button', { name: 'Remove protection' }).click()
      await expect(dialog).toHaveCount(0)
      await save()
      await expect
        .poll(async () => !officeCrypto.isEncrypted(await readFile(filePath)), { timeout: 30_000 })
        .toBe(true)
      expect((await JSZip.loadAsync(await readFile(filePath))).file(part)).not.toBeNull()
    } finally {
      await closeAndSaveVideo(launched, `edit-password-${ext}`)
    }
  })
}

test('a password-only .xlsm save preserves the VBA payload and its relationship', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-xlsm-password-'))
  const filePath = join(dir, 'macro-fixture.xlsm')
  const source = (await csvToXlsxBufferForOpen('Name,Score\nAda,10', 'Sheet1')).buffer
  const zip = await JSZip.loadAsync(source)
  const vba = Buffer.from('synthetic VBA archive payload')
  const types = await zip.file('[Content_Types].xml')!.async('string')
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string')
  zip.file(
    '[Content_Types].xml',
    types
      .replace(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
        'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
      )
      .replace(
        '</Types>',
        '<Override PartName="/xl/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>',
      ),
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdMacroFixture" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
    ),
  )
  zip.file('xl/vbaProject.bin', vba)
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }))
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'password-xlsm',
    openFile: filePath,
  })
  try {
    const { app } = launched
    const editor = await waitForPageWithUrl(app, '://sheets/')
    await editor.getByRole('button', { name: 'Review', exact: true }).click()
    await editor.getByRole('button', { name: 'Password to open', exact: true }).click()
    const dialog = editor.getByRole('dialog', { name: 'Password to open', exact: true })
    await dialog.getByLabel('Password to open', { exact: true }).fill(PASSWORD)
    await dialog.getByLabel('Confirm password', { exact: true }).fill(PASSWORD)
    await dialog.getByRole('button', { name: 'Apply protection' }).click()
    await expect(dialog).toHaveCount(0)
    await app.evaluate(({ webContents }) => {
      webContents
        .getAllWebContents()
        .find((wc) => wc.getURL().includes('://sheets/'))
        ?.send('menu:action', 'save')
    })
    await expect
      .poll(async () => officeCrypto.isEncrypted(await readFile(filePath)), { timeout: 30_000 })
      .toBe(true)
    const saved = await JSZip.loadAsync(
      await officeCrypto.decrypt(await readFile(filePath), { password: PASSWORD }),
    )
    expect(await saved.file('xl/vbaProject.bin')!.async('nodebuffer')).toEqual(vba)
    expect(await saved.file('xl/_rels/workbook.xml.rels')!.async('string')).toContain(
      'Target="vbaProject.bin"',
    )
    expect(await saved.file('[Content_Types].xml')!.async('string')).toContain(
      'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
    )
  } finally {
    await closeAndSaveVideo(launched, 'password-xlsm')
  }
})
