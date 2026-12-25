import { spawn as nodeSpawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentToolCall, AgentToolDef } from '@genoffice/agent-core'
import { closeAcpPanelSessions, type AcpPanelDeps } from '../src/acp-panel'
import {
  copilotAcpLaunchArgs,
  copilotBaseEnv,
  createFramedReader,
  parseCopilotLogin,
  parseCopilotModels,
  probeCopilot,
} from '../src/copilot-cli'
import { matchCopilotPanelTool, streamCopilotPanel } from '../src/copilot-panel'
import { selectAiProvider } from '../src/provider-selection'
import { AiRunError } from '../src/run-error'
import { detectSubscriptionLogin } from '../src/subscription/status'
import { subscriptionUpdatePlan } from '../src/subscription/launch'
import type { SubscriptionProgram } from '../src/subscription/locate'
import type { SubscriptionSpawn } from '../src/subscription/process'

const dirs: string[] = []

afterEach(async () => {
  await closeAcpPanelSessions()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** A Node program that answers as `copilot --headless` and `copilot --acp` do (1.0.129) */
const FAKE = `
import { createInterface } from 'node:readline'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const mode = process.env.FAKE_MODE
const home = process.env.COPILOT_HOME
const args = process.argv.slice(2)
if (args.includes('--headless')) {
  const quota = { quotaSnapshots: { chat: { overageAllowedWithExhaustedQuota: mode === 'overage' } } }
  const answers = {
    'auth.getStatus': { isAuthenticated: mode !== 'signed-out', authType: 'user', login: 'someone' },
    'account.getQuota': quota,
    'models.list': { models: [{ id: 'gpt-5.4', name: 'GPT-5.4', supportedReasoningEfforts: ['low', 'high'] }] },
  }
  let buffer = Buffer.alloc(0)
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const head = buffer.indexOf('\\r\\n\\r\\n')
      if (head < 0) return
      const length = Number(/Content-Length: (\\d+)/.exec(buffer.toString('latin1', 0, head))[1])
      if (buffer.length < head + 4 + length) return
      const { id, method } = JSON.parse(buffer.toString('utf8', head + 4, head + 4 + length))
      buffer = buffer.subarray(head + 4 + length)
      if (mode === 'silent') continue
      const body = JSON.stringify({ jsonrpc: '2.0', id, result: answers[method] })
      process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
    }
  })
  process.stdin.on('end', () => process.exit(0))
} else {
  const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n')
  const update = (fields) => send({ method: 'session/update', params: { sessionId: 's', update: fields } })
  const file = (name) => (existsSync(join(home, name)) ? readFileSync(join(home, name), 'utf8') : null)
  let answered
  const permission = (toolCallId, title) => new Promise((resolve) => {
    answered = resolve
    send({ id: 900, method: 'session/request_permission', params: { sessionId: 's', toolCall: { toolCallId, title }, options: [
      { optionId: 'yes', kind: 'allow_once' }, { optionId: 'always', kind: 'allow_always' }, { optionId: 'no', kind: 'reject_once' } ] } })
  })
  createInterface({ input: process.stdin }).on('line', async (line) => {
    const message = JSON.parse(line)
    if (!message.method) return answered(message.result.outcome.optionId)
    if (message.method === 'session/new') return send({ id: message.id, result: { sessionId: 's', configOptions: [] } })
    if (message.method !== 'session/prompt') return message.id !== undefined && send({ id: message.id, result: {} })
    if (mode === 'unsafe') {
      update({ sessionUpdate: 'tool_call', toolCallId: 'x', title: 'bash', status: 'pending' })
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'completed' })
      return
    }
    update({ sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'ieumoffice_panel-insert_text', status: 'pending' })
    const ours = await permission('c1', 'insert_text')
    update({ sessionUpdate: 'tool_call', toolCallId: 'c2', title: 'bash', status: 'pending' })
    // the bare name of a panel tool, on a call announced as another server's
    const shell = await permission('c2', 'insert_text')
    const unannounced = await permission('c3', 'insert_text')
    const mcp = JSON.parse(file('mcp-config.json')).mcpServers.ieumoffice_panel
    const res = await fetch(mcp.url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...mcp.headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'insert_text', arguments: { text: 'hi' } } }) })
    const out = (await res.json()).result.content[0].text
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: JSON.stringify({
      args, out, ours, shell, unannounced, mcpTimeout: mcp.timeout, mcpTools: mcp.tools, home,
      settings: JSON.parse(file('settings.json')), instructions: file('copilot-instructions.md'),
      env: Object.keys(process.env).filter((name) => /^(COPILOT_|GH_TOKEN|GITHUB_TOKEN)/i.test(name)) }) } })
    send({ id: message.id, result: { stopReason: 'end_turn' } })
  })
  process.stdin.on('end', () => process.exit(0))
}
`

async function fakeCopilot(
  mode: string,
): Promise<{ program: SubscriptionProgram; deps: AcpPanelDeps }> {
  const dir = await mkdtemp(join(tmpdir(), 'fake-copilot-'))
  dirs.push(dir)
  const script = join(dir, 'copilot.mjs')
  await writeFile(script, FAKE)
  const program: SubscriptionProgram = {
    provider: 'copilot',
    command: process.execPath,
    prefixArgs: [script],
    entry: script,
    source: 'path',
    env: {},
  }
  const spawn: SubscriptionSpawn = (command, args, options) =>
    nodeSpawn(command, [...args], { ...options, env: { ...options.env, FAKE_MODE: mode } })
  return {
    program,
    deps: {
      locate: async () => program,
      spawn,
      registry: null,
      baseEnv: {
        ...process.env,
        COPILOT_ALLOW_ALL: 'true',
        COPILOT_PROVIDER_BASE_URL: 'https://paid.example',
        COPILOT_GH_HOST: 'github.example',
        GH_TOKEN: 'secret',
      },
    },
  }
}

const TOOLS: AgentToolDef[] = [
  {
    name: 'insert_text',
    description: 'Insert text',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
  },
]

async function run(mode: string) {
  const { deps } = await fakeCopilot(mode)
  let text = ''
  const calls: AgentToolCall[] = []
  const done = vi.fn()
  await streamCopilotPanel(
    { apiKey: '', model: 'gpt-5.4', effort: 'high' },
    'SYSTEM RULES',
    [{ role: 'user', text: 'write' }],
    TOOLS,
    {
      signal: new AbortController().signal,
      onDelta: (delta) => (text += delta),
      onToolCall: () => undefined,
      onAcpToolCall: async (call) => {
        calls.push(call)
        return { id: call.id, name: call.name, output: 'inserted' }
      },
      onAcpNativeDone: done,
    },
    deps,
  )
  return { text, calls, done }
}

describe('the AI panel on Copilot', () => {
  it('runs only the panel tools, in a private home', async () => {
    const { text, calls, done } = await run('ok')
    const seen = JSON.parse(text)
    expect(calls.map(({ name, input }) => ({ name, input }))).toEqual([
      { name: 'insert_text', input: { text: 'hi' } },
    ])
    expect(done).toHaveBeenCalledOnce()
    expect(seen).toMatchObject({
      out: 'inserted',
      ours: 'yes',
      shell: 'no',
      unannounced: 'no',
      mcpTools: ['insert_text'],
      settings: { memory: false },
    })
    expect(seen.args.slice(-2)).toEqual(['--available-tools', 'ieumoffice_panel-insert_text'])
    expect(seen.args).toEqual(
      expect.arrayContaining(['--model', 'gpt-5.4', '--reasoning-effort', 'high']),
    )
    expect(seen.args.join(' ')).not.toMatch(/allow-all|yolo|allow-tool/)
    expect(seen.mcpTimeout).toBeGreaterThanOrEqual(30 * 60_000)
    expect(seen.instructions).toContain('SYSTEM RULES')
    expect(seen.env.sort()).toEqual(['COPILOT_GH_HOST', 'COPILOT_HOME'])
    await closeAcpPanelSessions('copilot')
    expect(existsSync(seen.home)).toBe(false)
  })

  it('ends the program when a tool of its own ran', async () => {
    await expect(run('unsafe')).rejects.toMatchObject({ kind: 'unsafe-tools' })
    await expect(run('unsafe')).rejects.toBeInstanceOf(AiRunError)
  })

  it('takes a tool by its server prefix only', () => {
    const allowed = new Set(['insert_text'])
    expect(matchCopilotPanelTool('ieumoffice_panel-insert_text', allowed)).toBe('insert_text')
    expect(matchCopilotPanelTool('insert_text', allowed)).toBeUndefined()
    expect(matchCopilotPanelTool('ieumoffice_panel-bash', allowed)).toBeUndefined()
  })
})

describe('starting Copilot', () => {
  it('gives the model no tool on a turn without tools, and passes no text as a model', () => {
    expect(copilotAcpLaunchArgs({}).slice(-2)).toEqual(['--available-tools', 'no-tools'])
    expect(copilotAcpLaunchArgs({ model: '--allow-all' })).not.toContain('--model')
  })

  it('drops what would change who pays or who approves', () => {
    const env = copilotBaseEnv('/home/x', {
      PATH: '/bin',
      copilot_allow_all: '1',
      COPILOT_PROVIDER_API_KEY: 'k',
      COPILOT_SYSTEM_PROXY: '0',
      GITHUB_TOKEN: 't',
    })
    expect(env).toEqual({ PATH: '/bin', COPILOT_SYSTEM_PROXY: '0', COPILOT_HOME: '/home/x' })
  })
})

describe('the Copilot sign-in check', () => {
  it('reads the login, the kind of plan and the models without a model call', async () => {
    const { program, deps } = await fakeCopilot('ok')
    expect(await probeCopilot(program, {}, deps)).toEqual({
      login: { signedIn: true, loginMethod: 'subscription', loginKind: 'copilot-plan' },
      models: [{ id: 'gpt-5.4', label: 'GPT-5.4', efforts: ['low', 'high'] }],
    })
  })

  it('tells signed out, and answers nothing when the program is silent', async () => {
    const out = await fakeCopilot('signed-out')
    expect(await probeCopilot(out.program, {}, out.deps)).toEqual({ login: { signedIn: false } })
    const silent = await fakeCopilot('silent')
    expect(await probeCopilot(silent.program, { timeoutMs: 700 }, silent.deps)).toBeNull()
  })

  it('offers the update for an npm copy that lost its program, and for no other silent one', async () => {
    const check = (entry: string) =>
      detectSubscriptionLogin('copilot', {
        locate: async () => ({
          provider: 'copilot',
          command: entry,
          prefixArgs: [],
          entry,
          env: {},
          source: 'path',
        }),
        run: async () => ({ code: 1, stdout: '', stderr: '' }) as never,
      })
    const loader = 'C:\\npm\\node_modules\\@github\\copilot\\npm-loader.js'
    expect(await check(loader)).toMatchObject({
      state: 'error',
      error: expect.stringMatching(/^needs-update/),
      programPath: loader,
    })
    expect(await check('/usr/local/bin/copilot')).toMatchObject({
      state: 'error',
      error: expect.stringMatching(/^failed/),
    })
  })

  it('treats a plan that goes on for money as metered, and an unread quota as unknown', () => {
    const auth = { isAuthenticated: true }
    const quota = (overage: unknown) => ({
      quotaSnapshots: { chat: { overageAllowedWithExhaustedQuota: overage } },
    })
    expect(parseCopilotLogin(auth, quota(true))).toMatchObject({ loginMethod: 'metered' })
    expect(parseCopilotLogin(auth, quota(undefined))).toMatchObject({ loginMethod: 'metered' })
    expect(parseCopilotLogin(auth, quota(false))).toMatchObject({ loginMethod: 'subscription' })
    expect(parseCopilotLogin(auth, undefined)).toMatchObject({ loginMethod: 'unknown' })
  })

  it('lists no model of a free plan and none the account may not use', () => {
    expect(parseCopilotModels({ models: [] })).toBeUndefined()
    expect(
      parseCopilotModels({
        models: [
          { id: 'a', name: 'A', policy: { state: 'enabled' } },
          { id: 'b', name: 'B', policy: { state: 'disabled' } },
        ],
      }),
    ).toEqual([{ id: 'a', label: 'A' }])
  })

  it('joins messages split anywhere', () => {
    const got: unknown[] = []
    const read = createFramedReader((message) => got.push(message))
    const body = JSON.stringify({ text: '한글' })
    const wire = Buffer.from(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
    for (const byte of Buffer.concat([wire, wire])) read(Buffer.from([byte]))
    expect(got).toEqual([{ text: '한글' }, { text: '한글' }])
  })
})

it('is never what `auto` runs on, and runs when chosen', () => {
  const statuses = {
    copilot: { provider: 'copilot', state: 'ready', meteredAccepted: false },
    'claude-code': { provider: 'claude-code', state: 'not-installed', meteredAccepted: false },
    codex: { provider: 'codex', state: 'not-installed', meteredAccepted: false },
  } as const
  const settings = { providers: {} } as never as Parameters<typeof selectAiProvider>[0]
  expect(selectAiProvider({ ...settings, provider: 'auto' }, statuses).connected).toBe(false)
  expect(selectAiProvider({ ...settings, provider: 'copilot' }, statuses)).toMatchObject({
    connected: true,
    provider: 'copilot',
  })
})

it('updates a copy npm installed through npm', () => {
  const program = (entry: string): SubscriptionProgram => ({
    provider: 'copilot',
    command: entry,
    prefixArgs: [],
    entry,
    source: 'path',
    env: {},
  })
  expect(
    subscriptionUpdatePlan(program('C:\\npm\\node_modules\\@github\\copilot\\npm-loader.js')),
  ).toMatchObject({ kind: 'command' })
  expect(subscriptionUpdatePlan(program('C:\\WinGet\\Links\\copilot.exe'))).toEqual({
    kind: 'program',
    args: ['update'],
  })
})
