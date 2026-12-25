import { test, expect } from '@playwright/test'
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as CFB from 'cfb'
import JSZip from 'jszip'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

test.setTimeout(180_000)

for (const ext of ['hwp', 'hwpx'] as const) {
  test(`set, change and remove a password in the .${ext} editor`, async () => {
    const temp = await mkdtemp(join(tmpdir(), 'ieum-hwp-password-'))
    const path = join(temp, `memo.${ext}`)
    await copyFile(resolve(__dirname, '../apps/hwp/tests/fixtures', `memo.${ext}`), path)
    async function kind(bytes: Buffer) {
      if (ext === 'hwp') {
        const header = CFB.find(CFB.read(bytes, { type: 'buffer' }), '/FileHeader')
        return (Buffer.from(header!.content as Uint8Array).readUInt32LE(36) & 2) !== 0
          ? 'protected'
          : 'plain'
      }
      const zip = await JSZip.loadAsync(bytes)
      const manifest = await zip.file('META-INF/manifest.xml')!.async('string')
      return /<[^ >]*:encryption-data[ >]/.test(manifest) ? 'protected' : 'plain'
    }
    const first = await launchShell({
      onboardingSeen: true,
      openFile: path,
      videoDir: `hwp-password-${ext}`,
    })
    async function editorFor(app: typeof first.app) {
      const editor = await waitForPageWithUrl(app, '://hwp/')
      await expect(editor.locator('.hwp-app')).toHaveAttribute('data-phase', 'ready', {
        timeout: 60_000,
      })
      const frame = editor.frameLocator('.hwp-editor-host iframe')
      await expect(frame.locator('[data-cmd="ext:ieum-open-password"]')).toHaveCount(1)
      function command(name: string) {
        return frame.locator('body').evaluate((_, value) => {
          window.dispatchEvent(new CustomEvent('ieum:file-command', { detail: value }))
        }, name)
      }
      return { editor, command }
    }
    try {
      const { editor, command } = await editorFor(first.app)
      await command('password')
      const dialog = editor.getByRole('dialog', { name: 'Password to open', exact: true })
      await dialog.getByLabel('Password to open', { exact: true }).fill('fixture secret')
      await dialog.getByLabel('Confirm password', { exact: true }).fill('fixture secret')
      await dialog.getByRole('button', { name: 'Apply protection' }).click()
      await expect(dialog).toHaveCount(0)
      await command('save')
      await expect
        .poll(async () => kind(await readFile(path)), { timeout: 30_000 })
        .toBe('protected')
        .catch(async (error: Error) => {
          const notice = await editor
            .locator('.hwp-app')
            .textContent()
            .catch(() => null)
          throw new Error('HWP save notice: ' + notice?.slice(-1000), { cause: error })
        })
      const protectedFile = test.info().outputPath(`protected.${ext}`)
      await writeFile(protectedFile, await readFile(path))
      await test
        .info()
        .attach(`saved.${ext}`, { path: protectedFile, contentType: 'application/octet-stream' })
      const backup = await readFile(path + '.bak')
      expect(await kind(backup)).toBe('protected')
    } finally {
      await closeAndSaveVideo(first, `hwp-password-${ext}`)
    }
    const second = await launchShell({
      onboardingSeen: true,
      openFile: path,
      videoDir: `hwp-change-${ext}`,
    })
    try {
      const prompt = await waitForPageWithUrl(second.app, 'pdf-password.html')
      await prompt.locator('#password').fill('wrong password')
      await prompt.locator('#ok').click()
      await expect(prompt.locator('#error')).toBeVisible()
      await prompt.locator('#password').fill('fixture secret')
      await prompt.locator('#ok').click()
      const { editor, command } = await editorFor(second.app)
      const previous = await readFile(path)
      await command('password')
      const dialog = editor.getByRole('dialog', { name: 'Password to open', exact: true })
      await dialog.getByLabel('Password to open', { exact: true }).fill('changed fixture secret')
      await dialog.getByLabel('Confirm password', { exact: true }).fill('changed fixture secret')
      await dialog.getByRole('button', { name: 'Apply protection' }).click()
      await expect(dialog).toHaveCount(0)
      await command('save')
      await expect
        .poll(
          async () => {
            const latest = await readFile(path)
            return !latest.equals(previous) && (await kind(latest)) === 'protected'
          },
          { timeout: 30_000 },
        )
        .toBe(true)
    } finally {
      await closeAndSaveVideo(second, `hwp-change-${ext}`)
    }
    const third = await launchShell({
      onboardingSeen: true,
      openFile: path,
      videoDir: `hwp-unlock-${ext}`,
    })
    try {
      const prompt = await waitForPageWithUrl(third.app, 'pdf-password.html')
      await prompt.locator('#password').fill('fixture secret')
      await prompt.locator('#ok').click()
      await expect(prompt.locator('#error')).toBeVisible()
      await prompt.locator('#password').fill('changed fixture secret')
      await prompt.locator('#ok').click()
      const { editor, command } = await editorFor(third.app)
      await command('password')
      const dialog = editor.getByRole('dialog', { name: 'Password to open', exact: true })
      await dialog.getByRole('button', { name: 'Remove protection' }).click()
      await expect(dialog).toHaveCount(0)
      await command('save')
      await expect.poll(async () => kind(await readFile(path)), { timeout: 30_000 }).toBe('plain')
    } finally {
      await closeAndSaveVideo(third, `hwp-unlock-${ext}`)
    }
  })
}
