/**
 * The image editor's AI panel in the built shell: what the model is sent, its edits on the picture,
 * a repainted region, and taking a run back. Both models are a fake server on this computer.
 */
import { expect, test, type Page } from '@playwright/test'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, freeMcpPort, launchShell, waitForPageWithUrl } from './helpers'

interface ToolCall {
  name: string
  input: unknown
}

interface ChatRequest {
  messages: {
    role: string
    content: string | null | { type: string; image_url?: { url: string } }[]
  }[]
}

async function bodyOf(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = []
  for await (const part of req) parts.push(part as Buffer)
  return Buffer.concat(parts)
}

/** Answers each chat request with the next line of the script: a tool call or a closing word. */
class FakeModels {
  readonly script: (ToolCall | string)[] = []
  readonly chats: ChatRequest[] = []
  readonly paintings: string[] = []
  painting = Buffer.alloc(0)
  private server!: Server

  async listen(port: number): Promise<void> {
    this.server = createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      void this.answer(req).then((json) => res.end(json))
    })
    await new Promise<void>((done) => this.server.listen(port, '127.0.0.1', done))
  }

  close(): void {
    this.server.close()
  }

  private async answer(req: IncomingMessage): Promise<string> {
    const body = await bodyOf(req)
    if (req.url?.includes('/images/edits')) {
      this.paintings.push(body.toString('latin1'))
      return JSON.stringify({ data: [{ b64_json: this.painting.toString('base64') }] })
    }
    if (!req.url?.includes('chat/completions')) {
      return JSON.stringify({ data: [{ id: 'fake-model' }] })
    }
    this.chats.push(JSON.parse(body.toString()) as ChatRequest)
    const next = this.script.shift() ?? 'Done.'
    const call = typeof next === 'string' ? null : next
    const message = call
      ? {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: `call_${this.chats.length}`,
              type: 'function',
              function: { name: call.name, arguments: JSON.stringify(call.input) },
            },
          ],
        }
      : { role: 'assistant', content: next }
    return JSON.stringify({
      id: 'fake',
      object: 'chat.completion',
      model: 'fake-model',
      choices: [{ index: 0, message, finish_reason: call ? 'tool_calls' : 'stop' }],
    })
  }
}

const picturesIn = (chat: ChatRequest): string[] =>
  chat.messages.flatMap((m) =>
    Array.isArray(m.content)
      ? m.content.flatMap((part) => (part.image_url ? [part.image_url.url] : []))
      : [],
  )

/** A plain picture: light blue with a red square in the top left corner. */
const painted = async (page: Page, width: number, height: number, color: string, mime: string) =>
  Buffer.from(
    await page.evaluate(
      ([w, h, fill, type]) => {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = fill
        ctx.fillRect(0, 0, w, h)
        if (type === 'image/jpeg') {
          ctx.fillStyle = '#d02020'
          ctx.fillRect(0, 0, w / 10, h / 10)
        }
        return canvas.toDataURL(type, 0.95).split(',')[1]
      },
      [width, height, color, mime] as const,
    ),
    'base64',
  )

/** The colour the window shows at a place given as a share of the picture. */
async function colorAt(page: Page, x: number, y: number): Promise<number[]> {
  const box = (await page.locator('.im-paper').boundingBox())!
  const png = await page.screenshot({
    clip: { x: box.x + box.width * x, y: box.y + box.height * y, width: 1, height: 1 },
  })
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }, png.toString('base64'))
}

const close = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 24)

async function withPicture(
  settings: Record<string, unknown>,
  run: (page: Page, models: FakeModels) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-image-ai-'))
  const [home, userDataDir] = [join(dir, 'home'), join(dir, 'data')]
  for (const d of [userDataDir, join(home, 'codex')]) await mkdir(d, { recursive: true })
  const port = await freeMcpPort()
  const baseUrl = `http://127.0.0.1:${port}/v1`
  const models = new FakeModels()
  await models.listen(port)
  await writeFile(
    join(userDataDir, 'ai-settings.json'),
    JSON.stringify({
      provider: 'custom',
      subscriptionNoticeSeen: true,
      subscriptionNoticeVersion: 2,
      providers: { custom: { apiKey: '', model: 'fake-model', baseUrl } },
      customEndpoints: [
        {
          id: 'fake',
          name: 'Fake',
          kind: 'local',
          baseUrl,
          apiKey: '',
          model: 'fake-model',
          models: ['fake-model'],
          modelProfiles: {
            'fake-model': {
              contextLength: 200000,
              tools: true,
              vision: true,
              contextSource: 'user',
              toolsSource: 'user',
              visionSource: 'user',
            },
          },
        },
      ],
      customEndpoint: 'fake',
      media: {
        imageProvider: 'custom',
        providers: {
          custom: { apiKey: 'none', baseUrl, imageModel: 'fake-painter', analysisModel: '' },
        },
      },
    }),
  )
  const launched = await launchShell({
    userDataDir,
    onboardingSeen: true,
    videoDir: 'image-ai',
    recordVideo: false,
    settings,
    lang: process.env.IMAGE_LANG ?? 'en',
    env: { HOME: home, USERPROFILE: home, CODEX_HOME: join(home, 'codex') },
  })
  try {
    const photo = join(dir, 'photo.jpg')
    await writeFile(photo, await painted(launched.page, 3000, 2000, '#9ecbe8', 'image/jpeg'))
    models.painting = await painted(launched.page, 1536, 1024, '#2040c0', 'image/png')
    await launched.page.evaluate(
      (p) =>
        (
          window as unknown as { aiOffice: { openPath(path: string): Promise<void> } }
        ).aiOffice.openPath(p),
      photo,
    )
    const page = await waitForPageWithUrl(launched.app, '://image/')
    await expect(page.locator('.im-size')).toBeVisible({ timeout: 20_000 })
    await run(page, models)
  } finally {
    await closeAndSaveVideo(launched, 'image-ai')
    models.close()
    await rm(dir, { recursive: true, force: true })
  }
}

const shot = async (page: Page, name: string) => {
  if (process.env.IMAGE_SHOTS) await page.screenshot({ path: join(process.env.IMAGE_SHOTS, name) })
}

async function ask(page: Page, text: string, reply: string): Promise<void> {
  const input = page.locator('.ai-dock textarea').first()
  if (!(await input.isVisible())) await page.locator('.im-tool-ai').click()
  await input.fill(text)
  await input.press('Enter')
  await expect(page.locator('.ai-msg-assistant').last()).toContainText(reply, { timeout: 15_000 })
  await expect(page.locator('.ai-stop-btn')).toHaveCount(0)
}

test.describe('Image editor AI panel', () => {
  test('edits and repaints the picture the model saw, and takes a run back', async () => {
    test.setTimeout(120_000)
    await withPicture({}, async (page, models) => {
      const errors: string[] = []
      page.on('pageerror', (err) => errors.push(err.message))

      await expect(page.locator('.ai-starter')).toHaveCount(4)
      await shot(page, 'ai-0-empty.png')

      // 1. commands: over the red square, in the pixels of the shrunk copy
      const shown = { width: 1313, height: 875 }
      models.script.push(
        {
          name: 'edit_image',
          input: {
            commands: [
              { op: 'grayscale', region: { x: 0, y: 0, width: 140, height: 95 } },
              {
                op: 'text',
                text: 'Hello',
                at: { x: shown.width / 2, y: 40 },
                align: 'center',
                size: 90,
                background: '#ffffff',
              },
            ],
          },
        },
        'The square is gray now.',
      )
      await ask(page, 'Make the red square gray and add a title', 'The square is gray now.')
      const [gray, , blue] = await colorAt(page, 0.04, 0.04)
      expect(Math.abs(gray - blue)).toBeLessThan(6)
      await shot(page, 'ai-1-edit.png')

      const [first, second] = models.chats
      const sent = picturesIn(first)
      expect(sent).toHaveLength(1)
      expect(sent[0]).toMatch(/^data:image\/jpeg;base64,/)
      const copy = await page.evaluate(async (url) => {
        const bytes = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))
        const bitmap = await createImageBitmap(new Blob([bytes]))
        return { width: bitmap.width, height: bitmap.height }
      }, sent[0])
      expect(copy).toEqual(shown)
      expect(JSON.stringify(first.messages.at(-1))).toContain('real size: 3000 x 2000')
      // the text's width depends on the machine's font, its middle does not
      const note = /text "Hello" at x (\d+), y 40, (\d+) x/.exec(
        String(second.messages.at(-1)!.content),
      )
      expect(note).not.toBeNull()
      expect(Math.abs(Number(note![1]) + Number(note![2]) / 2 - shown.width / 2)).toBeLessThan(2)

      // 2. a repainted region goes into the photo; what surrounds it stays
      models.script.push(
        {
          name: 'generate_image',
          input: {
            prompt: 'a blue door',
            region: { x: 800, y: 500, width: 200, height: 200 },
          },
        },
        'There is a door.',
      )
      await ask(page, 'Put a door there', 'There is a door.')
      expect(close(await colorAt(page, 900 / 1313, 600 / 875), [32, 64, 192])).toBe(true)
      expect(close(await colorAt(page, 0.3, 0.7), [158, 203, 232])).toBe(true)
      await shot(page, 'ai-2-repaint.png')
      expect(models.paintings).toHaveLength(1)
      expect(models.paintings[0]).toContain('a blue door')
      expect(models.paintings[0]).toContain('It is a part of a larger photo')
      // the copy of before the first edit is out of date and no longer sent
      expect(picturesIn(models.chats[2])).toHaveLength(1)

      // 3. the card takes back this run and not the one before
      await page.locator('.ai-run-changes-revert').last().click()
      await expect
        .poll(async () => close(await colorAt(page, 900 / 1313, 600 / 875), [158, 203, 232]))
        .toBe(true)
      const [stillGray, , stillBlue] = await colorAt(page, 0.04, 0.04)
      expect(Math.abs(stillGray - stillBlue)).toBeLessThan(6)

      // 4. a refusal of the engine reaches the model and changes nothing
      models.script.push(
        { name: 'edit_image', input: { commands: [{ op: 'sharpen', amount: 99 }] } },
        'That did not work.',
      )
      await ask(page, 'Sharpen it a lot', 'That did not work.')
      expect(JSON.stringify(models.chats.at(-1)!.messages.at(-1))).toContain(
        'commands[0]: amount is 99; it goes from 0 to 10',
      )
      expect(errors).toEqual([])
    })
  })

  test('is not there while AI is turned off', async () => {
    test.setTimeout(90_000)
    await withPicture({ aiFeatures: false }, async (page) => {
      await expect(page.locator('.im-tools')).toBeVisible()
      await expect(page.locator('.ai-dock')).toHaveCount(0)
      await expect(page.locator('.im-tool-ai')).toHaveCount(0)
    })
  })
})
