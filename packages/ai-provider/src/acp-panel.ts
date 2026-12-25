/**
 * The basic AI panel on a program that is an agent of its own (ACP): Google
 * Antigravity (decision 0170) and GitHub Copilot (decision 0267).
 *
 * Runs the vendor's unmodified ACP server as a multi-turn client, with a
 * per-session loopback HTTP MCP server (`ieumoffice_panel`) that exposes ONLY
 * the active editor's live `AgentToolDef[]` tools. What differs between the
 * programs (launch, sign-in check, tool names) is an `AcpPanelDriver`.
 *
 * Security invariants, for every program:
 * - A private configuration folder and an empty `cwd` per session: no file, hook,
 *   plugin or MCP server of the user reaches the run.
 * - Every `session/request_permission` allows ONLY tools of `ieumoffice_panel`
 *   that are in the current turn's `tools` list; anything else is rejected.
 * - Defense-in-depth: if the program ever reports another tool completing, its
 *   process tree is ended at once and the turn fails with `unsafe-tools`.
 * - Tools execute inside the editor renderer's `AgentLoop`, so redaction
 *   (`{{label}}`), undo snapshots, yellow change cards, Drive guards, outbound
 *   switches, and User MCP permission cards stay intact.
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
// node:http is imported where a server starts: on Node 22 a static ESM import of
// it evaluates its WebSocket getter, which compiles undici's WebAssembly parser,
// and the command line reaches this module via @genoffice/ai-provider.
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  AgentMessage,
  AgentToolCall,
  AgentToolDef,
  AgentToolResult,
} from '@genoffice/agent-core'
import { PRODUCT_NAME } from '@genoffice/i18n'
import {
  AcpRpcRejection,
  attachAcpClient,
  isAcpAuthRequiredError,
  type AcpClient,
} from './antigravity-acp'
import {
  PANEL_TOOL_CALL,
  PANEL_TOOL_DEFINITION,
  offerPanelTools,
  panelToolCallOf,
  panelToolDefinitions,
} from './antigravity-tool-budget'
import type { StreamCallbacks } from './protocols/shared'
import { AiRunError } from './run-error'
import { onSubscriptionLoginChange, onSubscriptionOffChange } from './subscription/launch'
import { resolveSubscriptionProgram, type SubscriptionProgram } from './subscription/locate'
import {
  spawnSubscriptionProgram,
  type SubscriptionChildLike,
  type SubscriptionChildRegistry,
  type SubscriptionSpawn,
} from './subscription/process'
import {
  createTrackedTempDir,
  removeTrackedTempDir,
  type TRACKED_TEMP_PREFIXES,
} from './subscription/temp-dirs'
import type { AiProviderConfig, AiSubscriptionCliId } from './types'

export const PANEL_MCP_SERVER_NAME = 'ieumoffice_panel'
export const PANEL_CLIENT_NAME = PRODUCT_NAME.toLowerCase()
export const PANEL_CLIENT_VERSION = '1.0.0'
export const PANEL_REQUEST_TIMEOUT_MS = 30_000
/** One turn can write a whole deck page by page; a turn that went silent is ended by the panel's own watchdog */
export const PANEL_TURN_TIMEOUT_MS = 60 * 60_000
const PANEL_IDLE_MS = 120_000
const MAX_MCP_BODY_BYTES = 16 * 1024 * 1024
const MAX_HISTORY_TEXT_CHARS = 120_000

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** What one program's ACP server needs that the others do not */
export interface AcpPanelDriver {
  readonly provider: AiSubscriptionCliId
  /** the program's name in error messages */
  readonly label: string
  readonly tempPrefix: (typeof TRACKED_TEMP_PREFIXES)[number]
  /**
   * A permission request carries the bare tool name only, so the server is read
   * from the `tool_call` update that announced the same call id
   */
  readonly permissionNamesAnnounced?: boolean | undefined
  /**
   * The editor tool behind a name the program reports, only when `allowed` has
   * it. Undefined refuses the call.
   */
  matchTool(rawName: string, allowed: ReadonlySet<string>): string | undefined
  /** Write the session's private configuration into `rootTemp`; answers how to start the program */
  prepare(context: {
    rootTemp: string
    config: AiProviderConfig
    /** the instructions of the panel and the editor */
    system: string
    /** the panel's MCP server, absent on a turn without tools */
    mcp?: { url: string; token: string; tools: readonly string[] } | undefined
    baseEnv?: NodeJS.ProcessEnv | undefined
  }): Promise<{
    args: string[]
    /** replaces the environment the program starts from */
    baseEnv?: NodeJS.ProcessEnv | undefined
    /** `_meta` of `session/new` */
    meta?: Record<string, unknown> | undefined
  }>
  /** After `session/new`: refuse a login that must not be used, apply the chosen model */
  onSession?(context: {
    client: AcpClient
    sessionId: string
    result: unknown
    config: AiProviderConfig
    meteredAccepted?: (() => boolean) | undefined
  }): Promise<void>
}

/** The answer to a permission request: allow or reject this one call, or cancel when neither is offered */
export function selectOptionId(
  optionsRaw: unknown,
  allow: boolean,
): { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } {
  const options = Array.isArray(optionsRaw) ? optionsRaw : []
  const wantKinds = allow ? ['allow_once', 'allow'] : ['reject_once', 'reject']
  for (const kind of wantKinds) {
    const match = options.find((opt) => asRecord(opt)?.kind === kind)
    const id = asRecord(match)?.optionId
    if (typeof id === 'string' && id) return { outcome: 'selected', optionId: id }
  }
  return { outcome: 'cancelled' }
}

function buildPanelSystemAppend(system: string, tools: readonly AgentToolDef[]): string {
  const byName = [...offerPanelTools(tools).byName.keys()]
  const toolRule =
    tools.length > 0
      ? [
          `You are running inside ${PRODUCT_NAME}'s document AI panel via ACP.`,
          `Use ONLY the MCP tools provided by the "${PANEL_MCP_SERVER_NAME}" server to read or edit the open document and perform requested actions.`,
          'Never attempt to read or write local files on disk, run shell commands, or call built-in filesystem/terminal/web tools — those are disabled in this panel.',
          ...(byName.length > 0
            ? [
                `These editor tools are not in your tool list: ${byName.join(', ')}. When an instruction names one of them or the task needs it, read it with ${PANEL_TOOL_DEFINITION} and run it with ${PANEL_TOOL_CALL}. They are as available as the others; never tell the person they are missing.`,
              ]
            : []),
        ].join(' ')
      : [
          `You are running inside ${PRODUCT_NAME}'s document AI panel via ACP with tools disabled for this turn.`,
          'Answer directly in text only. Never attempt to call any tools, read or write files, or run commands.',
        ].join(' ')
  return system.trim() ? `${toolRule}\n\n${system}` : toolRule
}

function formatPriorHistoryPrefix(messages: readonly AgentMessage[]): string {
  if (messages.length <= 1) return ''
  // Everything before the trailing user message is prior conversation context
  const prior = messages.slice(0, -1)
  const lines: string[] = []
  for (const msg of prior) {
    if (msg.role === 'user') {
      if (msg.text.trim()) lines.push(`User: ${msg.text.trim()}`)
    } else if (msg.role === 'assistant') {
      if (msg.text.trim()) lines.push(`Assistant: ${msg.text.trim()}`)
      if (msg.toolCalls?.length) {
        lines.push(`Assistant called tools: ${msg.toolCalls.map((c) => c.name).join(', ')}`)
      }
    } else if (msg.role === 'tool') {
      for (const r of msg.results) {
        const snippet = r.output.length > 1_500 ? `${r.output.slice(0, 1_500)}…` : r.output
        lines.push(`Tool (${r.name}${r.isError ? ', error' : ''}): ${snippet}`)
      }
    }
  }
  if (!lines.length) return ''
  let joined = lines.join('\n\n')
  if (joined.length > MAX_HISTORY_TEXT_CHARS) {
    joined = `…(earlier messages trimmed)\n\n${joined.slice(joined.length - MAX_HISTORY_TEXT_CHARS)}`
  }
  return `<conversation_history>\n${joined}\n</conversation_history>\n\n`
}

function buildPromptBlocks(
  messages: readonly AgentMessage[],
  includeHistory: boolean,
): Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> {
  const blocks: Array<
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  > = []
  const last = messages.at(-1)
  const historyPrefix = includeHistory ? formatPriorHistoryPrefix(messages) : ''
  if (last && last.role === 'user') {
    const text = `${historyPrefix}${last.text}`.trim()
    if (text) blocks.push({ type: 'text', text })
    if (last.images?.length) {
      for (const img of last.images) {
        if (img.base64 && img.mime) {
          blocks.push({ type: 'image', data: img.base64, mimeType: img.mime })
        }
      }
    }
  } else {
    const fallback = historyPrefix.trim() || 'Continue.'
    blocks.push({ type: 'text', text: fallback })
  }
  if (!blocks.length) blocks.push({ type: 'text', text: 'Continue.' })
  return blocks
}

function countUserMessages(messages: readonly AgentMessage[]): number {
  let n = 0
  for (const m of messages) if (m.role === 'user') n++
  return n
}

function sessionSignatureOf(
  config: AiProviderConfig,
  system: string,
  tools: readonly AgentToolDef[],
): string {
  const payload = JSON.stringify({
    cliPath: config.cliPath ?? '',
    model: config.model ?? '',
    effort: config.effort ?? '',
    system,
    tools: tools.map((t) => ({ name: t.name, description: t.description, schema: t.inputSchema })),
  })
  return createHash('sha256').update(payload).digest('hex')
}

// ── Per-session loopback HTTP MCP server ──

interface PanelMcpServer {
  readonly url: string
  readonly token: string
  setTurn(
    tools: readonly AgentToolDef[],
    executor: ((call: AgentToolCall) => Promise<AgentToolResult>) | undefined,
  ): void
  stop(): Promise<void>
}

async function startPanelMcpServer(initialTools: readonly AgentToolDef[]): Promise<PanelMcpServer> {
  const { createServer } = await import('node:http')
  const token = randomBytes(24).toString('hex')
  let activeOffer = offerPanelTools(initialTools)
  let activeAllowed: ReadonlySet<string> = new Set(initialTools.map((t) => t.name))
  /** tools whose definition this session's model has been given */
  const readByName = new Set<string>()
  let activeExecutor: ((call: AgentToolCall) => Promise<AgentToolResult>) | undefined

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url !== '/mcp') {
      res.writeHead(404).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'unauthorized' }))
      return
    }

    const chunks: Buffer[] = []
    let size = 0
    let aborted = false
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_MCP_BODY_BYTES) {
        aborted = true
        res.writeHead(413).end()
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (aborted) return
      let msg: { id?: unknown; method?: string; params?: unknown }
      try {
        msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          id?: unknown
          method?: string
          params?: unknown
        }
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error' },
          }),
        )
        return
      }

      const sendJson = (payload: Record<string, unknown>): void => {
        if (res.writableEnded) return
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(payload))
      }

      const method = msg.method ?? ''
      if (method === 'notifications/initialized' || msg.id === undefined) {
        res.writeHead(202).end()
        return
      }
      if (method === 'initialize') {
        sendJson({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: { tools: {} },
            serverInfo: { name: PANEL_MCP_SERVER_NAME, version: PANEL_CLIENT_VERSION },
          },
        })
        return
      }
      if (method === 'ping') {
        sendJson({ jsonrpc: '2.0', id: msg.id, result: {} })
        return
      }
      if (method === 'tools/list') {
        sendJson({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            tools: activeOffer.offered.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
            })),
          },
        })
        return
      }
      if (method === 'tools/call') {
        const params = asRecord(msg.params)
        let name = typeof params?.name === 'string' ? params.name : ''
        let rawArgs = asRecord(params?.arguments) ?? {}
        const answer = (text: string, isError = false): void =>
          sendJson({
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) },
          })
        const { byName } = activeOffer
        if (byName.size > 0 && name === PANEL_TOOL_DEFINITION) {
          const { text, isError, read } = panelToolDefinitions(rawArgs, byName)
          for (const tool of read) readByName.add(tool)
          answer(text, isError)
          return
        }
        if (byName.size > 0 && name === PANEL_TOOL_CALL) {
          const inner = panelToolCallOf(rawArgs)
          if ('error' in inner) {
            answer(inner.error, true)
            return
          }
          name = inner.name
          rawArgs = inner.input
        }
        if (!name || !activeAllowed.has(name)) {
          answer(`Tool "${name}" is not available in this turn.`, true)
          return
        }
        const executor = activeExecutor
        if (!executor) {
          answer('No active editor turn to execute this tool.', true)
          return
        }
        const call: AgentToolCall = {
          id: `acp-${randomUUID()}`,
          name,
          input: rawArgs,
        }
        void executor(call)
          .then((result) => {
            // a tool called blind and refused: hand over the definition with the refusal
            const unread = result.isError && byName.has(name) && !readByName.has(name)
            if (unread) readByName.add(name)
            answer(
              unread
                ? `${result.output}\n\n${panelToolDefinitions({ names: [name] }, byName).text}`
                : result.output,
              result.isError === true,
            )
          })
          .catch((err: unknown) => answer(err instanceof Error ? err.message : String(err), true))
        return
      }
      sendJson({
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32601, message: `Method not found: ${method}` },
      })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') {
    server.close()
    throw new Error('Failed to bind the panel MCP server')
  }
  return {
    url: `http://127.0.0.1:${addr.port}/mcp`,
    token,
    setTurn(tools, executor) {
      activeOffer = offerPanelTools(tools)
      activeAllowed = new Set(tools.map((t) => t.name))
      activeExecutor = executor
    },
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      }),
  }
}

// ── Pooled persistent ACP panel sessions ──

interface ActiveTurnHooks {
  allowedToolNames: ReadonlySet<string>
  seenTools: Map<string, string>
  onDelta: (text: string) => void
  onReasoningDelta?: ((text: string) => void) | undefined
  onActivity?: (() => void) | undefined
  onUnsafeTool: (toolName: string) => void
}

interface PooledPanelSession {
  readonly provider: AiSubscriptionCliId
  readonly key: string
  readonly signature: string
  readonly acpSessionId: string
  readonly client: AcpClient
  readonly mcp?: PanelMcpServer | undefined
  readonly rootTemp: string
  readonly removeTempDir: (dir: string) => Promise<void>
  lastUserMessages: number
  busy: boolean
  closed: boolean
  idleTimer?: ReturnType<typeof setTimeout> | undefined
  activeTurn?: ActiveTurnHooks | undefined
}

const sessionPool = new Map<string, PooledPanelSession>()

async function disposeSession(session: PooledPanelSession, forceKill = false): Promise<void> {
  if (session.closed) return
  session.closed = true
  if (session.idleTimer) {
    clearTimeout(session.idleTimer)
    session.idleTimer = undefined
  }
  if (sessionPool.get(session.key) === session) {
    sessionPool.delete(session.key)
  }
  session.activeTurn = undefined
  session.mcp?.setTurn([], undefined)
  if (!forceKill && session.acpSessionId) {
    await session.client
      .request('session/close', { sessionId: session.acpSessionId }, 2_000)
      .catch(() => undefined)
  }
  if (forceKill) {
    session.client.kill()
  } else {
    await session.client.close().catch(() => undefined)
  }
  await session.mcp?.stop().catch(() => undefined)
  await session.removeTempDir(session.rootTemp).catch(() => undefined)
}

function armSessionIdle(session: PooledPanelSession, idleMs: number): void {
  if (session.idleTimer) {
    clearTimeout(session.idleTimer)
    session.idleTimer = undefined
  }
  if (session.closed || idleMs <= 0) return
  session.idleTimer = setTimeout(() => {
    if (!session.busy) void disposeSession(session)
  }, idleMs)
  session.idleTimer.unref?.()
}

/** End the pooled panel sessions of one program, or of all (login/logout, off-in-app, shutdown, tests) */
export async function closeAcpPanelSessions(provider?: AiSubscriptionCliId): Promise<void> {
  const all = [...sessionPool.values()].filter((s) => !provider || s.provider === provider)
  for (const session of all) sessionPool.delete(session.key)
  await Promise.all(all.map((s) => disposeSession(s, true)))
}

onSubscriptionLoginChange((provider) => {
  if (provider !== 'chatgpt') void closeAcpPanelSessions(provider)
})

onSubscriptionOffChange((change) => {
  void closeAcpPanelSessions(change.provider)
})

export interface AcpPanelDeps {
  locate?:
    ((options: { configuredPath?: string | undefined }) => Promise<SubscriptionProgram>) | undefined
  spawn?: SubscriptionSpawn | undefined
  killTree?: ((child: SubscriptionChildLike) => void) | undefined
  registry?: SubscriptionChildRegistry | null | undefined
  baseEnv?: NodeJS.ProcessEnv | undefined
  createTempDir?: (() => Promise<string>) | undefined
  removeTempDir?: ((dir: string) => Promise<void>) | undefined
  meteredAccepted?: (() => boolean) | undefined
  idleMs?: number | undefined
  turnTimeoutMs?: number | undefined
}

async function createPanelSession(
  driver: AcpPanelDriver,
  key: string,
  signature: string,
  config: AiProviderConfig,
  system: string,
  tools: readonly AgentToolDef[],
  deps: AcpPanelDeps,
): Promise<PooledPanelSession> {
  const program = await (deps.locate
    ? deps.locate({ configuredPath: config.cliPath })
    : resolveSubscriptionProgram(driver.provider, { configuredPath: config.cliPath }))

  const removeTempDir = deps.removeTempDir ?? removeTrackedTempDir
  const rootTemp = await (deps.createTempDir
    ? deps.createTempDir()
    : createTrackedTempDir(driver.tempPrefix))
  const workDir = join(rootTemp, 'work')

  let mcp: PanelMcpServer | undefined
  let client: AcpClient | undefined
  let sessionObjRef: PooledPanelSession | undefined

  try {
    await mkdir(workDir, { recursive: true })
    if (tools.length > 0) mcp = await startPanelMcpServer(tools)
    const launch = await driver.prepare({
      rootTemp,
      config,
      system: buildPanelSystemAppend(system, tools),
      mcp: mcp && {
        url: mcp.url,
        token: mcp.token,
        tools: offerPanelTools(tools).offered.map((tool) => tool.name),
      },
      baseEnv: deps.baseEnv,
    })
    const child = spawnSubscriptionProgram(program, launch.args, {
      cwd: workDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      baseEnv: launch.baseEnv ?? deps.baseEnv,
      spawn: deps.spawn,
      registry: deps.registry,
    }) as ChildProcessWithoutNullStreams

    client = attachAcpClient(
      child,
      {
        onRequest(rpcId, method, params) {
          if (method !== 'session/request_permission') {
            client?.respondError(rpcId, -32601, 'Unsupported client method')
            return
          }
          const rec = asRecord(params)
          const toolCall = asRecord(rec?.toolCall)
          const turn = sessionObjRef?.activeTurn
          const callId = typeof toolCall?.toolCallId === 'string' ? toolCall.toolCallId.trim() : ''
          const rawName = driver.permissionNamesAnnounced
            ? (turn?.seenTools.get(callId) ?? '')
            : (typeof toolCall?.name === 'string' && toolCall.name.trim()) ||
              (typeof toolCall?.title === 'string' && toolCall.title.trim()) ||
              ''
          const allowed =
            !!turn && !!rawName && driver.matchTool(rawName, turn.allowedToolNames) !== undefined
          client?.respond(rpcId, { outcome: selectOptionId(rec?.options, allowed) })
        },
        onNotification(method, params) {
          if (method !== 'session/update') return
          const turn = sessionObjRef?.activeTurn
          if (!turn) return
          const update = asRecord(asRecord(params)?.update)
          if (!update) return
          const kind = update.sessionUpdate
          if (kind === 'agent_message_chunk') {
            const text = asRecord(update.content)?.text
            if (typeof text === 'string' && text) turn.onDelta(text)
            return
          }
          if (kind === 'agent_thought_chunk') {
            const text = asRecord(update.content)?.text
            if (typeof text === 'string' && text) turn.onReasoningDelta?.(text)
            return
          }
          if (kind === 'tool_call' || kind === 'tool_call_update') {
            turn.onActivity?.()
            const toolCallId = typeof update.toolCallId === 'string' ? update.toolCallId.trim() : ''
            const rawName =
              (typeof update.name === 'string' && update.name.trim()) ||
              (typeof update.title === 'string' && update.title.trim()) ||
              ''
            if (toolCallId && rawName) turn.seenTools.set(toolCallId, rawName)
            const effectiveName =
              rawName || (toolCallId ? (turn.seenTools.get(toolCallId) ?? '') : '')
            const statusRaw = update.status
            // Defense-in-depth: if any non-panel built-in tool actually completes
            // without being blocked, terminate the session immediately.
            if (
              statusRaw === 'completed' &&
              effectiveName &&
              driver.matchTool(effectiveName, turn.allowedToolNames) === undefined
            ) {
              turn.onUnsafeTool(effectiveName)
            }
          }
        },
        onClose() {
          if (sessionObjRef) {
            sessionObjRef.closed = true
            if (sessionPool.get(key) === sessionObjRef) sessionPool.delete(key)
          }
        },
      },
      { killTree: deps.killTree, label: driver.label },
    )

    await client.request(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: PANEL_CLIENT_NAME, version: PANEL_CLIENT_VERSION },
      },
      PANEL_REQUEST_TIMEOUT_MS,
    )

    let sessionRes: unknown
    try {
      sessionRes = await client.request(
        'session/new',
        {
          cwd: workDir,
          // the panel server is in the session's own configuration, which can give it a time limit
          mcpServers: [],
          ...(launch.meta ? { _meta: launch.meta } : {}),
        },
        PANEL_REQUEST_TIMEOUT_MS,
      )
    } catch (error) {
      if (error instanceof AcpRpcRejection && isAcpAuthRequiredError(error.rpcError)) {
        throw new AiRunError('signed-out', `${driver.label} is not signed in`, {
          provider: driver.provider,
        })
      }
      throw error
    }

    const sessionObj = asRecord(sessionRes)
    const acpSessionId = typeof sessionObj?.sessionId === 'string' ? sessionObj.sessionId : ''
    if (!acpSessionId) {
      throw new AiRunError('not-connected', `${driver.label} did not return a session id`, {
        provider: driver.provider,
      })
    }

    await driver.onSession?.({
      client,
      sessionId: acpSessionId,
      result: sessionRes,
      config,
      meteredAccepted: deps.meteredAccepted,
    })

    const pooled: PooledPanelSession = {
      provider: driver.provider,
      key,
      signature,
      acpSessionId,
      client,
      mcp,
      rootTemp,
      removeTempDir,
      lastUserMessages: 0,
      busy: false,
      closed: false,
    }
    sessionObjRef = pooled
    return pooled
  } catch (error) {
    client?.kill()
    await mcp?.stop().catch(() => undefined)
    await removeTempDir(rootTemp).catch(() => undefined)
    throw error
  }
}

/**
 * Run one interactive basic AI panel turn on the driver's program via ACP.
 * Tool calls the program requests are executed live in the editor renderer
 * through `cb.onAcpToolCall`, and `cb.onAcpNativeDone` marks the turn complete
 * so `AgentLoop` does not launch a second brain-only round-trip.
 */
export async function streamAcpPanel(
  driver: AcpPanelDriver,
  config: AiProviderConfig,
  system: string,
  messages: AgentMessage[],
  tools: AgentToolDef[],
  cb: StreamCallbacks,
  deps: AcpPanelDeps = {},
): Promise<void> {
  if (cb.signal.aborted) return
  if (tools.length > 0 && !cb.onAcpToolCall) {
    throw new AiRunError(
      'not-connected',
      `${driver.label} runs via ACP and requires an interactive editor MCP bridge for tools`,
      { provider: driver.provider },
    )
  }

  const persistent = Boolean(cb.sessionId)
  const key = `${driver.provider}:${cb.sessionId || `ephemeral-${randomUUID()}`}`
  const signature = sessionSignatureOf(config, system, tools)
  const userCount = countUserMessages(messages)
  const idleMs = deps.idleMs ?? PANEL_IDLE_MS
  const turnTimeoutMs = deps.turnTimeoutMs ?? PANEL_TURN_TIMEOUT_MS

  let session = persistent ? sessionPool.get(key) : undefined
  const reusable =
    !!session &&
    !session.closed &&
    !session.busy &&
    session.signature === signature &&
    userCount === session.lastUserMessages + 1

  if (session && !reusable) {
    await disposeSession(session)
    session = undefined
  }

  const fresh = !session
  if (!session) {
    session = await createPanelSession(driver, key, signature, config, system, tools, deps)
    if (persistent) sessionPool.set(key, session)
  }

  if (cb.signal.aborted) {
    if (!persistent) await disposeSession(session, true)
    else armSessionIdle(session, idleMs)
    return
  }

  if (session.idleTimer) {
    clearTimeout(session.idleTimer)
    session.idleTimer = undefined
  }
  session.busy = true

  let unsafeError: AiRunError | undefined
  // the turn's own tools, and the two panel tools when some of them are reached by name
  const allowedToolNames = new Set(
    [...tools, ...offerPanelTools(tools).offered].map((tool) => tool.name),
  )
  const currentSession = session

  session.activeTurn = {
    allowedToolNames,
    seenTools: new Map(),
    onDelta: (text) => {
      if (!cb.signal.aborted && !unsafeError) cb.onDelta(text)
    },
    onReasoningDelta: (text) => {
      if (!cb.signal.aborted && !unsafeError) cb.onReasoningDelta?.(text)
    },
    onActivity: () => cb.onActivity?.(),
    onUnsafeTool: (toolName) => {
      if (unsafeError) return
      unsafeError = new AiRunError(
        'unsafe-tools',
        `${driver.label} executed unauthorized built-in tool: ${toolName}`,
        { provider: driver.provider },
      )
      void disposeSession(currentSession, true)
    },
  }

  session.mcp?.setTurn(tools, cb.onAcpToolCall)

  const onAbort = (): void => {
    currentSession.client.notify('session/cancel', { sessionId: currentSession.acpSessionId })
    void disposeSession(currentSession, true)
  }
  cb.signal.addEventListener('abort', onAbort, { once: true })

  try {
    const prompt = buildPromptBlocks(messages, fresh)
    const promptRes = await session.client.request(
      'session/prompt',
      {
        sessionId: session.acpSessionId,
        prompt,
      },
      turnTimeoutMs,
    )
    if (unsafeError) throw unsafeError
    if (cb.signal.aborted) return

    const stopReason = asRecord(promptRes)?.stopReason
    if (typeof stopReason === 'string' && stopReason) {
      cb.onStopReason?.(stopReason)
    }
    session.lastUserMessages = userCount
    cb.onAcpNativeDone?.()
  } catch (error) {
    if (unsafeError) throw unsafeError
    if (cb.signal.aborted) return
    await disposeSession(session, true)
    if (error instanceof AiRunError) throw error
    if (error instanceof AcpRpcRejection && isAcpAuthRequiredError(error.rpcError)) {
      throw new AiRunError('signed-out', `${driver.label} sign-in expired`, {
        provider: driver.provider,
      })
    }
    const msg = error instanceof Error ? error.message : String(error)
    if (/rate.?limit|quota|429|resource_exhausted/i.test(msg)) {
      throw new AiRunError('rate-limit', msg, { provider: driver.provider })
    }
    throw error
  } finally {
    cb.signal.removeEventListener('abort', onAbort)
    session.activeTurn = undefined
    session.mcp?.setTurn([], undefined)
    session.busy = false
    if (!persistent || session.closed) {
      await disposeSession(session, session.closed)
    } else {
      armSessionIdle(session, idleMs)
    }
  }
}
