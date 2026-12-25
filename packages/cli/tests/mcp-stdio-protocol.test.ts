import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import {
  createMcpHandler,
  type McpHttpHandler,
  type CallToolResult,
  type DiscoverResult,
  type InitializeResult,
  type ListResourcesResult,
  type ReadResourceResult,
} from '@modelcontextprotocol/server'
import type { GetSkillResult, ListSkillsResult } from '@modelcontextprotocol/client/ext/skills'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { FileStore } from '../src/mcp/files'
import { createProtocolServer } from '../src/mcp/protocol'
import { createContext, disposeContext, type McpToolScope } from '../src/mcp/run'
import * as mcpServer from '../src/mcp/server'
import { MCP_SKILL_FILES } from '../src/mcp/skill-content'
import { tempDir } from './helpers'

const MODERN = '2026-07-28'
const SKILLS = 'io.modelcontextprotocol/skills'
const CLIENT = { name: 'fixture-client', version: '1' }

type Send = <T = unknown>(method: string, params?: object) => Promise<T>
type Notify = (method: string) => void

interface ToolList {
  tools: {
    name: string
    inputSchema: {
      properties: { ops: { anyOf?: { type: string }[]; items?: { anyOf: unknown[] } } }
    }
  }[]
}

const { loadTypedSchemas } = vi.hoisted(() => ({ loadTypedSchemas: vi.fn() }))
vi.mock('../src/mcp/op-schemas', async (original) => {
  const actual = await original<typeof import('../src/mcp/op-schemas')>()
  loadTypedSchemas.mockImplementation(actual.loadTypedSchemas)
  return { ...actual, loadTypedSchemas }
})

function envelope(skills = true) {
  return {
    'io.modelcontextprotocol/protocolVersion': MODERN,
    'io.modelcontextprotocol/clientInfo': CLIENT,
    'io.modelcontextprotocol/clientCapabilities': skills ? { extensions: { [SKILLS]: {} } } : {},
  }
}

function fixtureContext(mode: 'stdio' | 'http' = 'stdio') {
  const dir = tempDir()
  return createContext({
    cwd: dir,
    mode,
    env: { ...process.env, GENOFFICE_USER_DATA: dir, GENOFFICE_AUDIT_LOG: 'off' },
    log: () => undefined,
    scratchDir: dir,
  })
}

describe('CLI MCP on standard stdio', () => {
  async function withStdio(run: (send: Send, notify: Notify) => Promise<void>) {
    const ctx = fixtureContext()
    const input = new PassThrough()
    const output = new PassThrough()
    const lines = createInterface({ input: output })
    const replies = lines[Symbol.asyncIterator]()
    const transport = new StdioServerTransport(input, output)
    const serving = mcpServer.serveStdio({ ...ctx, transport })
    let id = 0
    try {
      await run(
        async <T>(method: string, params = {}): Promise<T> => {
          id += 1
          input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
          let reply: { id?: number; result?: unknown; error?: unknown }
          do {
            const next = await replies.next()
            if (next.done) throw new Error('stdio closed before the response')
            reply = JSON.parse(next.value)
          } while (reply.id !== id)
          return (reply.result ?? reply.error) as T
        },
        (method) => {
          input.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n')
        },
      )
    } finally {
      input.end()
      lines.close()
      await serving
      disposeContext(ctx)
    }
  }

  it('discovers and reads shipped skills without building the typed command schemas', async () => {
    await withStdio(async (send) => {
      const discovered = await send<DiscoverResult>('server/discover', { _meta: envelope() })
      expect(discovered.supportedVersions).toContain(MODERN)
      expect(discovered.capabilities).toMatchObject({ resources: {}, extensions: { [SKILLS]: {} } })
      expect(discovered.capabilities.extensions?.[SKILLS]).not.toHaveProperty('directoryRead', true)
      const listed = await send<ListSkillsResult>('skills/list', { _meta: envelope() })
      expect(listed).toMatchObject({ resultType: 'complete', ttlMs: 300_000, cacheScope: 'public' })
      expect(listed.skills.map((skill: { uri: string }) => skill.uri)).toEqual(
        Object.keys(MCP_SKILL_FILES).map((name) => 'skill://' + name),
      )
      for (const [path, content] of Object.entries(MCP_SKILL_FILES)) {
        const uri = 'skill://' + path
        const got = await send<GetSkillResult>('skills/get', { uri, _meta: envelope() })
        expect(got.skill).toMatchObject({
          uri,
          resources: [
            {
              uri,
              digest: 'sha256:' + createHash('sha256').update(content).digest('hex'),
              size: Buffer.byteLength(content, 'utf8'),
            },
          ],
        })
        const read = await send<ReadResourceResult>('resources/read', { uri, _meta: envelope() })
        expect(read.contents[0]).toMatchObject({ uri, text: content })
      }
      expect(
        await send('resources/read', {
          uri: 'skill://ieumoffice-hwpx/unknown.md',
          _meta: envelope(),
        }),
      ).toHaveProperty('code')
      expect(loadTypedSchemas).not.toHaveBeenCalled()

      const tools = await send<ToolList>('tools/list', { _meta: envelope(false) })
      const docs = tools.tools.find((tool: { name: string }) => tool.name === 'docs_apply')
      expect(docs?.inputSchema.properties.ops.items?.anyOf).toBeDefined()
      expect(loadTypedSchemas).toHaveBeenCalledTimes(1)
      const resources = await send<ListResourcesResult>('resources/list', {
        _meta: envelope(false),
      })
      expect(resources.resources.map((resource: { uri: string }) => resource.uri)).toContain(
        'ieumoffice://guide/hwp',
      )
    })
  })

  it('keeps the existing initialize exchange, legacy skills and ordinary guide calls', async () => {
    await withStdio(async (send, notify) => {
      const init = await send<InitializeResult>('initialize', {
        protocolVersion: '2025-11-25',
        clientInfo: CLIENT,
        capabilities: { extensions: { [SKILLS]: {} } },
      })
      expect(init.protocolVersion).toBe('2025-11-25')
      expect(init.serverInfo.name).toBe('ieumoffice')
      expect(init.capabilities.extensions?.[SKILLS]).toBeDefined()
      notify('notifications/initialized')
      const listed = await send<ListSkillsResult>('skills/list')
      expect(listed.skills).toHaveLength(2)
      expect(listed).not.toHaveProperty('ttlMs')
      const called = await send<CallToolResult>('tools/call', {
        name: 'guide',
        arguments: { domain: 'hwp' },
      })
      expect(called.isError).not.toBe(true)
      expect(called.content[0]).toMatchObject({
        type: 'text',
        text: expect.stringContaining('replace_text'),
      })
    })
  })
  it('keeps the legacy tool-error envelope and the modern protocol error for unknown tools', async () => {
    const args = { name: 'unknown_tool', arguments: {} }
    await withStdio(async (send, notify) => {
      await send('initialize', {
        protocolVersion: '2025-11-25',
        clientInfo: CLIENT,
        capabilities: {},
      })
      notify('notifications/initialized')
      expect(await send('tools/call', args)).toEqual({
        isError: true,
        content: [{ type: 'text', text: 'MCP error -32602: Tool unknown_tool not found' }],
      })
      const invalid = await send('tools/call', { name: 'info', arguments: { file: true } })
      expect(invalid).toMatchObject({
        isError: true,
        content: [
          {
            type: 'text',
            text: expect.stringContaining(
              'MCP error -32602: Input validation error: Invalid arguments for tool info:',
            ),
          },
        ],
      })
    })
    await withStdio(async (send) => {
      await send('server/discover', { _meta: envelope(false) })
      expect(await send('tools/call', { ...args, _meta: envelope(false) })).toMatchObject({
        code: -32602,
        message: expect.stringContaining('Tool unknown_tool not found'),
      })
    })
  })
  it('keeps the legacy error for absent guides and the modern resource error', async () => {
    const uri = 'IEUMOFFICE://guide/missing-fixture'
    await withStdio(async (send, notify) => {
      await send('initialize', {
        protocolVersion: '2025-11-25',
        clientInfo: CLIENT,
        capabilities: {},
      })
      notify('notifications/initialized')
      expect(await send('resources/read', { uri })).toEqual({
        code: -32602,
        message: 'MCP error -32602: Resource ieumoffice://guide/missing-fixture not found',
      })
    })
    await withStdio(async (send) => {
      await send('server/discover', { _meta: envelope() })
      expect(await send('resources/read', { uri, _meta: envelope() })).toMatchObject({
        code: -32602,
        message: `Resource not found: ${uri}`,
        data: { uri },
      })
    })
  })
  it('formats nested input paths for each protocol era', async () => {
    const call = vi.fn()
    const catalog = vi.spyOn(mcpServer, 'catalogTools').mockResolvedValue([
      {
        name: 'fixture_paths',
        description: 'Validate file paths',
        inputSchema: { files: z.array(z.string()) },
        annotations: { readOnlyHint: true, openWorldHint: false },
        call,
      },
    ])
    const params = { name: 'fixture_paths', arguments: { files: [false] } }
    try {
      await withStdio(async (send, notify) => {
        await send('initialize', {
          protocolVersion: '2025-11-25',
          clientInfo: CLIENT,
          capabilities: {},
        })
        notify('notifications/initialized')
        expect(await send('tools/call', params)).toMatchObject({
          isError: true,
          content: [{ type: 'text', text: expect.stringMatching(/ at files\[0\]$/) }],
        })
      })
      await withStdio(async (send) => {
        await send('server/discover', { _meta: envelope(false) })
        expect(await send('tools/call', { ...params, _meta: envelope(false) })).toMatchObject({
          isError: true,
          content: [{ type: 'text', text: expect.stringMatching(/ at files\.0$/) }],
        })
      })
      expect(call).not.toHaveBeenCalled()
    } finally {
      catalog.mockRestore()
    }
  })
})

const MCP_URL = 'http://127.0.0.1/mcp'

async function httpToolRequest<T>(
  handler: McpHttpHandler,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': MODERN,
    'mcp-method': method,
  }
  if (typeof params.name === 'string') headers['mcp-name'] = params.name
  const response = await handler.fetch(
    new Request(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: { ...params, _meta: envelope(false) },
      }),
    }),
  )
  expect(response.ok).toBe(true)
  const body = await response.text()
  const data =
    body
      .split(/\r?\n/)
      .find((line) => line.startsWith('data: '))
      ?.slice(6) ?? body
  return (JSON.parse(data) as { result: T }).result
}

it('serves the HTTP-ready compact catalog without requiring a skills-capable client', async () => {
  const ctx = fixtureContext('http')
  const handler = createMcpHandler(() => createProtocolServer(ctx, { compactSchemas: true }), {
    legacy: 'reject',
  })
  try {
    const result = await httpToolRequest<ToolList>(handler, 'tools/list')
    const docs = result.tools.find((tool) => tool.name === 'docs_apply')
    expect(docs?.inputSchema.properties.ops.anyOf?.map((schema) => schema.type)).toEqual([
      'array',
      'object',
    ])
    expect(docs?.inputSchema.properties.ops.items).toBeUndefined()
    expect(result.tools.some((tool) => tool.name === 'open')).toBe(false)
  } finally {
    await handler.close()
    disposeContext(ctx)
  }
})

it('attaches output and image data before presenting a scoped response', async () => {
  const ctx = fixtureContext('http')
  const files = new FileStore(join(ctx.cwd, 'files'))
  ctx.files = files
  ctx.baseUrl = new URL(MCP_URL).origin
  const path = join(ctx.cwd, 'preview.png')
  const bytes = Buffer.from('preview fixture')
  writeFileSync(path, bytes)

  const scope: McpToolScope = async (name, args, current, _invoke, respond) => {
    expect(name).toBe('slides_render')
    expect(args.file).toBe('deck.pptx')
    return respond(
      {
        ok: {
          status: 'ok',
          command: 'slides',
          summary: 'Rendered',
          output_path: path,
          detail: { files: [{ path }] },
        },
      },
      current,
      (raw) => {
        expect(raw.ok).toMatchObject({ output_url: expect.stringContaining('/files/') })
        if (!raw.ok) throw new Error('Expected a successful raw result')
        return {
          ok: {
            ...raw.ok,
            output_path: 'preview.png',
            detail: { files: [{ path: 'preview.png' }] },
          },
        }
      },
    )
  }
  const handler = createMcpHandler(
    () => createProtocolServer(ctx, { compactSchemas: true, scope }),
    {
      legacy: 'reject',
    },
  )
  try {
    const result = await httpToolRequest<CallToolResult>(handler, 'tools/call', {
      name: 'slides_render',
      arguments: { file: 'deck.pptx' },
    })
    const summary = result.content[0]
    if (summary?.type !== 'text') throw new Error('Expected tool envelope')
    expect(JSON.parse(summary.text)).toMatchObject({
      output_path: 'preview.png',
      output_url: expect.stringContaining('/files/'),
      detail: { files: [{ path: 'preview.png' }] },
    })
    expect(result.content).toContainEqual(expect.objectContaining({ type: 'resource' }))
    expect(result.content).toContainEqual(
      expect.objectContaining({
        type: 'image',
        data: bytes.toString('base64'),
        mimeType: 'image/png',
      }),
    )
  } finally {
    await handler.close()
    files.dispose()
    disposeContext(ctx)
  }
})
