/**
 * GitHub Copilot CLI (decision 0267): how this app starts it, and what it asks
 * it without a model call.
 *
 * The program has two documented interfaces the app uses: ACP (`--acp`, the
 * panel in `copilot-panel.ts`) and the JSON-RPC server behind GitHub's Copilot
 * SDK (`--headless --stdio`). ACP opens a session whether or not anyone is
 * signed in, so the sign-in, the plan's quota and the models are read from the
 * second one.
 *
 * The app never reads the program's credentials: they stay in the system
 * credential store (or with the GitHub CLI), which the program opens itself.
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { attachAcpClient } from './antigravity-acp'
import type { SubscriptionLogin } from './subscription/status'
import { setSubscriptionStatusSource } from './subscription/status'
import { subscriptionModelsOf } from './subscription/contract'
import {
  onSubscriptionLoginChange,
  onSubscriptionOffChange,
  setSubscriptionLogoutSource,
} from './subscription/launch'
import { locateSubscriptionProgram, type SubscriptionProgram } from './subscription/locate'
import { setSubscriptionModelSource } from './subscription/models'
import {
  killProcessTree,
  spawnSubscriptionProgram,
  type SubscriptionChildLike,
  type SubscriptionChildRegistry,
  type SubscriptionSpawn,
} from './subscription/process'
import { createTrackedTempDir, removeTrackedTempDir } from './subscription/temp-dirs'
import type { AiSubscriptionModel } from './types'

export const COPILOT_TEMP_PREFIX = 'genoffice-copilot-cli-'
const PROVIDER = 'copilot' as const
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024
const MODEL_CACHE_TTL_MS = 30_000
const EXIT_GRACE_MS = 600

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/**
 * `COPILOT_*` settings that say where GitHub or the network is. Every other one
 * is dropped: `COPILOT_ALLOW_ALL` would answer the permission requests itself,
 * `COPILOT_PROVIDER_*` would send the document to another paid model, and the
 * token variables would replace the login the person sees on the card.
 */
const KEPT_COPILOT_ENV = new Set([
  'COPILOT_CACHE_HOME',
  'COPILOT_GH_HOST',
  'COPILOT_PAC_EVALUATION_TIMEOUT_MS',
  'COPILOT_PROXY_KERBEROS',
  'COPILOT_PROXY_KERBEROS_SPN',
  'COPILOT_SYSTEM_PROXY',
])

/** The environment Copilot is started from, with its files in the session's own `home` */
export function copilotBaseEnv(
  home: string | undefined,
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(base)) {
    const upper = name.toUpperCase()
    if (upper === 'GH_TOKEN' || upper === 'GITHUB_TOKEN') continue
    if (upper.startsWith('COPILOT_') && !KEPT_COPILOT_ENV.has(upper)) continue
    env[name] = value
  }
  if (home) env.COPILOT_HOME = home
  return env
}

/** The panel's MCP server, as the program's own configuration file names it */
export interface CopilotMcpServer {
  name: string
  url: string
  token: string
  tools: readonly string[]
}

/** The name the program gives a tool of an MCP server */
export function copilotMcpToolName(server: string, tool: string): string {
  return `${server}-${tool}`
}

/**
 * Write the private `COPILOT_HOME` of one session: no memory (it is kept with
 * the GitHub account, which a separate home does not isolate), the instructions
 * of the panel, and the panel's MCP server with a time limit long enough for a
 * card the person answers late.
 */
export async function writeCopilotHome(
  home: string,
  options: {
    instructions?: string | undefined
    mcp?: CopilotMcpServer | undefined
    toolTimeoutMs?: number | undefined
  } = {},
): Promise<void> {
  await mkdir(home, { recursive: true })
  const { instructions, mcp } = options
  const write = (name: string, text: string): Promise<void> =>
    writeFile(join(home, name), text, { encoding: 'utf8', mode: 0o600 })
  await Promise.all([
    write('settings.json', JSON.stringify({ memory: false, autoUpdate: false })),
    instructions ? write('copilot-instructions.md', instructions) : undefined,
    mcp
      ? write(
          'mcp-config.json',
          JSON.stringify({
            mcpServers: {
              [mcp.name]: {
                type: 'http',
                url: mcp.url,
                headers: { Authorization: `Bearer ${mcp.token}` },
                tools: [...mcp.tools],
                timeout: options.toolTimeoutMs ?? 60_000,
              },
            },
          }),
        )
      : undefined,
  ])
}

/** A model id as it goes on the command line: an identifier, never text */
const MODEL_ID = /^[a-z0-9][a-z0-9._:/-]{0,127}$/i

/**
 * Fixed arguments of `copilot --acp`. Only the listed tools exist for the model:
 * the program's own file, shell and web tools are left out, not just refused.
 * `--allow-all` and its variants are never passed.
 */
export function copilotAcpLaunchArgs(options: {
  model?: string | undefined
  effort?: string | undefined
  /** names as the program spells them (`copilotMcpToolName`) */
  tools?: readonly string[] | undefined
}): string[] {
  const model = options.model?.trim()
  return [
    '--acp',
    '--stdio',
    '--no-auto-update',
    '--log-level',
    'none',
    '--disable-builtin-mcps',
    '--disable-client-telemetry',
    '--sync-session=off',
    '--no-ask-user',
    ...(model && MODEL_ID.test(model) ? ['--model', model] : []),
    ...(options.effort ? ['--reasoning-effort', options.effort] : []),
    // takes every argument after it; a name no tool has leaves the model without any
    '--available-tools',
    ...(options.tools?.length ? options.tools : ['no-tools']),
  ]
}

// ── The SDK server: sign-in, quota and models, without a model call ──

export interface CopilotCliDeps {
  spawn?: SubscriptionSpawn | undefined
  killTree?: ((child: SubscriptionChildLike) => void) | undefined
  registry?: SubscriptionChildRegistry | null | undefined
  baseEnv?: NodeJS.ProcessEnv | undefined
}

/** Splits a stream into the `Content-Length` framed messages of the SDK server */
export function createFramedReader(onMessage: (message: unknown) => void): (chunk: Buffer) => void {
  let buffer = Buffer.alloc(0)
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const head = buffer.indexOf('\r\n\r\n')
      if (head < 0) {
        if (buffer.length > MAX_MESSAGE_BYTES) throw new Error('Copilot answered without a header')
        return
      }
      const length = Number(
        /content-length:\s*(\d+)/i.exec(buffer.toString('latin1', 0, head))?.[1],
      )
      if (!Number.isInteger(length) || length > MAX_MESSAGE_BYTES) {
        throw new Error('Copilot answered with an unusable message length')
      }
      const start = head + 4
      if (buffer.length < start + length) return
      const body = buffer.toString('utf8', start, start + length)
      buffer = buffer.subarray(start + length)
      onMessage(JSON.parse(body))
    }
  }
}

type CopilotAsk = (method: string) => Promise<unknown>

/** Run `use` against the program's SDK server in a private folder; the program ends with it */
async function withCopilotServer<T>(
  program: SubscriptionProgram,
  options: { signal?: AbortSignal | undefined; timeoutMs: number },
  use: (ask: CopilotAsk) => Promise<T>,
  deps: CopilotCliDeps,
): Promise<T> {
  options.signal?.throwIfAborted()
  const root = await createTrackedTempDir(COPILOT_TEMP_PREFIX)
  const home = join(root, 'home')
  let child: ChildProcessWithoutNullStreams | undefined
  let stop: ((error: Error) => void) | undefined
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = reject
  })
  stopped.catch(() => undefined)
  const timer = setTimeout(
    () => stop?.(new Error('Copilot did not answer in time')),
    options.timeoutMs,
  )
  const onAbort = (): void => stop?.(new Error('The Copilot check was cancelled'))
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await writeCopilotHome(home)
    child = spawnSubscriptionProgram(
      program,
      ['--headless', '--no-auto-update', '--log-level', 'none', '--stdio'],
      {
        cwd: home,
        baseEnv: copilotBaseEnv(home, deps.baseEnv),
        spawn: deps.spawn,
        registry: deps.registry,
      },
    ) as ChildProcessWithoutNullStreams
    const running = child
    const pending = new Map<number, (message: Record<string, unknown>) => void>()
    const read = createFramedReader((raw) => {
      const message = asRecord(raw)
      if (!message || message.method !== undefined || typeof message.id !== 'number') return
      pending.get(message.id)?.(message)
      pending.delete(message.id)
    })
    running.stdout.on('data', (chunk: Buffer) => {
      try {
        read(chunk)
      } catch (error) {
        stop?.(error instanceof Error ? error : new Error(String(error)))
      }
    })
    running.stderr.on('data', () => undefined)
    running.stdin.on('error', () => undefined)
    running.once('error', (error) => stop?.(error))
    running.once('close', () => stop?.(new Error('Copilot ended before it answered')))
    let nextId = 0
    const ask: CopilotAsk = (method) => {
      const id = ++nextId
      const body = JSON.stringify({ jsonrpc: '2.0', id, method, params: {} })
      const answer = new Promise<unknown>((resolve, reject) => {
        pending.set(id, (message) =>
          message.error === undefined
            ? resolve(message.result)
            : reject(new Error(`Copilot refused ${method}`)),
        )
      })
      running.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
      return Promise.race([answer, stopped])
    }
    return await use(ask)
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
    if (child) await endProgram(child, deps.killTree)
    await removeTrackedTempDir(root).catch(() => undefined)
  }
}

/** Close the program's input and wait for it; a program still there after the grace is killed */
async function endProgram(
  child: ChildProcessWithoutNullStreams,
  killTree: CopilotCliDeps['killTree'],
): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()))
  child.stdin.end()
  const timer = setTimeout(
    () => (killTree ? killTree(child) : killProcessTree(child, { force: true })),
    EXIT_GRACE_MS,
  )
  const givenUp = setTimeout(() => child.emit('close'), EXIT_GRACE_MS * 5)
  await closed
  clearTimeout(timer)
  clearTimeout(givenUp)
}

/**
 * The login behind `account.getQuota`. A plan that goes on past its allowance
 * for money (the person set a budget at GitHub) is a metered login, which runs
 * only after the person accepted that here. A quota that cannot be read is
 * `unknown`, never assumed to be free of charges.
 */
export function parseCopilotLogin(auth: unknown, quota: unknown): SubscriptionLogin {
  if (asRecord(auth)?.isAuthenticated !== true) return { signedIn: false }
  const snapshots = Object.values(asRecord(asRecord(quota)?.quotaSnapshots) ?? {})
    .map(asRecord)
    .filter((entry) => entry !== undefined)
  if (snapshots.length === 0) {
    return { signedIn: true, loginMethod: 'unknown', loginKind: 'unknown' }
  }
  return snapshots.some((entry) => entry.overageAllowedWithExhaustedQuota !== false)
    ? { signedIn: true, loginMethod: 'metered', loginKind: 'copilot-overage' }
    : { signedIn: true, loginMethod: 'subscription', loginKind: 'copilot-plan' }
}

/** `models.list`, less what the account may not use. Free plans list none: the program chooses */
export function parseCopilotModels(result: unknown): AiSubscriptionModel[] | undefined {
  const models = asRecord(result)?.models
  if (!Array.isArray(models)) return undefined
  return subscriptionModelsOf(
    models
      .map(asRecord)
      .filter((model) => model !== undefined)
      .filter((model) => typeof model.id === 'string' && MODEL_ID.test(model.id))
      .filter((model) => (asRecord(model.policy)?.state ?? 'enabled') === 'enabled')
      .map((model) => ({
        id: model.id,
        label: model.name,
        efforts: model.supportedReasoningEfforts,
        defaultEffort: model.defaultReasoningEffort,
      })),
  )
}

let cachedModels: { entry: string; models: AiSubscriptionModel[] | undefined; at: number } | null =
  null

function clearCopilotModelCache(): void {
  cachedModels = null
}

onSubscriptionLoginChange((provider) => {
  if (provider === PROVIDER) clearCopilotModelCache()
})
onSubscriptionOffChange((change) => {
  if (change.provider === PROVIDER) clearCopilotModelCache()
})

/** Sign-in, kind of plan and models, in one start of the program. Null when it could not be asked */
export async function probeCopilot(
  program: SubscriptionProgram,
  options: { signal?: AbortSignal | undefined; timeoutMs?: number | undefined } = {},
  deps: CopilotCliDeps = {},
): Promise<{ login: SubscriptionLogin; models?: AiSubscriptionModel[] | undefined } | null> {
  try {
    return await withCopilotServer(
      program,
      { signal: options.signal, timeoutMs: options.timeoutMs ?? 20_000 },
      async (ask) => {
        const auth = await ask('auth.getStatus')
        if (asRecord(auth)?.isAuthenticated !== true) {
          clearCopilotModelCache()
          return { login: parseCopilotLogin(auth, undefined) }
        }
        const [quota, listed] = await Promise.all([
          ask('account.getQuota').catch(() => undefined),
          ask('models.list').catch(() => undefined),
        ])
        const models = parseCopilotModels(listed)
        cachedModels = { entry: program.entry, models, at: Date.now() }
        return { login: parseCopilotLogin(auth, quota), ...(models ? { models } : {}) }
      },
      deps,
    )
  } catch {
    return null
  }
}

/** Sign out through ACP `logout`, which the program answers for its own login only */
export async function logoutCopilot(
  program: SubscriptionProgram,
  options: { timeoutMs?: number | undefined } = {},
  deps: CopilotCliDeps = {},
): Promise<boolean> {
  const timeoutMs = options.timeoutMs ?? 20_000
  const root = await createTrackedTempDir(COPILOT_TEMP_PREFIX)
  try {
    // no home of its own here: the program has to clear the login it keeps in its real one
    const child = spawnSubscriptionProgram(program, copilotAcpLaunchArgs({}), {
      cwd: root,
      baseEnv: copilotBaseEnv(undefined, deps.baseEnv),
      spawn: deps.spawn,
      registry: deps.registry,
    }) as ChildProcessWithoutNullStreams
    const client = attachAcpClient(child, {}, { killTree: deps.killTree, label: 'GitHub Copilot' })
    try {
      await client.request('initialize', { protocolVersion: 1, clientCapabilities: {} }, timeoutMs)
      await client.request('logout', {}, timeoutMs)
      clearCopilotModelCache()
      return true
    } finally {
      await client.close().catch(() => undefined)
    }
  } catch {
    return false
  } finally {
    await removeTrackedTempDir(root).catch(() => undefined)
  }
}

setSubscriptionStatusSource(PROVIDER, async ({ program, signal, timeoutMs }) => {
  const result = await probeCopilot(program, { signal, timeoutMs })
  return result ? result.login : null
})

setSubscriptionLogoutSource(PROVIDER, ({ program, timeoutMs, baseEnv, spawn }) =>
  logoutCopilot(program, { timeoutMs }, { baseEnv, spawn }),
)

setSubscriptionModelSource(PROVIDER, async ({ configuredPath, signal }) => {
  const program = await locateSubscriptionProgram(PROVIDER, { configuredPath })
  if (!program) return undefined
  if (cachedModels?.entry === program.entry && Date.now() - cachedModels.at < MODEL_CACHE_TTL_MS) {
    return cachedModels.models
  }
  return (await probeCopilot(program, { signal }))?.models
})
