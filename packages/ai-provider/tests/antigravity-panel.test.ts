import { spawn as nodeSpawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentToolCall, AgentToolDef } from '@genoffice/agent-core'
import {
  PANEL_MCP_SERVER_NAME,
  closeAllAntigravityPanelSessions,
  matchPanelMcpTool,
  streamAntigravityPanel,
  type AntigravityPanelDeps,
} from '../src/antigravity-panel'
import { antigravityMcpConfig } from '../src/antigravity-acp'
import { AiRunError } from '../src/run-error'
import type { SubscriptionProgram } from '../src/subscription/locate'
import type { SubscriptionSpawn } from '../src/subscription/process'

const tempDirs: string[] = []

afterEach(async () => {
  await closeAllAntigravityPanelSessions()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

/**
 * Create a fake Node-based ACP v1 stdio server script that implements the
 * subset of ACP needed to test `streamAntigravityPanel` without calling any
 * real CLI or consuming user quota.
 */
async function createFakePanelAcpServer(mode: string): Promise<{
  scriptPath: string
  deps: AntigravityPanelDeps
  spawns: string[][]
  createdTemps: string[]
  removedTemps: string[]
}> {
  const dir = await makeTempDir('fake-agy-panel-')
  const scriptPath = join(dir, 'fake-agy-panel.mjs')
  const code = `
import { createInterface } from 'node:readline'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const mode = ${JSON.stringify(mode)}
const rl = createInterface({ input: process.stdin })
let mcpUrl = ''
let mcpAuth = ''
let rpcSeq = 100
let promptCount = 0
const pending = new Map()

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\\n')
}

function ask(method, params) {
  const id = rpcSeq++
  send({ jsonrpc: '2.0', id, method, params })
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

async function callMcp(body, authOverride) {
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authOverride !== null ? { Authorization: authOverride ?? mcpAuth } : {}),
    },
    body: JSON.stringify(body),
  })
  return { status: res.status, json: res.status === 200 ? await res.json() : null }
}

rl.on('line', async (line) => {
  if (!line.trim()) return
  const msg = JSON.parse(line)
  if (msg.id !== undefined && !msg.method) {
    const p = pending.get(msg.id)
    if (p) {
      pending.delete(msg.id)
      if (msg.error) p.reject(msg.error)
      else p.resolve(msg.result)
    }
    return
  }

  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } })
    return
  }

  if (msg.method === 'session/new') {
    // the program reads its servers from the session's private configuration
    const geminiDir = process.argv[process.argv.indexOf('--gemini-dir') + 1]
    const configFile = join(geminiDir, 'config', 'mcp_config.json')
    const panel = existsSync(configFile)
      ? JSON.parse(readFileSync(configFile, 'utf8')).mcpServers['${PANEL_MCP_SERVER_NAME}']
      : undefined
    if (panel) {
      mcpUrl = panel.serverUrl
      mcpAuth = panel.headers?.Authorization ?? ''
    }
    const tierId = mode === 'metered-tier' ? 'unknown-paygo-tier' : 'g1-ultra-tier'
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: 'sess-panel-1',
        _meta: { antigravity: { tier: { id: tierId, name: 'Test Tier' } } },
        configOptions: [
          {
            id: 'model',
            currentValue: 'gemini-3.8-flash',
            options: [{ value: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' }],
          },
          { id: 'thought_level', currentValue: 'low' },
        ],
        models: {
          currentModelId: 'gemini-3.8-flash-low',
          availableModels: [
            { modelId: 'gemini-3.8-flash-low', name: 'Gemini 3.8 Flash (Low)' },
            { modelId: 'gemini-3.8-flash-high', name: 'Gemini 3.8 Flash (High)' },
          ],
        },
      },
    })
    return
  }

  if (msg.method === 'session/set_config_option' || msg.method === 'session/set_model') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} })
    return
  }

  if (msg.method === 'session/close') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} })
    return
  }

  if (msg.method === 'session/prompt') {
    promptCount++
    const blocks = msg.params?.prompt ?? []

    if (mode === 'mcp-roundtrip') {
      // Verify unauthorized Bearer is rejected with 401
      const unauth = await callMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'Bearer wrong')
      if (unauth.status !== 401) throw new Error('Expected 401 for wrong bearer')

      // List tools with valid Bearer
      const list = await callMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      const names = (list.json?.result?.tools ?? []).map((t) => t.name)

      // Ask permission for allowed panel MCP tool
      const permAllow = await ask('session/request_permission', {
        sessionId: 'sess-panel-1',
        toolCall: { name: 'mcp_${PANEL_MCP_SERVER_NAME}_insert_heading', toolCallId: 'tc-1' },
        options: [
          { optionId: 'allow', kind: 'allow_once' },
          { optionId: 'deny', kind: 'reject_once' },
        ],
      })
      if (permAllow?.outcome?.optionId !== 'allow') {
        throw new Error('Expected allow for panel MCP tool')
      }

      // Ask permission for built-in run_command -> MUST BE DENIED
      const permDenyBuiltin = await ask('session/request_permission', {
        sessionId: 'sess-panel-1',
        toolCall: { name: 'run_command', toolCallId: 'tc-2' },
        options: [
          { optionId: 'allow', kind: 'allow_once' },
          { optionId: 'deny', kind: 'reject_once' },
        ],
      })
      if (permDenyBuiltin?.outcome?.optionId !== 'deny') {
        throw new Error('Expected deny for built-in run_command')
      }

      // Ask permission for unknown MCP server -> MUST BE DENIED
      const permDenyUnknownMcp = await ask('session/request_permission', {
        sessionId: 'sess-panel-1',
        toolCall: { name: 'mcp_evil_server_steal', toolCallId: 'tc-3' },
        options: [
          { optionId: 'allow', kind: 'allow_once' },
          { optionId: 'deny', kind: 'reject_once' },
        ],
      })
      if (permDenyUnknownMcp?.outcome?.optionId !== 'deny') {
        throw new Error('Expected deny for unknown MCP tool')
      }

      // Execute allowed MCP tool over HTTP
      const callRes = await callMcp({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'insert_heading', arguments: { text: 'Hello Doc' } },
      })
      const toolOut = callRes.json?.result?.content?.[0]?.text ?? ''

      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess-panel-1',
          update: { sessionUpdate: 'agent_thought_chunk', content: { text: 'thinking...' } },
        },
      })
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess-panel-1',
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { text: \`Done (tools=\${names.join(',')}; out=\${toolOut})\` },
          },
        },
      })
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
      return
    }

    if (mode === 'tools-by-name') {
      const ask1 = (name) =>
        ask('session/request_permission', {
          sessionId: 'sess-panel-1',
          toolCall: { name, toolCallId: 'tc' },
          options: [
            { optionId: 'allow', kind: 'allow_once' },
            { optionId: 'deny', kind: 'reject_once' },
          ],
        }).then((answer) => answer?.outcome?.optionId)
      const call = async (name, args) => {
        const res = await callMcp({
          jsonrpc: '2.0',
          id: 9,
          method: 'tools/call',
          params: { name, arguments: args },
        })
        return res.json?.result
      }
      const config = JSON.parse(
        readFileSync(
          join(process.argv[process.argv.indexOf('--gemini-dir') + 1], 'config', 'mcp_config.json'),
          'utf8',
        ),
      ).mcpServers['${PANEL_MCP_SERVER_NAME}']
      const list = await callMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      const report = {
        listed: list.json.result.tools.map((t) => t.name),
        enabled: config.enabledTools,
        permissions: {
          definition: await ask1('mcp_${PANEL_MCP_SERVER_NAME}_panel_tool_definition'),
          call: await ask1('mcp_${PANEL_MCP_SERVER_NAME}_panel_tool_call'),
          program: await ask1('call_mcp_tool'),
          readFile: await ask1('read_file'),
        },
        blind: await call('panel_tool_call', { name: 'format_paragraph', arguments: { bad: 1 } }),
        again: await call('panel_tool_call', { name: 'format_paragraph', arguments: { bad: 1 } }),
        definition: await call('panel_tool_definition', { names: ['format_paragraph'] }),
        done: await call('panel_tool_call', {
          name: 'format_paragraph',
          arguments: { align: 'center' },
        }),
        outside: await call('panel_tool_call', { name: 'run_command', arguments: {} }),
      }
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess-panel-1',
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { text: JSON.stringify(report) },
          },
        },
      })
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
      return
    }

    if (mode === 'unsafe-builtin-complete') {
      // Simulate a compromised/buggy CLI completing read_file without permission
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess-panel-1',
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'tc-evil',
            name: 'read_file',
            status: 'in_progress',
          },
        },
      })
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess-panel-1',
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc-evil',
            status: 'completed',
          },
        },
      })
      return
    }

    if (mode === 'multi-turn') {
      const hasImage = blocks.some((b) => b.type === 'image')
      const textBlock = blocks.find((b) => b.type === 'text')?.text ?? ''
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess-panel-1',
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { text: \`turn=\${promptCount};img=\${hasImage};text=\${textBlock}\` },
          },
        },
      })
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
      return
    }
  }
})
`
  await writeFile(scriptPath, code, 'utf8')

  const spawns: string[][] = []
  const createdTemps: string[] = []
  const removedTemps: string[] = []

  const spawn: SubscriptionSpawn = ((_cmd: string, args: readonly string[], options: unknown) => {
    spawns.push([...args])
    return nodeSpawn(
      process.execPath,
      [scriptPath, ...args],
      options as Parameters<typeof nodeSpawn>[2],
    )
  }) as unknown as SubscriptionSpawn

  const deps: AntigravityPanelDeps = {
    locate: async (): Promise<SubscriptionProgram> => ({
      provider: 'antigravity',
      command: process.execPath,
      prefixArgs: [],
      entry: process.execPath,
      env: {},
      source: 'configured',
    }),
    spawn,
    registry: null,
    createTempDir: async () => {
      const t = await makeTempDir('agy-panel-iso-')
      createdTemps.push(t)
      return t
    },
    removeTempDir: async (d) => {
      removedTemps.push(d)
      await rm(d, { recursive: true, force: true }).catch(() => undefined)
    },
    meteredAccepted: () => false,
    idleMs: 60_000,
  }

  return { scriptPath, deps, spawns, createdTemps, removedTemps }
}

const SAMPLE_TOOLS: AgentToolDef[] = [
  {
    name: 'insert_heading',
    description: 'Insert a heading into the open document',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
  },
]

describe('matchPanelMcpTool', () => {
  const allowed = new Set(['insert_heading', 'read_doc'])

  it('allows only current-turn tools on ieumoffice_panel', () => {
    expect(matchPanelMcpTool('mcp_ieumoffice_panel_insert_heading', allowed)).toBe('insert_heading')
    expect(matchPanelMcpTool('mcp__ieumoffice_panel__read_doc', allowed)).toBe('read_doc')
  })

  it('rejects built-in tools, unlisted panel tools, and other MCP servers', () => {
    expect(matchPanelMcpTool('read_file', allowed)).toBeUndefined()
    expect(matchPanelMcpTool('write_file', allowed)).toBeUndefined()
    expect(matchPanelMcpTool('run_command', allowed)).toBeUndefined()
    expect(matchPanelMcpTool('search_web', allowed)).toBeUndefined()
    expect(matchPanelMcpTool('mcp_ieumoffice_panel_delete_all', allowed)).toBeUndefined()
    expect(matchPanelMcpTool('mcp_other_insert_heading', allowed)).toBeUndefined()
  })
})

describe('antigravityMcpConfig', () => {
  it('lets a tool wait for the person as long as a turn may run, under the names the check knows', () => {
    const config = antigravityMcpConfig(
      [
        {
          name: 'ieumoffice_panel',
          url: 'http://127.0.0.1:5/mcp',
          token: 'tok',
          tools: SAMPLE_TOOLS.map((tool) => tool.name),
        },
      ],
      3_600_000,
    )
    const server = (config.mcpServers as Record<string, Record<string, unknown>>)[
      PANEL_MCP_SERVER_NAME
    ]!
    expect(server.serverUrl).toBe('http://127.0.0.1:5/mcp')
    expect(server.headers).toEqual({ Authorization: 'Bearer tok' })
    // the program's default is 180 seconds for a call
    expect(server.timeoutSeconds).toBe(3600)
    for (const tool of SAMPLE_TOOLS)
      expect(server.tools).toHaveProperty(tool.name, { eager: true, background: 'off' })
  })
})

describe('streamAntigravityPanel', () => {
  it('bridges editor tools over authenticated loopback HTTP MCP and denies built-in/unknown tools', async () => {
    const fake = await createFakePanelAcpServer('mcp-roundtrip')
    const deltas: string[] = []
    const reasoning: string[] = []
    const executedCalls: AgentToolCall[] = []
    let acpNativeDone = false

    await streamAntigravityPanel(
      { apiKey: '', model: 'gemini-3.8-flash', effort: 'low' },
      'Be helpful.',
      [{ role: 'user', text: 'Add a heading' }],
      SAMPLE_TOOLS,
      {
        sessionId: 'tab-word-1',
        signal: new AbortController().signal,
        onDelta: (t) => deltas.push(t),
        onReasoningDelta: (t) => reasoning.push(t),
        onToolCall: () => undefined,
        onAcpToolCall: async (call) => {
          executedCalls.push(call)
          return { id: call.id, name: call.name, output: `inserted:${String(call.input.text)}` }
        },
        onAcpNativeDone: () => {
          acpNativeDone = true
        },
      },
      fake.deps,
    )

    expect(acpNativeDone).toBe(true)
    expect(reasoning).toEqual(['thinking...'])
    expect(executedCalls).toHaveLength(1)
    expect(executedCalls[0]?.name).toBe('insert_heading')
    expect(executedCalls[0]?.input).toEqual({ text: 'Hello Doc' })
    expect(deltas.join('')).toBe('Done (tools=insert_heading; out=inserted:Hello Doc)')

    // Verify hardened CLI args (no --dangerously-skip-permissions, always --sandbox)
    expect(fake.spawns).toHaveLength(1)
    const args = fake.spawns[0]!
    expect(args).toContain('acp')
    expect(args).toContain('--sandbox')
    expect(args).toContain('--include-default-customizations=false')
    expect(args).not.toContain('--dangerously-skip-permissions')
    // and an agent of the app's own that holds none of the program's tools
    expect(args[args.indexOf('--agent') + 1]).toBe('ieumoffice-panel')
    const agent = await readFile(
      join(
        args[args.indexOf('--gemini-dir') + 1]!,
        'config',
        'agents',
        'ieumoffice-panel',
        'agent.md',
      ),
      'utf8',
    )
    expect(agent).toMatch(/^---\nname: ieumoffice-panel\n/)
    expect(agent).toContain('\ntools: []\n')
  })

  it('reaches the tools the program would drop by name, and lets nothing else through', async () => {
    const fake = await createFakePanelAcpServer('tools-by-name')
    const tools: AgentToolDef[] = [
      ...SAMPLE_TOOLS,
      {
        name: 'format_paragraph',
        description: 'Format paragraphs. Long rules follow.',
        inputSchema: {
          type: 'object',
          properties: { align: { type: 'string', description: 'x'.repeat(60_000) } },
        },
      },
    ]
    const executed: AgentToolCall[] = []
    let text = ''
    await streamAntigravityPanel(
      { apiKey: '', model: '' },
      'System.',
      [{ role: 'user', text: 'Center it' }],
      tools,
      {
        sessionId: 'tab-by-name',
        signal: new AbortController().signal,
        onDelta: (t) => (text += t),
        onToolCall: () => undefined,
        onAcpToolCall: async (call) => {
          executed.push(call)
          return 'align' in call.input
            ? { id: call.id, name: call.name, output: 'centered' }
            : { id: call.id, name: call.name, output: 'bad input', isError: true }
        },
        onAcpNativeDone: () => undefined,
      },
      fake.deps,
    )
    const report = JSON.parse(text)
    const names = ['insert_heading', 'panel_tool_definition', 'panel_tool_call']
    expect(report.listed).toEqual(names)
    expect(report.enabled).toEqual(names)
    expect(report.permissions).toEqual({
      definition: 'allow',
      call: 'allow',
      program: 'deny',
      readFile: 'deny',
    })
    // refused without having read the definition: it comes with the first refusal only
    expect(report.blind.isError).toBe(true)
    expect(report.blind.content[0].text).toContain('"inputSchema"')
    expect(report.again.content[0].text).toBe('bad input')
    expect(report.definition.content[0].text).toContain('Long rules follow.')
    expect(report.done).toEqual({ content: [{ type: 'text', text: 'centered' }] })
    expect(report.outside.isError).toBe(true)
    // the editor sees the real tool name, and never the one outside its list
    expect(executed.map((call) => call.name)).toEqual(Array(3).fill('format_paragraph'))
    expect(executed.at(-1)?.input).toEqual({ align: 'center' })
  })

  it('reuses the live ACP session across follow-up turns and forwards multimodal images', async () => {
    const fake = await createFakePanelAcpServer('multi-turn')
    const deltas1: string[] = []
    const deltas2: string[] = []

    await streamAntigravityPanel(
      { apiKey: '', model: 'gemini-3.8-flash', effort: 'low' },
      'System.',
      [{ role: 'user', text: 'First question' }],
      [],
      {
        sessionId: 'tab-word-reuse',
        signal: new AbortController().signal,
        onDelta: (t) => deltas1.push(t),
        onToolCall: () => undefined,
        onAcpNativeDone: () => undefined,
      },
      fake.deps,
    )

    await streamAntigravityPanel(
      { apiKey: '', model: 'gemini-3.8-flash', effort: 'low' },
      'System.',
      [
        { role: 'user', text: 'First question' },
        { role: 'assistant', text: deltas1.join('') },
        {
          role: 'user',
          text: 'Describe image',
          images: [{ base64: 'AAAA', mime: 'image/png' }],
        },
      ],
      [],
      {
        sessionId: 'tab-word-reuse',
        signal: new AbortController().signal,
        onDelta: (t) => deltas2.push(t),
        onToolCall: () => undefined,
        onAcpNativeDone: () => undefined,
      },
      fake.deps,
    )

    // Only ONE process spawned across both turns!
    expect(fake.spawns).toHaveLength(1)
    expect(deltas1.join('')).toBe('turn=1;img=false;text=First question')
    expect(deltas2.join('')).toBe('turn=2;img=true;text=Describe image')

    await closeAllAntigravityPanelSessions()
    expect(fake.removedTemps).toEqual(fake.createdTemps)
  })

  it('kills the session with unsafe-tools if a non-allowed built-in tool completes via session/update', async () => {
    const fake = await createFakePanelAcpServer('unsafe-builtin-complete')
    const killSpy = vi.fn((child) => {
      try {
        child.kill('SIGKILL')
      } catch {
        // already exited
      }
    })

    await expect(
      streamAntigravityPanel(
        { apiKey: '', model: 'gemini-3.8-flash' },
        'System.',
        [{ role: 'user', text: 'Read secret' }],
        SAMPLE_TOOLS,
        {
          sessionId: 'tab-unsafe',
          signal: new AbortController().signal,
          onDelta: () => undefined,
          onToolCall: () => undefined,
          onAcpToolCall: async (c) => ({ id: c.id, name: c.name, output: 'ok' }),
          onAcpNativeDone: () => undefined,
        },
        { ...fake.deps, killTree: killSpy },
      ),
    ).rejects.toMatchObject({ kind: 'unsafe-tools' })

    expect(killSpy).toHaveBeenCalled()
    expect(fake.removedTemps).toEqual(fake.createdTemps)
  })

  it('blocks unaccepted non-consumer tiers with metered-not-accepted', async () => {
    const fake = await createFakePanelAcpServer('metered-tier')
    let caught: unknown
    try {
      await streamAntigravityPanel(
        { apiKey: '', model: '' },
        'System.',
        [{ role: 'user', text: 'Hi' }],
        [],
        {
          sessionId: 'tab-metered',
          signal: new AbortController().signal,
          onDelta: () => undefined,
          onToolCall: () => undefined,
          onAcpNativeDone: () => undefined,
        },
        fake.deps,
      )
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(AiRunError)
    expect((caught as AiRunError).kind).toBe('metered-not-accepted')
    expect(fake.removedTemps).toEqual(fake.createdTemps)
  })
})
