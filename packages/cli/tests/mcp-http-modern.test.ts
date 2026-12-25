import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { Server as NetServer } from 'node:net'
import { join, resolve } from 'node:path'
import type {
  CallToolResult,
  DiscoverResult,
  InitializeResult,
  ReadResourceResult,
} from '@modelcontextprotocol/server'
import type { ListSkillsResult } from '@modelcontextprotocol/client/ext/skills'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { withInertHeaders } from '../src/dom'
import { startHttp, type HttpHandle } from '../src/mcp/http'
import { MCP_SKILL_FILES } from '../src/mcp/skill-content'
import { trackBackgroundJob } from '../src/pdf-jobs'
import { tempDir } from './helpers'

const { reportCapabilities } = vi.hoisted(() => ({
  reportCapabilities: vi.fn(() => ({ summary: 'fixture capabilities' })),
}))

vi.mock('../src/commands/capabilities', async (original) => {
  const { capabilitiesCommand } = await original<typeof import('../src/commands/capabilities')>()
  return { capabilitiesCommand: { ...capabilitiesCommand, run: reportCapabilities } }
})

const MODERN = '2026-07-28'
const LEGACY = '2025-11-25'
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion'
const SKILLS = 'io.modelcontextprotocol/skills'
const CLIENT = { name: 'HTTP fixture', version: '1' }
const DOCX = resolve(
  __dirname,
  '../../../apps/docs/tests/pagination-corpus/docx/01-simple-english.docx',
)
const TOKEN = randomBytes(24).toString('hex')

const accept = 'application/json, text/event-stream'
const bearer = { authorization: 'Bearer ' + TOKEN }

type Reply<T> = { id?: number; result?: T; error?: { code: number; data?: unknown } }

function envelope(skills = true, version = MODERN) {
  return {
    [VERSION_KEY]: version,
    'io.modelcontextprotocol/clientInfo': CLIENT,
    'io.modelcontextprotocol/clientCapabilities': skills ? { extensions: { [SKILLS]: {} } } : {},
  }
}

async function post<T>(
  server: HttpHandle,
  method: string,
  params: object,
  headers: Record<string, string> = {},
  id = 5,
) {
  const response = await fetch(server.url + '/mcp', {
    method: 'POST',
    headers: { accept, 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
  const text = await response.text()
  const data = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data: '))
    .at(-1)
  const reply = text ? (JSON.parse(data ? data.slice(6) : text) as Reply<T>) : {}
  return { response, reply }
}

async function modern<T>(
  server: HttpHandle,
  method: string,
  params: { _meta?: object; uri?: string; name?: string; arguments?: object } = {},
  headers: Record<string, string> = {},
) {
  return post<T>(
    server,
    method,
    { _meta: envelope(), ...params },
    {
      ...bearer,
      'mcp-protocol-version': MODERN,
      'mcp-method': method,
      ...(params.uri || params.name ? { 'mcp-name': params.uri ?? params.name! } : {}),
      ...headers,
    },
  )
}

async function readResult<T>(request: ReturnType<typeof modern<T>>): Promise<T> {
  const { response, reply } = await request
  expect(response.status, JSON.stringify(reply)).toBe(200)
  expect(response.headers.has('mcp-session-id')).toBe(false)
  expect(reply.error).toBeUndefined()
  return reply.result!
}

function rpcParams(session: string) {
  return { ...bearer, 'mcp-session-id': session, 'mcp-protocol-version': LEGACY }
}

async function openLegacy(server: HttpHandle) {
  const opened = await post<InitializeResult>(
    server,
    'initialize',
    { protocolVersion: LEGACY, clientInfo: CLIENT, capabilities: { extensions: { [SKILLS]: {} } } },
    bearer,
  )
  expect(opened.response.status, JSON.stringify(opened.reply)).toBe(200)
  expect(opened.reply.result?.protocolVersion).toBe(LEGACY)
  const session = opened.response.headers.get('mcp-session-id')
  expect(session).toBeTruthy()
  const acknowledged = await fetch(server.url + '/mcp', {
    method: 'POST',
    headers: { ...rpcParams(session!), accept, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  })
  expect(acknowledged.status).toBe(202)
  return { session: session!, init: opened.reply.result! }
}

async function call<T>(
  server: HttpHandle,
  name: string,
  args: object,
  isError = false,
): Promise<T> {
  const result = await readResult(
    modern<CallToolResult>(server, 'tools/call', { name, arguments: args }),
  )
  const content = result.content?.find((entry) => entry.type === 'text')
  expect(content).toBeDefined()
  expect(!!result.isError, content?.text).toBe(isError)
  return JSON.parse(content!.text)
}

function fixtureOptions(dir: string, host = '127.0.0.1') {
  const settings = join(dir, 'ai-settings.json')
  writeFileSync(settings, '{}')
  return {
    port: 0,
    host,
    token: TOKEN,
    cwd: dir,
    env: {
      ...process.env,
      GENOFFICE_USER_DATA: dir,
      GENOFFICE_AI_SETTINGS: settings,
      GENOFFICE_ALLOWED_ROOTS: '',
      GENOFFICE_AUDIT_LOG: 'off',
    },
    log: () => undefined,
  }
}

describe('CLI loopback HTTP protocol negotiation', () => {
  let handle: HttpHandle
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    handle = await startHttp(fixtureOptions(dir))
  })

  afterAll(async () => {
    await handle?.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('interleaves both eras, reads verified skills, and keeps stateless operations after session deletion', async () => {
    const { session, init } = await openLegacy(handle)
    expect(init.capabilities.extensions?.[SKILLS]).toBeDefined()
    const discovered = await readResult(
      modern<DiscoverResult>(handle, 'server/discover', {}, { 'mcp-session-id': session }),
    )
    expect(discovered.supportedVersions).toContain(MODERN)
    expect(discovered.capabilities.extensions?.[SKILLS]).toBeDefined()

    const legacy = await post<ListSkillsResult>(handle, 'skills/list', {}, rpcParams(session))
    expect(legacy.response.status).toBe(200)
    const listed = await readResult(modern<ListSkillsResult>(handle, 'skills/list'))
    expect(listed).toMatchObject({ resultType: 'complete', ttlMs: 300_000, cacheScope: 'public' })
    expect(legacy.reply.result?.skills).toEqual(listed.skills)
    expect(listed.skills.map((skill) => skill.uri)).toEqual(
      Object.keys(MCP_SKILL_FILES).map((name) => 'skill://' + name),
    )
    for (const [path, content] of Object.entries(MCP_SKILL_FILES)) {
      const uri = 'skill://' + path
      const modernRead = await readResult(
        modern<ReadResourceResult>(handle, 'resources/read', { uri }),
      )
      const legacyRead = await post<ReadResourceResult>(
        handle,
        'resources/read',
        { uri },
        rpcParams(session),
      )
      expect(legacyRead.response.status).toBe(200)
      expect(legacyRead.reply.result?.contents).toEqual(modernRead.contents)
      expect(modernRead.contents[0]).toMatchObject({ uri, text: content })
      expect(listed.skills.find((skill) => skill.uri === uri)?.resources).toEqual([
        {
          uri,
          digest: 'sha256:' + createHash('sha256').update(content).digest('hex'),
          size: Buffer.byteLength(content),
        },
      ])
    }

    const oldStream = await fetch(handle.url + '/mcp', {
      headers: { ...rpcParams(session), accept: 'text/event-stream' },
      signal: AbortSignal.timeout(5000),
    })
    expect(oldStream.status).toBe(200)
    expect(oldStream.headers.get('content-type')).toContain('text/event-stream')
    await oldStream.body?.cancel()

    const deleted = await fetch(handle.url + '/mcp', {
      method: 'DELETE',
      headers: rpcParams(session),
    })
    expect(deleted.status).toBe(200)
    const oldList = await post(handle, 'tools/list', {}, rpcParams(session))
    expect(oldList.response.status).toBe(404)
    const stillWorks = await readResult(
      modern<ReadResourceResult>(
        handle,
        'resources/read',
        { uri: 'ieumoffice://guide/hwp', _meta: envelope(false) },
        { 'mcp-session-id': session },
      ),
    )
    expect(stillWorks.contents[0]).toHaveProperty('text')
    const tools = await readResult(
      modern<{ tools: { name: string }[] }>(handle, 'tools/list', { _meta: envelope(false) }),
    )
    expect(tools.tools.map(({ name }) => name)).toContain('docs_apply')
    const health = await fetch(handle.url + '/health')
    expect(await health.json()).toMatchObject({ sessions: 0 })
  })

  it('keeps both HTTP eras usable while document initialization is pending', async () => {
    const { session } = await openLegacy(handle)
    try {
      // This is the asynchronous header guard used during jsdom initialization.
      await withInertHeaders(async () => {
        const [oldPing, newDiscovery] = await Promise.all([
          post(handle, 'ping', {}, rpcParams(session)),
          modern(handle, 'server/discover'),
        ])
        expect(oldPing.response.status).toBe(200)
        expect(newDiscovery.response.status).toBe(200)
      })
    } finally {
      await fetch(handle.url + '/mcp', { method: 'DELETE', headers: rpcParams(session) })
    }
  })

  it('applies auth and Origin policy before dispatch and rejects invalid modern messages', async () => {
    const { session } = await openLegacy(handle)
    const before = reportCapabilities.mock.calls.length
    const forbidden = await modern(
      handle,
      'tools/call',
      { name: 'capabilities', arguments: {} },
      { origin: 'https://example.invalid' },
    )
    expect(forbidden.response.status).toBe(403)
    const auth = await modern(
      handle,
      'tools/call',
      { name: 'capabilities', arguments: {} },
      { authorization: 'Bearer invalid' },
    )
    expect(auth.response.status).toBe(401)
    expect(reportCapabilities.mock.calls).toHaveLength(before)
    const mismatched = await modern(handle, 'server/discover', {}, { 'mcp-method': 'tools/list' })
    expect(mismatched.response.status).toBe(400)
    expect(mismatched.reply.error?.code).toBe(-32020)
    const versionMismatch = await modern(
      handle,
      'server/discover',
      {},
      { 'mcp-protocol-version': LEGACY },
    )
    expect(versionMismatch.response.status).toBe(400)
    expect(versionMismatch.reply.error?.code).toBe(-32020)
    const unknown = await modern(handle, 'missing/method')
    expect(unknown.response.status).toBe(404)
    expect(unknown.reply.error?.code).toBe(-32601)
    for (const body of [undefined, '{']) {
      const malformed = await fetch(handle.url + '/mcp', {
        method: 'POST',
        headers: {
          ...bearer,
          accept,
          'content-type': 'application/json',
          'mcp-protocol-version': MODERN,
          'mcp-method': 'tools/list',
          'mcp-session-id': session,
        },
        body,
      })
      expect(malformed.status).toBe(400)
      expect(await malformed.json()).toMatchObject({ error: { code: -32602 } })
    }

    const malformedLegacy = await fetch(handle.url + '/mcp', {
      method: 'POST',
      headers: { ...rpcParams(session), 'content-type': 'application/json' },
      body: '{',
    })
    expect(malformedLegacy.status).toBe(400)
    expect(await malformedLegacy.json()).toMatchObject({ error: { code: -32700 } })

    for (const [method, headers] of [
      ['server/discover', bearer],
      ['tools/list', { ...bearer, 'mcp-method': 'tools/list' }],
      ['tools/list', { ...bearer, 'mcp-protocol-version': MODERN }],
    ] as const) {
      const result = await post(
        handle,
        method,
        { _meta: { progressToken: 'test' } },
        { ...headers, 'mcp-session-id': session },
      )
      expect(result.response.status).toBe(400)
      expect(result.reply.error?.code).toBe(-32602)
    }

    const wrongEnvelope = await post(
      handle,
      'tools/list',
      { _meta: { [VERSION_KEY]: 1 } },
      rpcParams(session),
    )
    expect(wrongEnvelope.response.status).toBe(400)
    expect(wrongEnvelope.reply.error?.code).toBe(-32602)

    const unsupported = await modern(
      handle,
      'server/discover',
      { _meta: envelope(false, '2026-08-01') },
      { 'mcp-protocol-version': '2026-08-01' },
    )
    expect(unsupported.response.status).toBe(400)
    expect(unsupported.reply.error?.code).toBe(-32022)
    for (const method of ['GET', 'DELETE']) {
      const request = await fetch(handle.url + '/mcp', {
        method,
        headers: { ...rpcParams(session), 'mcp-protocol-version': MODERN },
      })
      expect(request.status).toBe(405)
      await request.text()
    }
    const legacy = await post(
      handle,
      'ping',
      { _meta: { progressToken: 'legacy-token' } },
      rpcParams(session),
    )
    expect(legacy.response.status).toBe(200)
    await fetch(handle.url + '/mcp', { method: 'DELETE', headers: rpcParams(session) })
  })

  it('does not enable the new era for a bind outside the configured loopback hosts', async () => {
    // An alternate loopback address tests the explicit bind policy without opening a LAN service.
    const nonLocal = await startHttp(fixtureOptions(dir, '127.0.0.2'))
    try {
      const { session, init } = await openLegacy(nonLocal)
      expect(init.capabilities.extensions?.[SKILLS]).toBeUndefined()
      const unsupported = await modern(
        nonLocal,
        'server/discover',
        {},
        { 'mcp-session-id': session },
      )
      expect(unsupported.response.status).toBe(400)
      expect(unsupported.reply.error).toMatchObject({
        code: -32022,
        data: { supported: expect.arrayContaining([LEGACY]) },
      })
      expect((await post(nonLocal, 'ping', {}, rpcParams(session))).response.status).toBe(200)
    } finally {
      await nonLocal.close()
    }
  })

  it('uploads, edits and downloads a real document, then reads the output URL as input', async () => {
    const bytes = new Uint8Array(readFileSync(DOCX))
    const uploaded = await fetch(handle.url + '/files/fixture.docx', {
      method: 'PUT',
      headers: bearer,
      body: bytes,
    })
    expect(uploaded.status).toBe(201)
    const { url } = (await uploaded.json()) as { url: string }
    const before = await call<{ detail: { items: { text: string }[] } }>(handle, 'docs_read', {
      file: url,
      range: '0',
      full: true,
    })
    const first = before.detail.items[0]!.text.split(' ')[0]!
    const { output_url: output } = await call<{ output_url: string }>(handle, 'docs_apply', {
      file: url,
      ops: [{ op: 'findReplace', find: first, replace: 'MCPFIXTURE' }],
    })
    const download = await fetch(output, { headers: bearer })
    expect(download.status).toBe(200)
    const bytesOut = Buffer.from(await download.arrayBuffer())
    expect(bytesOut.subarray(0, 2).toString()).toBe('PK')
    const head = await fetch(output, { method: 'HEAD', headers: bearer })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe(String(bytesOut.byteLength))
    expect(await head.text()).toBe('')
    const after = await call<{ detail: { items: { text: string }[] } }>(handle, 'docs_read', {
      file: output,
      range: '0',
      full: true,
    })
    expect(after.detail.items[0]!.text).toContain('MCPFIXTURE')
    const { session } = await openLegacy(handle)
    const legacyRead = await post<CallToolResult>(
      handle,
      'tools/call',
      { name: 'docs_read', arguments: { file: output, range: '0', full: true } },
      rpcParams(session),
    )
    expect(legacyRead.response.status).toBe(200)
    expect(legacyRead.reply.result).not.toHaveProperty('isError', true)
    expect(legacyRead.reply.result?.content).toContainEqual(
      expect.objectContaining({ type: 'text', text: expect.stringContaining('MCPFIXTURE') }),
    )
    await fetch(handle.url + '/mcp', { method: 'DELETE', headers: rpcParams(session) })
  })

  it('derives a new file from an earlier result URL without rewriting that result', async () => {
    const { output_url: source } = await call<{ output_url: string }>(handle, 'create_docx', {
      markdown: 'Derived output fixture',
      out: 'source.docx',
    })
    const original = await fetch(source, { headers: bearer })
    expect(original.status).toBe(200)
    const originalBytes = await original.arrayBuffer()

    const { output_url: converted } = await call<{ output_url: string }>(handle, 'convert', {
      file: source,
      to: 'md',
    })
    expect(converted).not.toBe(source)
    const download = await fetch(converted, { headers: bearer })
    expect(download.status).toBe(200)
    expect(await download.text()).toContain('Derived output fixture')

    const { output_url: rebuilt } = await call<{ output_url: string }>(handle, 'create_docx', {
      from: converted,
      out: 'rebuilt.docx',
    })
    const reread = await call<{ detail: { items: { text: string }[] } }>(handle, 'docs_read', {
      file: rebuilt,
      full: true,
    })
    expect(reread.detail.items[0]!.text).toContain('Derived output fixture')
    const unchanged = await fetch(source, { headers: bearer })
    expect(unchanged.status).toBe(200)
    expect(await unchanged.arrayBuffer()).toEqual(originalBytes)
  })

  it('derives a legacy output from a modern result URL without changing the original', async () => {
    const { output_url: source } = await call<{ output_url: string }>(handle, 'create_docx', {
      markdown: 'Cross revision fixture',
      out: 'source.docx',
    })
    const original = await fetch(source, { headers: bearer })
    expect(original.status).toBe(200)
    const originalBytes = await original.arrayBuffer()
    const { session } = await openLegacy(handle)
    try {
      const converted = await post<CallToolResult>(
        handle,
        'tools/call',
        { name: 'convert', arguments: { file: source, to: 'md' } },
        rpcParams(session),
      )
      expect(converted.response.status).toBe(200)
      const result = converted.reply.result
      const text = result?.content.find((entry) => entry.type === 'text')?.text
      expect(result?.isError, text).not.toBe(true)
      const { output_url: output } = JSON.parse(text!) as { output_url: string }
      expect(output).not.toBe(source)
      const downloaded = await fetch(output, { headers: bearer })
      expect(downloaded.status).toBe(200)
      expect(await downloaded.text()).toContain('Cross revision fixture')

      const unchanged = await fetch(source, { headers: bearer })
      expect(unchanged.status).toBe(200)
      expect(await unchanged.arrayBuffer()).toEqual(originalBytes)
    } finally {
      await fetch(handle.url + '/mcp', { method: 'DELETE', headers: rpcParams(session) })
    }
  })

  it('keeps staged presentation handles private and builds a result after reconnecting', async () => {
    const start = {
      dir: 'presentation',
      style: '# Style\n\nPalette: #112233 on white.',
      outline: {
        core_hook: 'One private presentation',
        pages: [
          {
            title: 'Cover',
            type: 'cover',
            layout: 'cover_typography_hero',
            brief: 'Cover: use a bold title with the 2024 figure and source from the brief.',
            image_queries: [],
          },
        ],
      },
    }
    type Started = { detail: { deck: string } }
    const a = (await call<Started>(handle, 'deck_start', start)).detail.deck
    const b = (await call<Started>(handle, 'deck_start', start)).detail.deck
    expect(a).toMatch(/^deck-[0-9a-f]{32}$/)
    expect(b).toMatch(/^deck-[0-9a-f]{32}$/)
    expect(a).not.toBe(b)

    const fresh = { ...handle, url: handle.url.replace('127.0.0.1', 'localhost') }
    // Each HTTP POST has no session state. Reconnect from another request context.
    await call(fresh, 'deck_page', {
      dir: a,
      index: 0,
      page: {
        title: 'Cover',
        type: 'cover',
        layout: 'cover_typography_hero',
        elements: [
          {
            type: 'text',
            x: 80,
            y: 80,
            w: 800,
            h: 80,
            paragraphs: [
              { runs: [{ text: 'MCP staged attachment', sizePt: 28, color: '#112233' }] },
            ],
          },
        ],
      },
    })
    const stillEmpty = await call<{ detail: { missing_pages: number[] } }>(
      handle,
      'deck_build',
      { dir: b },
      true,
    )
    expect(stillEmpty.detail.missing_pages).toEqual([0])

    const built = await call<{ output_url: string; detail: { next: string } }>(
      handle,
      'deck_build',
      {
        dir: a,
      },
    )
    expect(built.detail.next).toContain(built.output_url)
    const download = await fetch(built.output_url, { headers: bearer })
    expect(download.status).toBe(200)
    expect((await download.arrayBuffer()).byteLength).toBeGreaterThan(1000)
    const read = await call<{ detail: unknown }>(handle, 'slides_read', { file: built.output_url })
    expect(JSON.stringify(read.detail)).toContain('MCP staged attachment')
  })
})

it('releases header preservation after closed listeners and failed binds', async () => {
  const original = globalThis.Headers
  const dir = tempDir()
  const listeners: HttpHandle[] = []
  try {
    const options = fixtureOptions(dir)
    const first = await startHttp(options)
    listeners.push(first)
    const second = await startHttp(options)
    listeners.push(second)
    await expect(startHttp({ ...options, port: first.port })).rejects.toHaveProperty(
      'code',
      'EADDRINUSE',
    )
    await first.close()
    await first.close()
    await withInertHeaders(async () => {
      expect(globalThis.Headers).toBe(original)
    })
    await second.close()
    await withInertHeaders(async () => {
      expect(globalThis.Headers).not.toBe(original)
    })
    expect(globalThis.Headers).toBe(original)
  } finally {
    await Promise.all(listeners.map((listener) => listener.close()))
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each([false, true])(
  'waits to bind until an existing header mask settles (import failed: %s)',
  async (shouldReject) => {
    const dir = tempDir()
    const options = fixtureOptions(dir)
    const original = globalThis.Headers
    const failure = new Error('fixture DOM import refused')
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    const loading = withInertHeaders(async () => {
      await pending
      if (shouldReject) throw failure
    }).then(
      () => undefined,
      (error: unknown) => error,
    )
    const listen = vi.spyOn(NetServer.prototype, 'listen')
    const starting = startHttp(options)
    const subsequent = withInertHeaders(async () => globalThis.Headers)
    try {
      expect(globalThis.Headers).not.toBe(original)
      expect(listen).not.toHaveBeenCalled()
      finish()
      expect(await loading).toBe(shouldReject ? failure : undefined)
      expect(await subsequent).toBe(original)
      const handle = await starting
      expect(globalThis.Headers).toBe(original)
      const ready = await readResult(modern<DiscoverResult>(handle, 'server/discover'))
      expect(ready.supportedVersions).toContain(MODERN)
    } finally {
      finish()
      await loading
      await (await starting.catch(() => undefined))?.close()
      listen.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

it('keeps jobs of an active listener running when another listener fails to bind', async () => {
  const dir = tempDir()
  const options = fixtureOptions(dir)
  const active = await startHttp(options)
  let finish!: () => void
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  const cancel = vi.fn(() => finish())
  trackBackgroundJob({
    handle: { cancel },
    finished,
    documentHash: 'fixture-background-job',
  })
  try {
    await expect(startHttp({ ...options, port: active.port })).rejects.toHaveProperty(
      'code',
      'EADDRINUSE',
    )
    expect(cancel).not.toHaveBeenCalled()
    await active.close()
    expect(cancel).toHaveBeenCalledExactlyOnceWith('interrupted')
  } finally {
    finish()
    await active.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
