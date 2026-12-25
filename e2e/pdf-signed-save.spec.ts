import { test, expect, type ElectronApplication } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import forge from 'node-forge'
import { PDFDocument } from 'pdf-lib'
import { signPdf } from '../apps/pdf/src/main/pdf-sign'
import { launchShell, waitForPageWithUrl, closeAndSaveVideo, screenshotPath } from './helpers'

async function signedPdf(): Promise<Uint8Array> {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + 86_400_000)
  const name = [{ name: 'commonName', value: 'Signer' }]
  cert.setSubject(name)
  cert.setIssuer(name)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'pw', { algorithm: '3des' })
  const doc = await PDFDocument.create()
  doc.addPage([400, 300]).drawText('Contract', { x: 60, y: 200 })
  doc.addPage([400, 300])
  return signPdf(await doc.save(), {
    p12: Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'),
    password: 'pw',
  })
}

/** Answer every message box with `response` and count them */
async function stubBoxes(app: ElectronApplication, response: number): Promise<void> {
  await app.evaluate(({ dialog }, answer) => {
    const state = globalThis as unknown as { __boxes?: number }
    state.__boxes ??= 0
    dialog.showMessageBox = (async () => {
      state.__boxes!++
      return { response: answer, checkboxChecked: false }
    }) as typeof dialog.showMessageBox
  }, response)
}
const boxes = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { __boxes?: number }).__boxes ?? 0)

test('a signed PDF is written over only once the person agrees', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-pdf-signed-save-'))
  const pdfPath = join(dir, 'contract.pdf')
  const original = Buffer.from(await signedPdf())
  await writeFile(pdfPath, original)
  const untouched = async () => (await readFile(pdfPath)).equals(original)

  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'pdf-signed-save',
    openFile: pdfPath,
  })
  try {
    const pdf = await waitForPageWithUrl(launched.app, '://pdf/')
    await expect(pdf.locator('.pdf-thumb')).toHaveCount(2, { timeout: 30_000 })
    await expect(pdf.locator('.pdf-sig-banner')).toBeVisible()
    await stubBoxes(launched.app, 1)

    await pdf.locator('.ribbon-tab', { hasText: /^Pages$/ }).click()
    await pdf.locator('button.rb-small', { hasText: '180°' }).click()

    // autosave holds back, says so once, and asks nothing
    await pdf.locator('.autosave-toggle').click()
    await pdf.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(pdf.getByText('not saved automatically')).toBeVisible()
    await pdf.screenshot({ path: screenshotPath('pdf-signed-save-held') })
    expect(await boxes(launched.app)).toBe(0)
    expect(await untouched()).toBe(true)

    // Cancel keeps the signed file and reports no failure
    await pdf.keyboard.press('ControlOrMeta+s')
    await expect.poll(() => boxes(launched.app)).toBe(1)
    await expect(pdf.getByText('Save failed', { exact: false })).toHaveCount(0)
    expect(await untouched()).toBe(true)

    // Save Anyway writes it; the next save has no signature left to ask about
    await stubBoxes(launched.app, 0)
    await pdf.keyboard.press('ControlOrMeta+s')
    await expect.poll(untouched).toBe(false)
    await expect.poll(() => boxes(launched.app)).toBe(2)
    await expect(pdf.locator('.pdf-sig-banner.invalid')).toBeVisible()
    await pdf.locator('button.rb-small', { hasText: '180°' }).click()
    const saved = await readFile(pdfPath)
    // autosave rests while the save above finishes, so the blur is sent until it is taken
    await expect
      .poll(async () => {
        await pdf.evaluate(() => window.dispatchEvent(new Event('blur')))
        return (await readFile(pdfPath)).equals(saved)
      })
      .toBe(false)
    expect(await boxes(launched.app)).toBe(2)
  } finally {
    await closeAndSaveVideo(launched, 'pdf-signed-save')
  }
})
