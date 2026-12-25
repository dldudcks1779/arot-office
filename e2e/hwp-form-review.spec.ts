import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  closeAndSaveVideo,
  launchShell,
  screenshotPath,
  stubAiReady,
  waitForPageWithUrl,
} from './helpers'

type Format = 'hwp' | 'hwpx'
type Tool = { name: string; input: object }

async function fixture(file: string, bodyOnly = false) {
  const core = await import('@rhwp/core')
  await core.default({
    module_or_path: readFileSync(join(__dirname, '../vendor/rhwp-core/rhwp_bg.wasm')),
  })
  const doc = new core.HwpDocument(
    readFileSync(join(__dirname, '../apps/hwp/src/renderer/assets/blank.hwp')),
  )
  try {
    doc.insertText(0, 0, 0, bodyOnly ? '신청인 ○○○ / 일시 YYYY' : '행사 참가 신청서')
    if (!bodyOnly) {
      doc.splitParagraph(0, 0, doc.getLogicalLength(0, 0))
      doc.pasteHtml(
        0,
        1,
        0,
        '<table><tr><td>기관명</td><td></td></tr><tr><td>성명 (필수)</td><td></td></tr><tr><td>서명 (직접 기입)</td><td></td></tr><tr><td>소속</td><td></td></tr></table>',
      )
      doc.insertClickHereFieldByPath(
        0,
        1,
        JSON.stringify([{ controlIndex: 0, cellIndex: 3, cellParaIndex: 0 }]),
        0,
        '입력하세요',
        '',
        '',
        true,
      )
    }
    writeFileSync(file, file.endsWith('.hwpx') ? doc.exportHwpx() : doc.exportHwp())
  } finally {
    doc.free()
  }
}

interface Capture {
  requests: unknown[]
  records: unknown[]
}
type TestMain = typeof globalThis & { formCapture: Capture }

// Observe both outbound paths, even if an unexpected second call is made.
async function script(app: ElectronApplication, tools: Tool[]) {
  await stubAiReady(app)
  await app.evaluate(({ ipcMain }, calls) => {
    const seen: Capture = { requests: [], records: [] }
    ;(globalThis as TestMain).formCapture = seen
    ipcMain.removeHandler('project:appendChat')
    ipcMain.handle('project:appendChat', (_event, entry) => {
      seen.records.push(entry)
    })
    ipcMain.removeHandler('ai:stream')
    ipcMain.handle('ai:stream', (event, request: { requestId: string }) => {
      const i = seen.requests.push(request) - 1
      const send = (chunk: object) =>
        event.sender.send('ai:stream-chunk', { requestId: request.requestId, ...chunk })
      if (calls[i]) send({ type: 'tool-call', toolCall: { id: 'form-' + i, ...calls[i] } })
      else send({ type: 'delta', text: 'Done.' })
      send({ type: 'done' })
    })
  }, tools)
}
const capture = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as TestMain).formCapture)

async function open(app: ElectronApplication, shell: Page, path: string) {
  await shell.evaluate((file) => window.aiOffice.openPath(file), path)
  const page = await waitForPageWithUrl(app, '://hwp/')
  await page.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90000 })
  await expect(
    page.frameLocator('.hwp-editor-host iframe').locator('[data-cmd="ext:ieum-save"]'),
  ).toHaveCount(1)
  return page
}

async function ask(page: Page, prompt = 'Fill in the supplied form.') {
  if (await page.locator('.ai-dock.collapsed').count()) await page.locator('.ai-rail').click()
  await page.locator('.ai-input-box textarea').fill(prompt)
  await page.locator('.ai-send-btn').click()
  await expect(page.locator('.form-review-summary')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.doc-check')).toHaveCount(0)
  await page.locator('.form-review-summary').press('Enter')
  await expect(page.locator('.form-review')).toBeFocused()
}

async function documentState(page: Page) {
  const frame = page.frames().find((f) => f.url().includes('/studio/'))!
  return frame.evaluate(async () => {
    const studio = (
      window as unknown as {
        rhwpStudio: {
          plugins: { invoke(id: string, name: string, args: unknown[]): Promise<unknown> }
        }
      }
    ).rhwpStudio
    const invoke = (name: string, ...args: unknown[]) =>
      studio.plugins.invoke('ieum-agent', name, args)
    const table = (await invoke('readTable', 1)) as {
      rows: number
      cols: number
      cells: { text: string }[]
    }
    const fields = (await invoke('listFields')) as { value: string }[]
    return {
      rows: table.rows,
      cols: table.cols,
      organization: table.cells[1].text,
      answer: fields[0].value,
      signature: table.cells[5].text,
    }
  })
}

async function navigationState(page: Page) {
  const frame = page.frames().find((f) => f.url().includes('/studio/'))!
  return frame.evaluate(async () => {
    type Input = { cursor: { getPosition(): { cellIndex?: number } } }
    type Command = {
      id: string
      label: string
      execute(services: { getInputHandler(): Input }): void
    }
    type Probe = {
      automation: { registerCommand(command: Command): void; execute(id: string): void }
      plugins: { invoke(id: string, name: string, args: unknown[]): Promise<unknown> }
      readReviewCell?: () => number
    }
    const studio = (window as unknown as { rhwpStudio: Probe }).rhwpStudio
    if (!studio.readReviewCell) {
      let cell = -1
      studio.automation.registerCommand({
        id: 'ext:e2e-form-cell',
        label: 'Read cursor cell',
        execute(services) {
          cell = services.getInputHandler().cursor.getPosition().cellIndex ?? -1
        },
      })
      studio.readReviewCell = () => {
        studio.automation.execute('ext:e2e-form-cell')
        return cell
      }
    }
    return {
      cell: studio.readReviewCell(),
      revision: await studio.plugins.invoke('ieum-agent', 'documentRevision', []),
      outside: await studio.plugins.invoke('ieum-agent', 'foreignChanges', []),
    }
  })
}

async function saveAndReopen(
  app: ElectronApplication,
  shell: Page,
  page: Page,
  path: string,
  value: string,
) {
  await page.evaluate(() => {
    document
      .querySelector<HTMLIFrameElement>('.hwp-editor-host iframe')!
      .contentWindow!.dispatchEvent(new CustomEvent('ieum:file-command', { detail: 'save' }))
  })
  const { HwpDocument } = await import('@rhwp/core')
  await expect
    .poll(
      () => {
        const saved = new HwpDocument(readFileSync(path))
        try {
          return JSON.parse(saved.getFieldList())[0]?.value
        } finally {
          saved.free()
        }
      },
      { timeout: 30000 },
    )
    .toBe(value)
  await shell.evaluate(async () => {
    const api = window.aiOfficeTabs
    const tab = (await api.list()).find((t) => t.kind === 'hwp')!
    await api.close(tab.id)
  })
  await expect.poll(() => page.isClosed()).toBe(true)
  return open(app, shell, path)
}

for (const format of ['hwp', 'hwpx'] as Format[]) {
  test('reviews the edited table, repairs one field locally and reopens ' + format, async () => {
    test.setTimeout(180000)
    const name = 'hwp-form-review-' + format
    const launched = await launchShell({
      onboardingSeen: true,
      videoDir: name,
      settings: { theme: 'light' },
    })
    const { app, page: shell, userDataDir } = launched
    try {
      const path = join(userDataDir, 'application.' + format)
      await fixture(path)
      await script(app, [
        { name: 'fill_cells', input: { table: 1, cells: [{ row: 1, col: 2, text: '가람센터' }] } },
      ])
      const page = await open(app, shell, path)
      const original = { rows: 4, cols: 2, organization: '', answer: '', signature: '' }
      await expect.poll(() => documentState(page)).toEqual(original)
      await ask(page)
      const review = page.locator('.form-review')
      const checked = review.locator('[role=status]')
      const priority = review.locator('details[data-group=priority]')
      const applied = { ...original, organization: '가람센터' }
      await expect(checked).toContainText('Items to review: 1')
      await expect(checked).not.toContainText('Cannot compare')
      await expect(priority.locator('li')).toHaveCount(1)
      await expect(priority).toContainText('Empty field')
      await expect(review.locator('details[data-group=personal]')).toContainText('서명')
      await expect(
        review.locator('details[data-group=personal] button', { hasText: 'Enter value' }),
      ).toHaveCount(0)
      await expect(review.locator('details[data-group=candidate]')).toHaveJSProperty('open', false)
      await expect.poll(() => documentState(page)).toEqual(applied)
      const value = '가람담당자'
      const before = await capture(app)
      expect(before.requests).toHaveLength(2)
      expect(before.records.length).toBeGreaterThanOrEqual(2)
      const at = await navigationState(page)
      await priority.locator('.form-review-location').press('Enter')
      // Visiting an empty field must not clear its guide or expire the review.
      await expect.poll(() => navigationState(page)).toEqual({ ...at, cell: 3 })
      const edit = priority.getByRole('button', { name: 'Enter value' })
      await edit.press('Enter')
      const box = review.locator('textarea')
      await expect(box).toBeFocused()
      const cdp = await page.context().newCDPSession(page)
      try {
        await cdp.send('Input.imeSetComposition', {
          text: '가',
          selectionStart: 1,
          selectionEnd: 1,
        })
        await expect(box).toHaveValue('가')
        await box.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
        await expect.poll(() => documentState(page)).toEqual(applied)
        await cdp.send('Input.insertText', { text: value })
      } finally {
        await cdp.detach()
      }
      await expect(box).toHaveValue(value)
      await page.screenshot({ path: screenshotPath(name + '-entry') })
      const apply = review.getByRole('button', { name: 'Apply', exact: true })
      await apply.press('Enter')

      await expect(checked).toContainText('Value applied.')
      await expect(checked).toContainText('Nothing to review')
      await expect.poll(() => documentState(page)).toEqual({ ...applied, answer: value })
      await expect(page.locator('.form-review-summary')).toContainText('Nothing to review')
      const frame = page.locator('.hwp-editor-host iframe')
      await frame.click({ position: { x: 100, y: 225 } })
      await page.keyboard.press('ControlOrMeta+z')
      await expect.poll(() => documentState(page)).toEqual(applied)
      await expect(checked).toContainText('The document changed')
      await review.getByRole('button', { name: 'Check again' }).click()
      await edit.click()
      await box.fill(value)
      await apply.click()
      await expect(checked).toContainText('Value applied.')
      expect(await capture(app)).toEqual(before)
      const reopened = await saveAndReopen(app, shell, page, path, value)
      await expect.poll(() => documentState(reopened)).toEqual({ ...applied, answer: value })
      await expect(reopened.locator('.form-review-summary')).toHaveCount(0)
      await reopened.getByRole('button', { name: 'Document check', exact: true }).click()
      await reopened.locator('.form-review').getByRole('button', { name: 'Form check' }).click()
      await expect(reopened.locator('.form-review')).toContainText('Cannot compare')
      await expect(reopened.locator('.form-review')).toContainText('Nothing to review')
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })
}

test('checks a Korean body-only replacement but leaves the remaining date for the person', async () => {
  const name = 'hwp-form-review-ko'
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: name,
    lang: 'ko',
    settings: { theme: 'light' },
  })
  const { app, page: shell, userDataDir } = launched
  try {
    const path = join(userDataDir, 'body.hwpx')
    await fixture(path, true)
    await script(app, [{ name: 'replace_text', input: { find: '○○○', replace: '김가람' } }])
    const page = await open(app, shell, path)
    await ask(page, '신청인에 김가람을 적어 주세요.')
    await expect(page.locator('.form-review-summary')).toContainText('확인할 곳 1곳')
    await expect(page.locator('.form-review [data-group=priority] li')).toHaveCount(1)
    await expect(page.locator('.form-review [data-group=priority]')).toContainText('일시')
    await expect(page.locator('.form-review textarea')).toHaveCount(0)
    await page.screenshot({ path: screenshotPath(name) })
  } finally {
    await closeAndSaveVideo(launched, name)
  }
})

test('checks on demand with AI off in a narrow dark Arabic window', async () => {
  const name = 'hwp-form-review-ar'
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: name,
    lang: 'ar',
    settings: { theme: 'dark', aiFeatures: false },
  })
  const { app, page: shell, userDataDir } = launched
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(850, 680))
    const path = join(userDataDir, 'manual.hwp')
    await fixture(path)
    const page = await open(app, shell, path)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('.ai-dock')).toHaveCount(0)
    await page.getByRole('button', { name: 'فحص المستند', exact: true }).press('Enter')
    const review = page.locator('.form-review')
    await review.getByRole('button', { name: 'فحص النموذج' }).press('Enter')
    await expect(review).toContainText('تعذّرت المقارنة')
    await expect(review.locator('[data-group=priority] li')).toHaveCount(1)
    await review
      .locator('[data-group=priority]')
      .getByRole('button', { name: 'إدخال قيمة' })
      .press('Enter')
    await expect(review.locator('textarea')).toBeFocused()
    expect(
      await review.evaluate((e) => ({
        direction: getComputedStyle(e).direction,
        fits: e.scrollWidth <= e.clientWidth + 1,
        width: innerWidth,
      })),
    ).toMatchObject({ direction: 'rtl', fits: true })
    expect(await page.evaluate(() => innerWidth)).toBeLessThanOrEqual(900)
    await page.screenshot({ path: screenshotPath(name) })
    await review.locator('textarea').fill('مدير')
    await review.getByRole('button', { name: 'تطبيق' }).press('Enter')
    await expect(review).toContainText('تم تطبيق القيمة')
    await expect.poll(async () => (await documentState(page)).answer).toBe('مدير')
  } finally {
    await closeAndSaveVideo(launched, name)
  }
})
