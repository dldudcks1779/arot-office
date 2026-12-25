import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import type { TemplateSelection } from '../apps/slides/src/shared/template-selection'
import { launchShell, stubAiReady, waitForPageWithUrl } from './helpers'

const BUILTINS = '[data-template-id]'
const PRECISION = 'design-diversity-ppt-consulting-precision-grid'
const PRISMATIC = 'design-diversity-ppt-prismatic-dark-deck'
const CHIP = '.ai-tpl-chip-main'
const INPUT = '[data-slides-ai-input]'
const SAVED = 'Research briefing'
const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z'
const ADD_SLIDE = process.platform === 'darwin' ? 'Meta+m' : 'Control+m'
const PREVIEW_CHANNEL = 'slides:template-preview-render'

type Request = [id: string, lang: string, role: string]
type PreviewFailure = [id: string, role: string]
type ProbeEvent = Request | 'send'

async function observeGallery(
  app: ElectronApplication,
  log: string,
  failOnce: PreviewFailure[] = [],
) {
  await writeFile(log, '')
  await app.evaluate(
    ({ ipcMain }, { channel, logPath, fail }) => {
      type Handler = (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown
      // Electron has no public getter for registered handlers. Forward the real request
      // after observing it, except for the failures used to exercise Retry.
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const preview = handlers?.get(channel)
      if (!preview) throw new Error('The local slide preview channel is missing')
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      const record = (event: ProbeEvent) => fs.appendFileSync(logPath, JSON.stringify(event) + '\n')
      const remainingFailures = [...fail]
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (event, id: string, lang: string, role: string) => {
        record([id, lang, role])
        const failureIndex = remainingFailures.findIndex(
          ([failedId, failedRole]) => failedId === id && failedRole === role,
        )
        if (failureIndex >= 0) {
          remainingFailures.splice(failureIndex, 1)
          return null
        }
        return preview(event, id, lang, role)
      })
      ipcMain.removeHandler('ai:stream')
      ipcMain.handle('ai:stream', () => {
        record('send')
        throw new Error('This gallery test does not send AI requests')
      })
    },
    { channel: PREVIEW_CHANNEL, logPath: log, fail: failOnce },
  )
}

async function probe(log: string) {
  const lines = (await readFile(log, 'utf8')).split('\n')
  lines.pop()
  const events = lines.map((line) => JSON.parse(line) as ProbeEvent)
  return {
    requests: events.filter((event): event is Request => Array.isArray(event)),
    sends: events.filter((event) => event === 'send').length,
  }
}

function selection(page: Page) {
  return page.evaluate(() => {
    const { slidesApi } = window as unknown as {
      slidesApi: { getTemplateSelection(): Promise<TemplateSelection | null> }
    }
    return slidesApi.getTemplateSelection()
  })
}

async function existingDeck(dir: string): Promise<string> {
  const source = resolve(__dirname, 'assets/font-manager-rubik')
  const zip = new JSZip()
  async function addParts(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const file = join(current, entry.name)
      if (entry.isDirectory()) await addParts(file)
      else zip.file(relative(source, file).replaceAll('\\', '/'), await readFile(file))
    }
  }
  await addParts(source)
  const output = join(dir, 'existing-gallery.pptx')
  await writeFile(output, await zip.generateAsync({ type: 'nodebuffer' }))
  return output
}

async function sha256(path: string) {
  return createHash('sha256')
    .update(await readFile(path))
    .digest('hex')
}

test('blank deck: browse, retry a real sample and explicitly apply while keeping the draft', async () => {
  const testInfo = test.info()
  const launched = await launchShell({
    lang: 'ko',
    onboardingSeen: true,
    recordVideo: false,
    videoDir: 'slides-template-gallery',
  })
  const { app } = launched
  try {
    await launched.page.evaluate(() =>
      (window as unknown as { aiOffice: { newSlide(): Promise<void> } }).aiOffice.newSlide(),
    )
    const page = await waitForPageWithUrl(app, '://slides/')
    const log = testInfo.outputPath('gallery-ipc.ndjson')
    const failedCoverId = 'monochrome'
    await stubAiReady(app)
    await observeGallery(app, log, [
      [failedCoverId, 'cover'],
      [PRISMATIC, 'analysis'],
    ])
    const browse = page.locator('[data-template-browse]')
    await expect(browse).toBeVisible()
    await browse.click()

    const dialog = page.getByRole('dialog', { name: '템플릿 고르기' })
    const search = dialog.locator('[data-template-search]')
    const apply = dialog.locator('[data-template-apply]')
    const detail = dialog.locator('[data-preview-template]')
    const activePreview = detail.locator('[data-preview-role]')
    await expect(dialog.locator(BUILTINS)).toHaveCount(63)
    await expect(dialog.getByRole('status')).toHaveText('템플릿 63개')
    await expect(dialog.locator(BUILTINS).first()).toHaveAttribute(
      'data-template-id',
      'research-talk',
    )
    await expect(search).toBeFocused()
    await expect(activePreview.locator('canvas')).toBeVisible()
    await expect
      .poll(async () => (await probe(log)).requests.filter(([, , role]) => role !== 'cover'))
      .toEqual(
        expect.arrayContaining([
          ['research-talk', 'ko', 'body'],
          ['research-talk', 'ko', 'analysis'],
        ]),
      )
    const initial = (await probe(log)).requests
    expect(
      new Set(initial.filter(([, , role]) => role === 'cover').map(([id]) => id)).size,
    ).toBeLessThan(63)
    const failedCard = dialog.locator(`[data-template-id="${failedCoverId}"]`).locator('..')
    await failedCard.getByRole('button', { name: '다시 시도' }).click()
    await expect(failedCard.locator('canvas')).toBeVisible()
    expect(
      (await probe(log)).requests.filter(
        ([id, , role]) => id === failedCoverId && role === 'cover',
      ),
    ).toHaveLength(2)
    await page.screenshot({ path: testInfo.outputPath('gallery-ko-wide.png') })

    const report = dialog.locator('[data-template-filter="report"]')
    await report.click()
    await expect(report).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('[data-template-id="coral"]')).toBeVisible()
    await expect(dialog.locator('[data-template-id="' + PRECISION + '"]')).toBeAttached()
    const filteredCount = await dialog.locator(BUILTINS).count()
    expect(filteredCount).toBeGreaterThan(1)
    expect(filteredCount).toBeLessThan(63)

    await search.fill('no-such-gallery-template')
    await expect(dialog.locator(BUILTINS)).toHaveCount(0)
    await expect(apply).toBeDisabled()
    await dialog.getByRole('button', { name: '검색과 필터 지우기' }).click()
    await expect(dialog.locator(BUILTINS)).toHaveCount(63)
    await search.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(browse).toBeFocused()
    expect(await selection(page)).toBeNull()

    const folder = testInfo.outputPath('fixtures')
    await mkdir(folder, { recursive: true })
    const note = join(folder, 'briefing.md')
    await writeFile(note, '# Local briefing\nFigures for the upcoming presentation.\n')
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    }, note)
    const draft = 'Keep this local draft while comparing slide styles.'
    await page.locator(INPUT).fill(draft)
    await page.locator('.ai-attach-menu-btn').click()
    await page.locator('[data-source="pc"]').click()
    const attachment = page.locator('.ai-attachment-card-name')
    await expect(attachment).toHaveText('briefing.md')
    await page.locator(CHIP).click()
    await search.fill('Prismatic Dark')
    await expect(dialog.locator(BUILTINS)).toHaveCount(1)
    await expect(detail).toHaveAttribute('data-preview-template', PRISMATIC)
    await expect(activePreview).toHaveAttribute('data-preview-role', 'cover')
    await expect(activePreview.locator('canvas')).toBeVisible()

    const body = detail.locator('[data-template-role="body"]')
    await body.press('Enter')
    await expect(activePreview).toHaveAttribute('data-preview-role', 'body')
    await expect(activePreview.locator('canvas')).toBeVisible()
    const analysis = detail.locator('[data-template-role="analysis"]')
    await analysis.press('Enter')
    await expect(activePreview).toHaveAttribute('data-preview-role', 'analysis')
    await expect(activePreview.locator('[data-preview-state="error"]')).toBeVisible()
    await activePreview.getByRole('button', { name: '다시 시도' }).click()
    await expect(activePreview.locator('canvas')).toBeVisible()
    expect(
      (await probe(log)).requests.filter(
        (r) => r.join(':') === [PRISMATIC, 'ko', 'analysis'].join(':'),
      ),
    ).toHaveLength(2)
    expect(await selection(page)).toBeNull()
    await page.screenshot({ path: testInfo.outputPath('gallery-ko-analysis.png') })

    await apply.click()
    await expect(dialog).toBeHidden()
    await expect(page.locator(CHIP)).toHaveText('Prismatic Dark')
    await expect(page.locator(INPUT)).toBeFocused()
    await expect(page.locator(INPUT)).toHaveValue(draft)
    await expect(attachment).toHaveText('briefing.md')
    expect(await selection(page)).toMatchObject({ kind: 'builtin', key: PRISMATIC })
    expect((await probe(log)).sends).toBe(0)
  } finally {
    await app.close()
  }
})

test('existing deck: dark narrow gallery uses English samples for Japanese UI and keeps saved styles honest', async () => {
  const testInfo = test.info()
  const dir = testInfo.outputPath('fixtures')
  await mkdir(dir, { recursive: true })
  const deck = await existingDeck(dir)
  const original = await sha256(deck)
  const { app } = await launchShell({
    lang: 'ja',
    onboardingSeen: true,
    settings: { lang: 'ja', theme: 'dark' },
    openFile: deck,
    recordVideo: false,
    videoDir: 'slides-template-gallery-narrow',
  })
  try {
    const page = await waitForPageWithUrl(app, '://slides/')
    const log = testInfo.outputPath('gallery-ipc.ndjson')
    await observeGallery(app, log)
    const saved = await page.evaluate((name) => {
      const { slidesApi } = window as unknown as {
        slidesApi: {
          saveStyleTemplate(
            key: string,
            data: { topic: string; styleSkill: string; createdAt: string },
          ): Promise<{ ok: boolean }>
        }
      }
      return slidesApi.saveStyleTemplate(name, {
        topic: 'Saved research meeting',
        styleSkill: '# Local saved style\nUse understated teal headings.',
        createdAt: '2026-02-10T09:00:00Z',
      })
    }, SAVED)
    expect(saved.ok).toBe(true)
    await app.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows()
      window.setMinimumSize(600, 560)
      window.setSize(660, 760)
    })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(680)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('.thumb')).toHaveCount(1)

    const chip = page.locator(CHIP)
    await chip.click()
    const dialog = page.getByRole('dialog', { name: 'テンプレートを選ぶ' })
    await expect(dialog.locator(BUILTINS)).toHaveCount(63)
    await expect(dialog.getByRole('status')).toHaveText('テンプレート（64件）')
    const search = dialog.locator('[data-template-search]')
    const detail = dialog.locator('[data-preview-template]')
    await search.fill('Precision Briefing')
    await expect(detail).toHaveAttribute('data-preview-template', PRECISION)
    await expect(detail.locator('[data-preview-role] canvas')).toBeAttached()
    expect(
      (await probe(log)).requests.some(([id, lang]) => id === PRECISION && lang === 'en'),
    ).toBe(true)
    expect((await probe(log)).requests.every(([, lang]) => lang === 'en')).toBe(true)
    const layout = await dialog.locator('.ai-tpl-dialog-content').evaluate((content) => {
      const list = content.querySelector('.ai-tpl-list-pane')!.getBoundingClientRect()
      const detail = content.querySelector('.ai-tpl-detail')!.getBoundingClientRect()
      return {
        stacked: detail.top >= list.bottom - 1,
        overflows: content.scrollWidth > content.clientWidth + 1,
      }
    })
    expect(layout).toEqual({ stacked: true, overflows: false })
    await detail.scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('gallery-ja-dark-narrow.png') })

    await search.fill(SAVED)
    await dialog.getByRole('button', { name: SAVED }).click()
    await expect(detail).toHaveAttribute('data-preview-kind', 'saved')
    await expect(detail).toContainText('Saved research meeting')
    await expect(detail).toContainText('この保存済みスタイルにプレビューはありません。')
    await expect(detail.locator('canvas')).toHaveCount(0)
    await search.focus()
    await page.keyboard.press(ADD_SLIDE)
    await expect(page.locator('.thumb')).toHaveCount(1)
    await dialog.getByRole('button', { name: SAVED }).focus()
    await page.keyboard.press(UNDO)
    await page.keyboard.press('Delete')
    await expect(page.locator('.thumb')).toHaveCount(1)
    expect(await selection(page)).toBeNull()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(chip).toBeFocused()
    expect(await selection(page)).toBeNull()
    const dirty = await page.evaluate(() => {
      const { slidesApi } = window as unknown as { slidesApi: { isDirty(): Promise<boolean> } }
      return slidesApi.isDirty()
    })
    expect(dirty).toBe(false)
    expect(await sha256(deck)).toBe(original)
    expect((await probe(log)).sends).toBe(0)
  } finally {
    await app.close()
  }
})

const GENERATE_REQUEST = 'Generate the gallery fixture cover.'
const REGENERATE_REQUEST = 'Regenerate the gallery fixture cover.'
const GENERATED_TITLE = 'Generated gallery gradient'
const REGENERATED_TITLE = 'Regenerated gallery gradient'

type GenerationRequest = {
  system?: string
  messages: Array<{ role: string; text?: string }>
  tools?: Array<{ name: string }>
}

async function scriptGeneration(app: ElectronApplication, log: string) {
  await writeFile(log, '')
  await stubAiReady(app)
  // The Electron inspector awaits even synchronous results. A handle passes the
  // same promise held by the cancel handler through to it without rewrapping it.
  const installation = await app.evaluateHandle(
    ({ ipcMain }, { logPath, requests, titles }) => {
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      const colors = ['#54E8EE', '#E76EE7']
      const angles = [35, 70]
      const page = (index: number) => ({
        background: '#0E111F',
        elements: [
          {
            type: 'shape',
            shape: 'rect',
            x: 104,
            y: 282,
            w: 1050,
            h: 290,
            fill: '#16213D',
            stroke: {
              color: '#54E8EE',
              widthPt: 18,
              gradient: {
                kind: 'linear',
                angleDeg: angles[index],
                stops: [
                  { offset: 0, color: colors[index] },
                  { offset: 1, color: '#2756C5' },
                ],
              },
            },
          },
          {
            type: 'text',
            x: 104,
            y: 115,
            w: 1050,
            h: 112,
            paragraphs: [{ runs: [{ text: titles[index], sizePt: 43, color: '#FFFFFF' }] }],
          },
        ],
      })
      let child = 0
      const installed = Promise.resolve()
      ipcMain.removeHandler('ai:stream-cancel')
      ipcMain.handle('ai:stream-cancel', () => installed)
      ipcMain.removeHandler('ai:stream')
      ipcMain.handle('ai:stream', (event, request: GenerationRequest & { requestId: string }) => {
        const { system, messages, tools } = request
        fs.appendFileSync(logPath, JSON.stringify({ system, messages, tools }) + '\n')
        const send = (chunk: Record<string, unknown>) =>
          event.sender.send('ai:stream-chunk', { requestId: request.requestId, ...chunk })
        const last = messages.at(-1)?.text ?? ''
        const intent = last.split(/\r?\n/, 1)[0]
        if (intent === requests[0] && tools?.some(({ name }) => name === 'generate_deck')) {
          send({
            type: 'tool-call',
            toolCall: {
              id: 'gallery-generate',
              name: 'generate_deck',
              input: {
                core_hook: 'A local gallery fixture',
                style: 'Use the selected slide style.',
                pages: [
                  {
                    title: titles[0],
                    type: 'cover',
                    brief: 'A cover with a gradient shape.',
                    layout: 'typography',
                  },
                ],
              },
            },
          })
        } else if (
          intent === requests[1] &&
          tools?.some(({ name }) => name === 'regenerate_slide')
        ) {
          send({
            type: 'tool-call',
            toolCall: {
              id: 'gallery-regenerate',
              name: 'regenerate_slide',
              input: {
                slideIndex: 0,
                title: titles[1],
                brief: 'Replace the cover with another gradient shape.',
                layout: 'typography',
              },
            },
          })
        } else if (!tools?.length && last.includes("Return only this page's spec JSON.")) {
          const index = child++
          if (index >= titles.length) {
            send({ type: 'error', error: 'Unexpected additional fixture page request' })
            return
          }
          send({ type: 'delta', text: JSON.stringify(page(index)) })
        } else {
          send({ type: 'delta', text: 'Local gallery fixture finished.' })
        }
        send({ type: 'done', stopReason: 'end_turn' })
      })
      return installed
    },
    {
      logPath: log,
      requests: [GENERATE_REQUEST, REGENERATE_REQUEST],
      titles: [GENERATED_TITLE, REGENERATED_TITLE],
    },
  )
  await installation.dispose()
}

async function generationRequests(log: string): Promise<GenerationRequest[]> {
  const lines = (await readFile(log, 'utf8')).split('\n')
  lines.pop()
  return lines.map((line) => JSON.parse(line) as GenerationRequest)
}

async function saveGradientCover(app: ElectronApplication, page: Page, path: string) {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, path)
  const result = await page.evaluate(() => {
    const { slidesApi } = window as unknown as {
      slidesApi: { saveAs(name: string): Promise<{ ok: boolean; path?: string }> }
    }
    return slidesApi.saveAs('Gallery fixture')
  })
  expect(result.ok).toBe(true)
  const zip = await JSZip.loadAsync(await readFile(path))
  const presentation = await zip.file('ppt/presentation.xml')!.async('string')
  expect(presentation.match(/<p:sldId(?=[\s>])/g)).toHaveLength(1)
  const slides = zip.file(/^ppt\/slides\/slide\d+\.xml$/)
  expect(slides).toHaveLength(1)
  return slides[0]!.async('string')
}

test('selected style reaches the real page writer for generation and regeneration', async () => {
  const testInfo = test.info()
  const launched = await launchShell({
    onboardingSeen: true,
    settings: { lang: 'en' },
    recordVideo: false,
    videoDir: 'slides-template-gradient-generation',
  })
  const { app } = launched
  try {
    await launched.page.evaluate(() =>
      (window as unknown as { aiOffice: { newSlide(): Promise<void> } }).aiOffice.newSlide(),
    )
    const page = await waitForPageWithUrl(app, '://slides/')
    const log = testInfo.outputPath('gallery-generation.ndjson')
    await scriptGeneration(app, log)
    await page.locator('[data-template-browse]').click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('[data-template-search]').fill('Prismatic Dark')
    await expect(dialog.locator('[data-preview-template]')).toHaveAttribute(
      'data-preview-template',
      PRISMATIC,
    )
    await dialog.locator('[data-template-apply]').click()
    await expect(dialog).toBeHidden()
    await expect(page.locator(CHIP)).toHaveText('Prismatic Dark')
    expect(await generationRequests(log)).toEqual([])

    const composer = page.locator(INPUT)
    await composer.fill(GENERATE_REQUEST)
    await composer.press('Enter')
    await expect(page.getByText('Local gallery fixture finished.')).toHaveCount(1)
    await expect(page.locator('.thumb')).toHaveCount(1)
    const first = await saveGradientCover(app, page, testInfo.outputPath('generated.pptx'))
    expect(first).toContain(GENERATED_TITLE)
    expect(first).toMatch(
      /<a:ln\b[^>]*><a:gradFill[^>]*>[\s\S]*?val="54E8EE"[\s\S]*?<a:lin ang="2100000"/,
    )

    await composer.fill(REGENERATE_REQUEST)
    await composer.press('Enter')
    await expect(page.getByText('Local gallery fixture finished.')).toHaveCount(2)
    await expect(page.locator('.thumb')).toHaveCount(1)
    const second = await saveGradientCover(app, page, testInfo.outputPath('regenerated.pptx'))
    expect(second).toContain(REGENERATED_TITLE)
    expect(second).not.toContain(GENERATED_TITLE)
    expect(second).toMatch(
      /<a:ln\b[^>]*><a:gradFill[^>]*>[\s\S]*?val="E76EE7"[\s\S]*?<a:lin ang="4200000"/,
    )

    const requests = await generationRequests(log)
    const pageRequests = requests.filter(({ messages }) =>
      messages.at(-1)?.text?.includes("Return only this page's spec JSON."),
    )
    expect(pageRequests).toHaveLength(2)
    for (const [index, request] of pageRequests.entries()) {
      expect(request.tools ?? []).toHaveLength(0)
      expect(request.system).toContain('## Effects specified by the selected design')
      expect(request.system).toContain('Linear gradient: {"kind":"linear","angleDeg":45,"stops":')
      expect(request.system).toContain('Use a linear gradient in shape.stroke.gradient.')
      expect(request.messages.at(-1)?.text).toContain([GENERATED_TITLE, REGENERATED_TITLE][index])
    }
    await expect(page.locator(CHIP)).toHaveText('Prismatic Dark')
    await page.screenshot({ path: testInfo.outputPath('gallery-regenerated-slide.png') })
  } finally {
    await launched.app.close()
  }
})
