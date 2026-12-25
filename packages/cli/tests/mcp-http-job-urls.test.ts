import { readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { HEADLESS_SUBSCRIPTION_CONSENT_VERSION } from '@genoffice/ai-provider'
import { detectSubscriptionLogin } from '@genoffice/ai-provider/subscription'
import { startHttp, type HttpHandle } from '../src/mcp/http'
import { tempDir, writeMinimalPdf } from './helpers'

const fakes = vi.hoisted(() => ({ detect: vi.fn(), stream: vi.fn() }))

vi.mock('@genoffice/ai-provider/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider/subscription')>()),
  detectSubscriptionLogin: fakes.detect,
}))

vi.mock('@genoffice/ai-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider')>()),
  streamForProvider: fakes.stream,
}))

const VERSION = '2026-07-28'
const FIXTURE_TEXT = 'This book has a fixture paragraph.'

interface Job {
  state: string
  outputs: string[]
  output_urls?: { path: string; url: string }[]
}

interface ToolReply {
  status: 'ok' | 'partial' | 'error'
  detail: {
    started?: boolean
    estimate?: { calls: number }
    translations?: { lang: string; job: Job; complete: boolean }[]
  }
}

async function createEpub(): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  )
  zip.file(
    'OEBPS/content.opf',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:fixture:mcp-http</dc:identifier>' +
      '<dc:title>HTTP fixture</dc:title><dc:language>en</dc:language>' +
      '<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>' +
      '<manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest>' +
      '<spine><itemref idref="chapter"/></spine></package>',
  )
  zip.file(
    'OEBPS/chapter.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter</title></head><body><p>' +
      FIXTURE_TEXT +
      '</p></body></html>',
  )
  return zip.generateAsync({ type: 'uint8array' })
}

function mockTranslation() {
  expect(vi.isMockFunction(detectSubscriptionLogin)).toBe(true)
  fakes.detect.mockReset()
  fakes.detect.mockImplementation(async (provider: string) => ({
    provider,
    state: 'ready',
    loginMethod: 'subscription',
  }))
  fakes.stream.mockReset()

  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  fakes.stream.mockImplementation(
    async (
      _provider: string,
      _config: unknown,
      _system: string,
      messages: { text: string }[],
      _tools: unknown,
      _tokens: number,
      callbacks: { onDelta: (text: string) => void },
    ) => {
      await gate
      const raw = /<document_blocks>\n([\s\S]*?)\n<\/document_blocks>/.exec(messages[0]!.text)![1]!
      const { blocks } = JSON.parse(raw) as { blocks: { id: string; text: string }[] }
      callbacks.onDelta(
        JSON.stringify({
          translations: blocks.map(({ id, text }) => ({ id, text: '[fr] ' + text })),
        }),
      )
    },
  )
  return release
}

function httpTools(server: HttpHandle) {
  let id = 0
  return async (name: string, args: Record<string, unknown>): Promise<ToolReply> => {
    const response = await fetch(server.url + '/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': VERSION,
        'mcp-method': 'tools/call',
        'mcp-name': name,
        connection: 'close',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++id,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': VERSION,
            'io.modelcontextprotocol/clientInfo': { name: 'HTTP job fixture', version: '1' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
      signal: AbortSignal.timeout(20_000),
      redirect: 'error',
    })
    const raw = await response.text()
    const data = raw.split(/\r?\n/).find((line) => line.startsWith('data: '))
    const reply = JSON.parse(data ? data.slice(6) : raw)
    expect(response.status, raw).toBe(200)
    expect(response.headers.has('mcp-session-id')).toBe(false)
    expect(reply.error, raw).toBeUndefined()
    expect(reply.result.isError, raw).not.toBe(true)
    return JSON.parse(reply.result.content[0].text) as ToolReply
  }
}

it.each(['pdf', 'epub'] as const)(
  'publishes the actual %s translation through modern HTTP after approval',
  async (format) => {
    const dir = realpathSync(tempDir())
    expect(dirname(dir)).toBe(realpathSync(tmpdir()))
    const release = mockTranslation()
    let server: HttpHandle | undefined
    try {
      const settings = join(dir, 'ai-settings.json')
      writeFileSync(
        settings,
        JSON.stringify({
          provider: 'claude-code',
          providers: {},
          headlessSubscriptionEnabled: true,
          headlessSubscriptionConsentVersion: HEADLESS_SUBSCRIPTION_CONSENT_VERSION,
        }),
      )
      server = await startHttp({
        port: 0,
        cwd: dir,
        env: {
          ...process.env,
          GENOFFICE_USER_DATA: dir,
          GENOFFICE_AI_SETTINGS: settings,
          GENOFFICE_ALLOWED_ROOTS: '',
          GENOFFICE_AUDIT_LOG: 'off',
        },
        log: () => undefined,
      })
      const sample =
        format === 'pdf'
          ? readFileSync(writeMinimalPdf(join(dir, 'fixture.pdf'), [FIXTURE_TEXT]))
          : await createEpub()
      const uploaded = await fetch(server.url + '/files/fixture.' + format, {
        method: 'PUT',
        body: new Uint8Array(sample),
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      })
      expect(uploaded.status).toBe(201)
      const { url } = (await uploaded.json()) as { url: string }
      const call = httpTools(server)
      const args = { file: url, to: 'fr', ...(format === 'pdf' ? { format: 'md' } : {}) }
      const translate = format + '_translate'
      const status = format + '_status'

      const estimate = await call(translate, args)
      expect(estimate).toMatchObject({
        status: 'ok',
        detail: { started: false, estimate: { calls: 1 } },
      })
      expect(fakes.stream).not.toHaveBeenCalled()
      expect(await call(translate, { ...args, yes: true })).toMatchObject({
        status: 'ok',
        detail: { started: true },
      })
      await vi.waitFor(() => expect(fakes.stream).toHaveBeenCalledTimes(1))
      const running = await call(status, { file: url })
      expect(running.detail.translations).toMatchObject([
        { lang: 'fr', complete: false, job: { state: 'running', outputs: [] } },
      ])

      release()
      let job: Job | undefined
      const deadline = Date.now() + 20_000
      while (!job?.output_urls?.length) {
        const result = await call(status, { file: url })
        job = result.detail.translations?.find(({ lang }) => lang === 'fr')?.job
        if (Date.now() > deadline) {
          throw new Error('No downloadable ' + format + ' job output: ' + JSON.stringify(job))
        }
        if (!job?.output_urls?.length) await delay(30)
      }
      expect(job.state).toBe('complete')
      expect(job.outputs).toHaveLength(1)
      expect(job.output_urls).toEqual([{ path: job.outputs[0], url: expect.any(String) }])
      const downloadable = job.output_urls[0]!.url
      expect(new URL(downloadable).origin).toBe(server.url)
      const output = await fetch(downloadable, {
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      })
      expect(output.status).toBe(200)
      const body =
        format === 'pdf'
          ? await output.text()
          : await (
              await JSZip.loadAsync(await output.arrayBuffer())
            )
              .file('OEBPS/chapter.xhtml')!
              .async('string')
      expect(body).toContain('[fr] ' + FIXTURE_TEXT)
      const reuseTool = format === 'pdf' ? 'info' : 'epub_status'
      const reuseDetail = format === 'pdf' ? { format: 'md' } : { translations: expect.any(Array) }
      expect(await call(reuseTool, { file: downloadable })).toMatchObject({
        status: 'ok',
        detail: reuseDetail,
      })
      expect(fakes.stream).toHaveBeenCalledTimes(1)
    } finally {
      release()
      await server?.close()
      if (realpathSync(dir) === dir) rmSync(dir, { recursive: true, force: true })
    }
  },
  90_000,
)
