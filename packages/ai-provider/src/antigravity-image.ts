/**
 * Image generation through the Google Antigravity subscription. Entry point
 * `@genoffice/ai-provider/antigravity-image` (decision 0248).
 *
 * One picture is one disposable session of the unmodified `agy acp`, run as a
 * tool of this app with an agent definition whose only tool is the program's
 * own `generate_image`. It is locked like a panel session (decision 0170): an
 * empty working folder, a private `--gemini-dir` without the person's settings,
 * hooks and MCP servers, the sandbox, no AI credits, and a run that used any
 * other tool is ended and thrown away. Only a plan login runs; a login billed
 * by usage never makes pictures, accepted or not.
 *
 * The program saves the picture in the session's private folder and names no
 * path over ACP, so the app reads it there and deletes the folder. No login
 * file is read. Who may call this is the router's business: a person asking in
 * an editor, never the automatic-call path (decision 0192).
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PRODUCT_NAME } from '@genoffice/i18n'
import { antigravitySessionSettings } from './agent-session/antigravity'
import {
  ANTIGRAVITY_TEMP_PREFIX,
  AcpRpcRejection,
  antigravityAcpLaunchArgs,
  attachAcpClient,
  isAcpAuthRequiredError,
  parseAntigravityModels,
  parseAntigravityTier,
  type AcpClient,
} from './antigravity-acp'
import { selectOptionId, type AntigravityPanelDeps } from './antigravity-panel'
import {
  CODEX_IMAGE_MAX_BYTES,
  CODEX_IMAGE_TIMEOUT_MS,
  codexImageSnippet,
  sniffImageMime,
  type CodexImageReference,
} from './codex-image-parts'
import { AiRunError } from './run-error'
import { onSubscriptionLoginChange, onSubscriptionOffChange } from './subscription/launch'
import { resolveSubscriptionProgram } from './subscription/locate'
import { spawnSubscriptionProgram } from './subscription/process'
import { createTrackedTempDir, removeTrackedTempDir } from './subscription/temp-dirs'

const PROVIDER = 'antigravity' as const
const IMAGE_TOOL = 'generate_image'
const IMAGE_AGENT_NAME = 'ieumoffice-image'
const REQUEST_TIMEOUT_MS = 30_000
/** where the program keeps the files of its conversations, under the session's `--gemini-dir` */
const CONVERSATIONS_DIR = ['antigravity-cli', 'brain'] as const

const IMAGE_AGENT_DEFINITION = `---
name: ${IMAGE_AGENT_NAME}
description: Makes one picture for the person using the app.
mainAgent: true
subagent: false
inheritMcp: false
tools: [${IMAGE_TOOL}]
---

# Role

You make pictures for ${PRODUCT_NAME}. From the person's request, make exactly one picture with ${IMAGE_TOOL}, called once. Hand the request on as it was written, in its own language and with any text that must appear in the picture unchanged, together with the picture settings. Attached pictures are the ones to edit or follow. Use no other tool. When the picture is made, reply with one word. When it cannot be made, say why in one sentence.
`

export interface AntigravityImageCall {
  /** the prompt as the tool received it */
  prompt: string
  /** 1:1 | 4:3 | 16:9 | 9:16 | 3:4 | 2:3 | 3:2 | auto */
  aspectRatio?: string | undefined
  /** the caller needs real alpha; a picture without an alpha channel is then refused */
  transparent?: boolean | undefined
  /** pictures to edit or follow, sent with the request */
  references?: readonly CodexImageReference[] | undefined
  /** the Antigravity model of the settings (`providers.antigravity.model`); empty runs the program's default */
  configuredModel?: string | undefined
  /** the program of the settings; empty finds the installed one */
  cliPath?: string | undefined
  /** Antigravity is turned off in this app (decision 0114), as the caller's settings say */
  off?: boolean | undefined
  /** the caller cancels (the person stopped, the window closed) */
  signal?: AbortSignal | undefined
  /** defaults to the time one Codex picture gets */
  timeoutMs?: number | undefined
  maxBytes?: number | undefined
}

/** How a call ended, short of a thrown `AiRunError` or a cancel (`AbortError`) */
export type AntigravityImageOutcome =
  | { kind: 'image'; bytes: Uint8Array; mime: string }
  | { kind: 'unavailable'; reason: 'not-subscription' | 'off'; message: string }
  /** Antigravity ran and made no usable picture */
  | { kind: 'refused'; message: string }

export type AntigravityImageDeps = Pick<
  AntigravityPanelDeps,
  'locate' | 'spawn' | 'killTree' | 'registry' | 'baseEnv' | 'createTempDir' | 'removeTempDir'
>

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function cancelledError(): Error {
  const error = new Error('The picture request was cancelled')
  error.name = 'AbortError'
  return error
}

const USED_UP = /rate.?limit|quota|\b429\b|resource.?exhausted/i

function limitError(detail: string): AiRunError {
  return new AiRunError(
    'rate-limit',
    `The Antigravity usage limit for pictures is used up${detail ? `: ${codexImageSnippet(detail)}` : ''}`,
    { provider: PROVIDER },
  )
}

/** The text of the turn: the prompt unchanged, then the settings of the picture */
export function antigravityImagePrompt(call: AntigravityImageCall): string {
  const settings: string[] = []
  const ratio = call.aspectRatio?.trim()
  if (ratio && ratio !== 'auto') settings.push(`- aspect ratio: ${ratio}`)
  if (call.transparent) {
    settings.push('- background: transparent (a real alpha channel, no backdrop, no checkerboard)')
  }
  return settings.length > 0
    ? [call.prompt, '', 'Picture settings:', ...settings].join('\n')
    : call.prompt
}

/** The PNG header says the picture has an alpha channel (color type 4 or 6) */
function pngHasAlpha(bytes: Uint8Array): boolean {
  return sniffImageMime(bytes) === 'image/png' && (bytes[25] === 4 || bytes[25] === 6)
}

type SavedPicture = { bytes: Uint8Array; mime: string } | { oversize: true }

/**
 * The picture the program saved in the session's private folder: the first file
 * of a conversation folder that is a picture. Folders whose name starts with a
 * dot hold the program's own records and the pictures the request attached.
 */
async function savedPicture(
  geminiDir: string,
  maxBytes: number,
): Promise<SavedPicture | undefined> {
  const root = join(geminiDir, ...CONVERSATIONS_DIR)
  const conversations = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const conversation of conversations) {
    if (!conversation.isDirectory()) continue
    const folder = join(root, conversation.name)
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile() || !/\.(png|jpe?g|webp)$/i.test(entry.name)) continue
      const path = join(folder, entry.name)
      if ((await lstat(path)).size > maxBytes) return { oversize: true }
      const bytes = new Uint8Array(await readFile(path))
      const mime = sniffImageMime(bytes)
      if (mime) return { bytes, mime }
    }
  }
  return undefined
}

/** pictures being made, so turning Antigravity off or signing out ends them with their session */
const running = new Set<AbortController>()

function endRunning(): void {
  for (const controller of running) controller.abort()
}

onSubscriptionLoginChange((provider) => {
  if (provider === PROVIDER) endRunning()
})

onSubscriptionOffChange((change) => {
  if (change.provider === PROVIDER) endRunning()
})

/** The configured model, or the program's default, at the lowest level it takes: it only calls the tool */
async function setImageModel(
  client: AcpClient,
  sessionId: string,
  sessionRes: unknown,
  configured: string,
): Promise<void> {
  const listed = parseAntigravityModels(sessionRes)
  const wanted = listed?.find((model) => model.id === configured)
  const set = (configId: string, value: string) =>
    client
      .request('session/set_config_option', { sessionId, configId, value }, REQUEST_TIMEOUT_MS)
      .catch(() => undefined)
  if (wanted) await set('model', wanted.id)
  const effort = (wanted ?? listed?.find((model) => model.isDefault))?.efforts?.[0]
  if (effort) await set('thought_level', effort)
}

/** What the notifications of one picture said, as far as the outcome needs it */
interface ImageRun {
  said: string
  toolFailure: string
  unsafe: AiRunError | undefined
  /** settles when the image tool finished its first picture */
  made: Promise<void>
}

/** The ACP client of one picture: only the image tool may run, and any other one ends the program */
function attachImageClient(
  child: ChildProcessWithoutNullStreams,
  killTree: AntigravityImageDeps['killTree'],
): { client: AcpClient; run: ImageRun } {
  let madeOne: () => void = () => undefined
  const run: ImageRun = {
    said: '',
    toolFailure: '',
    unsafe: undefined,
    made: new Promise((resolve) => {
      madeOne = resolve
    }),
  }
  const toolNames = new Map<string, string>()
  const client: AcpClient = attachAcpClient(
    child,
    {
      onRequest(id, method, params) {
        if (method !== 'session/request_permission') {
          client.respondError(id, -32601, 'Unsupported client method')
          return
        }
        const request = asRecord(params)
        const name = asRecord(request?.toolCall)?.name
        client.respond(id, { outcome: selectOptionId(request?.options, name === IMAGE_TOOL) })
      },
      onNotification(method, params) {
        const update = asRecord(asRecord(params)?.update)
        if (method !== 'session/update' || !update) return
        const kind = update.sessionUpdate
        if (kind === 'agent_message_chunk') {
          const text = asRecord(update.content)?.text
          if (typeof text === 'string') run.said += text
          return
        }
        if (kind !== 'tool_call' && kind !== 'tool_call_update') return
        const id = String(update.toolCallId ?? '')
        const given = update.name ?? update.title
        if (typeof given === 'string' && given) toolNames.set(id, given)
        const name = toolNames.get(id)
        if (name === IMAGE_TOOL) {
          if (update.status === 'completed') madeOne()
          if (update.status === 'failed') run.toolFailure = JSON.stringify(update.content ?? '')
        } else if (name && update.status === 'completed') {
          run.unsafe = new AiRunError(
            'unsafe-tools',
            `Antigravity used a tool other than ${IMAGE_TOOL}: ${name}`,
            { provider: PROVIDER },
          )
          client.kill()
        }
      },
    },
    { killTree },
  )
  return { client, run }
}

/** The outcome of a picture found (or not) after the turn */
function outcomeOf(
  picture: SavedPicture | undefined,
  call: AntigravityImageCall,
  run: ImageRun,
  maxBytes: number,
): AntigravityImageOutcome {
  if (!picture) {
    if (USED_UP.test(run.toolFailure || run.said)) throw limitError(run.said)
    const text = codexImageSnippet(run.said || run.toolFailure)
    return {
      kind: 'refused',
      message: `Antigravity did not make a picture.${text ? ` Antigravity said: ${text}` : ''}`,
    }
  }
  if ('oversize' in picture) {
    return {
      kind: 'refused',
      message: `The picture Antigravity made is larger than ${Math.round(maxBytes / (1024 * 1024))} MB, so it was not taken.`,
    }
  }
  if (call.transparent && !pngHasAlpha(picture.bytes)) {
    return {
      kind: 'refused',
      message:
        'Antigravity did not make the picture with a transparent background, so it was not inserted. Ask again without transparency, or use an image provider key that makes transparent pictures.',
    }
  }
  return { kind: 'image', ...picture }
}

async function runImageSession(
  call: AntigravityImageCall,
  signal: AbortSignal,
  deps: AntigravityImageDeps,
): Promise<AntigravityImageOutcome> {
  const configuredPath = call.cliPath?.trim() || undefined
  const program = await (deps.locate
    ? deps.locate({ configuredPath })
    : resolveSubscriptionProgram(PROVIDER, { configuredPath }))
  if (signal.aborted) throw cancelledError()

  const rootTemp = await (deps.createTempDir
    ? deps.createTempDir()
    : createTrackedTempDir(ANTIGRAVITY_TEMP_PREFIX))
  const workDir = join(rootTemp, 'work')
  const geminiDir = join(rootTemp, 'gemini')
  const cliDir = join(geminiDir, 'antigravity-cli')
  const agentDir = join(geminiDir, 'config', 'agents', IMAGE_AGENT_NAME)
  let client: AcpClient | undefined
  let run: ImageRun | undefined
  const onAbort = (): void => client?.kill()

  try {
    await Promise.all([workDir, cliDir, agentDir].map((dir) => mkdir(dir, { recursive: true })))
    await Promise.all([
      writeFile(join(cliDir, 'settings.json'), JSON.stringify(antigravitySessionSettings())),
      writeFile(join(agentDir, 'agent.md'), IMAGE_AGENT_DEFINITION),
    ])
    if (signal.aborted) throw cancelledError()
    const child = spawnSubscriptionProgram(
      program,
      antigravityAcpLaunchArgs({
        geminiDir,
        agent: IMAGE_AGENT_NAME,
        processPerSession: true,
        sandbox: true,
      }),
      {
        cwd: workDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        baseEnv: deps.baseEnv,
        spawn: deps.spawn,
        registry: deps.registry,
      },
    ) as ChildProcessWithoutNullStreams
    ;({ client, run } = attachImageClient(child, deps.killTree))
    signal.addEventListener('abort', onAbort, { once: true })

    await client.request(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: PRODUCT_NAME.toLowerCase(), version: '1.0.0' },
      },
      REQUEST_TIMEOUT_MS,
    )
    const sessionRes = await client.request(
      'session/new',
      { cwd: workDir, mcpServers: [] },
      REQUEST_TIMEOUT_MS,
    )
    const session = asRecord(sessionRes)
    const sessionId = typeof session?.sessionId === 'string' ? session.sessionId : ''
    if (!sessionId) {
      throw new AiRunError('not-connected', 'Antigravity ACP did not return a session id', {
        provider: PROVIDER,
      })
    }
    const login = parseAntigravityTier(session?._meta)
    if (!login.signedIn || login.loginMethod !== 'subscription') {
      return {
        kind: 'unavailable',
        reason: 'not-subscription',
        message:
          'Antigravity is not signed in with a Google AI plan the app knows, and pictures are made through Antigravity only on such a plan.',
      }
    }
    await setImageModel(client, sessionId, sessionRes, call.configuredModel?.trim() ?? '')

    const turn = client.request(
      'session/prompt',
      {
        sessionId,
        prompt: [
          { type: 'text', text: antigravityImagePrompt(call) },
          ...(call.references ?? []).map((reference) => ({
            type: 'image',
            mimeType: reference.mime,
            data: Buffer.from(reference.bytes).toString('base64'),
          })),
        ],
      },
      call.timeoutMs ?? CODEX_IMAGE_TIMEOUT_MS,
    )
    // what the program would do after the first picture is not waited for: it only costs allowance
    turn.catch(() => undefined)
    await Promise.race([turn, run.made])

    const maxBytes = call.maxBytes ?? CODEX_IMAGE_MAX_BYTES
    let picture = await savedPicture(geminiDir, maxBytes)
    if (!picture) {
      await turn
      picture = await savedPicture(geminiDir, maxBytes)
    }
    if (run.unsafe) throw run.unsafe
    if (signal.aborted) throw cancelledError()
    return outcomeOf(picture, call, run, maxBytes)
  } catch (error) {
    if (run?.unsafe) throw run.unsafe
    if (signal.aborted) throw cancelledError()
    if (error instanceof AcpRpcRejection) {
      if (isAcpAuthRequiredError(error.rpcError)) {
        throw new AiRunError('signed-out', 'Antigravity CLI is not signed in', {
          provider: PROVIDER,
        })
      }
      if (USED_UP.test(error.message)) throw limitError(error.message)
    }
    throw error
  } finally {
    signal.removeEventListener('abort', onAbort)
    client?.kill()
    await (deps.removeTempDir ?? removeTrackedTempDir)(rootTemp).catch(() => undefined)
  }
}

/**
 * Make one picture through the Antigravity subscription. Throws `AiRunError`
 * for rate-limit, not-installed, signed-out, unsafe-tools and timeout, and an
 * `AbortError` when the caller cancels or Antigravity is turned off meanwhile.
 */
export async function generateAntigravityImage(
  call: AntigravityImageCall,
  deps: AntigravityImageDeps = {},
): Promise<AntigravityImageOutcome> {
  if (call.off) {
    return {
      kind: 'unavailable',
      reason: 'off',
      message: 'Antigravity is turned off in this app.',
    }
  }
  if (call.signal?.aborted) throw cancelledError()
  const controller = new AbortController()
  const onCancel = (): void => controller.abort()
  call.signal?.addEventListener('abort', onCancel, { once: true })
  running.add(controller)
  const timeoutMs = call.timeoutMs ?? CODEX_IMAGE_TIMEOUT_MS
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  timer.unref?.()
  try {
    return await runImageSession(call, controller.signal, deps)
  } catch (error) {
    if (timedOut && !call.signal?.aborted) {
      throw new AiRunError(
        'timeout',
        `Antigravity did not finish the picture within ${Math.round(timeoutMs / 1000)} seconds`,
        { provider: PROVIDER },
      )
    }
    throw error
  } finally {
    clearTimeout(timer)
    running.delete(controller)
    call.signal?.removeEventListener('abort', onCancel)
  }
}
