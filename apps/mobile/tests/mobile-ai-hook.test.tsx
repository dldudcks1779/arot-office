import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  preloadMobileKeyProviderProtocols,
  type MobileAiNetEvent,
} from '@genoffice/mobile-bridge/ai-bridge'
import {
  createMobileClient,
  type MobileAiSettingsSnapshot,
  type MobileAppPrefs,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { EditorAiRequest, EditorKind } from '../src/renderer/editors/editorKind'
import { MobileApp } from '../src/renderer/App'
import { pressNewDocument } from './helpers/homeEntry'

// Pins the AI run App hands its documents (moved into useMobileAi for track T7):
// the AI-off gate, a kind without createAiRun, a failed preparation, the reset on a
// document change and the run that goes on while another app is in front.
// Every stream here is a scripted mock; no provider or key is ever called.
// The free OpenRouter key runs on PC's protocol code over the sealed relay (track T7
// AI-T3), so the mock answers the relay commands with an OpenAI-style SSE body.

type AiRunMode = 'normal' | 'absent' | 'throw' | 'laid-out'

const aiRun = vi.hoisted(() => ({
  mode: 'normal' as AiRunMode,
  requests: [] as (EditorAiRequest | undefined)[],
}))

vi.mock('../src/renderer/editors/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/editors/registry')>()
  const wrap = (kind: EditorKind): EditorKind => ({
    ...kind,
    async open(request) {
      const opened = await kind.open(request)
      return {
        ...opened,
        start(host) {
          const doc = opened.start(host)
          if (aiRun.mode === 'absent') return { ...doc, createAiRun: undefined }
          if (aiRun.mode === 'throw') {
            return {
              ...doc,
              createAiRun: async () => {
                throw new Error('tools not ready')
              },
            }
          }
          if (aiRun.mode === 'laid-out') {
            return {
              ...doc,
              createAiRun: async (ctx) => {
                aiRun.requests.push(ctx.request)
                const run = await doc.createAiRun!(ctx)
                return {
                  ...run,
                  layOut: (composed) => ({
                    ...composed,
                    tools: composed.tools.filter((tool) => tool.name === 'ask_questions'),
                    systemPrompt: 'the rules of this request',
                  }),
                  systemSuffix: () => ' and the reply language',
                }
              },
            }
          }
          return doc
        },
      }
    },
  })
  return {
    ...actual,
    findEditorKind: (format: Parameters<typeof actual.findEditorKind>[0]) => {
      const kind = actual.findEditorKind(format)
      return kind ? wrap(kind) : null
    },
  }
})

type StreamScript = 'reply' | 'hang' | 'on-release'

function makeTransport(options: { aiEnabled: boolean; stream: StreamScript }) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  let prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: options.aiEnabled,
  }
  // An explicitly chosen free OpenRouter key: the send gate lets the run through.
  const aiSettings: MobileAiSettingsSnapshot = {
    selectedProvider: 'openrouter',
    modelByProvider: { openrouter: 'meta-llama/llama-3.3-70b-instruct:free' },
    configuredProviders: {
      openrouter: {
        hasKey: true,
        freeOnly: true,
        models: ['meta-llama/llama-3.3-70b-instruct:free'],
      },
    },
    chatgptVisible: false,
    subscriptionNoticeVersion: 0,
  }
  let untitled = 0
  // replies waiting for release() ('on-release')
  const held: Array<() => void> = []
  let relayListener: ((event: MobileAiNetEvent) => void) | null = null

  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      switch (command) {
        case 'mobile_get_app_prefs':
          return prefs as T
        case 'mobile_set_app_prefs':
          prefs = { ...prefs, ...(args as Partial<MobileAppPrefs>) }
          return prefs as T
        case 'mobile_get_ai_settings':
        case 'mobile_set_ai_settings':
          return aiSettings as T
        case 'mobile_chatgpt_status':
          return { state: 'hidden' } as T
        case 'mobile_list_recent_docs':
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
          return [] as T
        case 'mobile_consume_pending_open_intent':
          return null as T
        case 'mobile_create_untitled_session':
          untitled += 1
          return {
            sessionId: `untitled-${untitled}`,
            docKey: `untitled-key-${untitled}`,
            name: 'Untitled.md',
            ext: 'md',
            format: 'md',
            writable: false,
            ephemeral: false,
          } as T
        case 'mobile_ai_relay_start': {
          const requestId = String((args as { requestId: string }).requestId)
          if (options.stream !== 'hang') {
            const body =
              'data: {"choices":[{"delta":{"content":"Mock reply"},"finish_reason":"stop"}]}\n\n' +
              'data: [DONE]\n\n'
            const answer = () => {
              const send = (seq: number, event: Record<string, unknown>) =>
                relayListener?.({ requestId, seq, ...event } as MobileAiNetEvent)
              send(0, {
                type: 'head',
                status: 200,
                headers: [['content-type', 'text/event-stream']],
              })
              send(1, { type: 'chunk', dataBase64: Buffer.from(body).toString('base64') })
              send(2, { type: 'end' })
            }
            if (options.stream === 'reply') queueMicrotask(answer)
            else held.push(answer)
          }
          return { ok: true } as T
        }
        default:
          return { ok: true } as T
      }
    },
    async listen<T>(event: string, handler: (payload: T) => void) {
      if (event !== 'mobile:ai-relay-event') return () => {}
      relayListener = handler as (event: MobileAiNetEvent) => void
      return () => {
        relayListener = null
      }
    },
  }
  const release = () => held.splice(0).forEach((answer) => answer())
  return { client: createMobileClient(transport), calls, release }
}

const containers: HTMLElement[] = []
const roots: Root[] = []
const originalWidth = window.innerWidth

beforeAll(async () => {
  // the PC protocol code loads on the first key-provider turn; warm it so the
  // short settle waits below measure the run, not a cold module load
  await preloadMobileKeyProviderProtocols()
}, 60_000)

beforeEach(() => {
  aiRun.mode = 'normal'
  aiRun.requests = []
  // phone layout: the AI opens in a sheet from the quick toolbar
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(() => {
  // unmount first: a root left mounted keeps React work scheduled after the test environment is gone
  while (roots.length > 0) {
    const root = roots.pop()
    act(() => root?.unmount())
  }
  while (containers.length > 0) containers.pop()?.remove()
  Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true })
  Reflect.deleteProperty(document, 'visibilityState')
})

const settle = () => new Promise((r) => setTimeout(r, 30))

async function renderApp(client: ReturnType<typeof createMobileClient>): Promise<HTMLElement> {
  const div = document.createElement('div')
  document.body.appendChild(div)
  containers.push(div)
  const root = createRoot(div)
  roots.push(root)
  await act(async () => {
    root.render(<MobileApp client={client} />)
    await settle()
  })
  return div
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
    await settle()
  })
}

async function newMarkdown(div: HTMLElement) {
  await pressNewDocument(div, 'md', click)
  expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
}

async function sendPrompt(div: HTMLElement, prompt: string) {
  await click(div.querySelector('[data-testid="phone-ai-open-btn"]'))
  await typeAndSubmit(div, prompt)
}

async function typeAndSubmit(div: HTMLElement, prompt: string) {
  const input = div.querySelector<HTMLTextAreaElement>('.mobile-ai-composer-input')
  expect(input).not.toBeNull()
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, prompt)
    input!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    input!.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await settle()
  })
}

const streamStarts = (calls: Array<{ command: string }>) =>
  calls.filter((c) => c.command === 'mobile_ai_relay_start').length

describe('the mobile AI run', () => {
  it('keeps every AI entry point hidden and sends nothing while AI is off', async () => {
    const { client, calls } = makeTransport({ aiEnabled: false, stream: 'reply' })
    const div = await renderApp(client)
    await newMarkdown(div)
    expect(div.querySelector('[data-testid="phone-ai-open-btn"]')).toBeNull()
    expect(div.querySelector('[data-testid="phone-view-ai-btn"]')).toBeNull()
    expect(div.querySelector('[data-testid="mobile-ai-panel"]')).toBeNull()
    expect(streamStarts(calls)).toBe(0)
  })

  it('answers through the mock stream and clears the conversation on the next document', async () => {
    const { client, calls } = makeTransport({ aiEnabled: true, stream: 'reply' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'Summarize this')
    expect(streamStarts(calls)).toBe(1)
    const list = div.querySelector('[data-testid="ai-message-list"]')!
    expect(list.textContent).toContain('Summarize this')
    expect(list.textContent).toContain('Mock reply')

    await click(div.querySelector('[data-testid="editor-back-btn"]'))
    await newMarkdown(div)
    await click(div.querySelector('[data-testid="phone-ai-open-btn"]'))
    const fresh = div.querySelector('[data-testid="ai-message-list"]')!
    expect(fresh.textContent).not.toContain('Summarize this')
    expect(fresh.textContent).not.toContain('Mock reply')
  })

  it('does not start a stream for a document without createAiRun', async () => {
    aiRun.mode = 'absent'
    const { client, calls } = makeTransport({ aiEnabled: true, stream: 'reply' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'Summarize this')
    expect(streamStarts(calls)).toBe(0)
    expect(div.querySelector('[data-testid="ai-message-list"]')!.textContent).not.toContain(
      'Summarize this',
    )
    expect(div.querySelector('[data-testid="ai-recovery-error"]')).toBeNull()
  })

  it('shows the connection-error notice when the document fails to prepare its tools', async () => {
    aiRun.mode = 'throw'
    const { client, calls } = makeTransport({ aiEnabled: true, stream: 'reply' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'Summarize this')
    expect(streamStarts(calls)).toBe(0)
    expect(div.querySelector('[data-testid="ai-recovery-error"]')).not.toBeNull()
    expect(div.querySelector('[data-testid="ai-message-list"]')!.textContent).toContain(
      'Summarize this',
    )
    // not streaming any more: the send button is back in place of stop
    expect(div.querySelector('.mobile-ai-composer button[type="submit"]')).not.toBeNull()
  })

  const leaveApp = (away: boolean) =>
    act(async () => {
      Object.defineProperty(document, 'visibilityState', {
        value: away ? 'hidden' : 'visible',
        configurable: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
    })

  it('goes on while another app is in front, and the reply is there on the way back', async () => {
    const { client, calls, release } = makeTransport({ aiEnabled: true, stream: 'on-release' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'Summarize this')
    expect(streamStarts(calls)).toBe(1)

    await leaveApp(true)
    expect(calls.some((c) => c.command === 'mobile_ai_relay_cancel')).toBe(false)
    await act(async () => {
      release()
      await settle()
    })
    await leaveApp(false)
    expect(div.querySelector('[data-testid="ai-message-list"]')!.textContent).toContain(
      'Mock reply',
    )
  })

  it('starts no waiting message while another app is in front', async () => {
    const { client, calls, release } = makeTransport({ aiEnabled: true, stream: 'on-release' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'first')
    await typeAndSubmit(div, 'second')
    await leaveApp(true)
    await act(async () => {
      release()
      await settle()
    })
    expect(streamStarts(calls)).toBe(1)
    await leaveApp(false)
    expect(streamStarts(calls)).toBe(2)
  })

  it('lets the editor lay the request out, from the words of the whole conversation', async () => {
    aiRun.mode = 'laid-out'
    const { client, calls } = makeTransport({ aiEnabled: true, stream: 'reply' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'Add a table')
    await typeAndSubmit(div, 'Do the same below')
    expect(aiRun.requests).toEqual([
      { text: 'Add a table', attachments: [], provider: 'openrouter' },
      { text: 'Add a table\nDo the same below', attachments: [], provider: 'openrouter' },
    ])
    const args = calls.filter((c) => c.command === 'mobile_ai_relay_start')[1]!.args as {
      body?: string
      bodyBase64?: string
    }
    const body = JSON.parse(
      args.body ?? Buffer.from(args.bodyBase64 ?? '', 'base64').toString('utf8'),
    ) as { messages: Array<{ role: string; content: string }>; tools: unknown[] }
    expect(body.messages[0]!.content).toMatch(/the rules of this request and the reply language$/)
    expect(body.tools).toHaveLength(1)
  })

  it('says with every message, earlier ones too, that it came from the open document', async () => {
    const { client, calls } = makeTransport({ aiEnabled: true, stream: 'reply' })
    const div = await renderApp(client)
    await newMarkdown(div)
    await sendPrompt(div, 'Add one line')
    await typeAndSubmit(div, 'Summarize this')
    const starts = calls.filter((c) => c.command === 'mobile_ai_relay_start')
    expect(starts).toHaveLength(2)
    const sent = JSON.stringify(starts[1]!.args)
    const body = JSON.parse(
      (JSON.parse(sent) as { body?: string }).body ??
        Buffer.from(
          (JSON.parse(sent) as { bodyBase64?: string }).bodyBase64 ?? '',
          'base64',
        ).toString('utf8'),
    ) as { messages: Array<{ role: string; content: unknown }> }
    const users = body.messages
      .filter((m) => m.role === 'user')
      .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
    expect(users).toHaveLength(2)
    expect(users[0]).toContain('Add one line')
    expect(users[1]).toContain('Summarize this')
    for (const text of users) expect(text).toContain('Sent from the editor with the document open.')
    // the note is for the model only
    expect(div.querySelector('[data-testid="ai-message-list"]')!.textContent).not.toContain(
      'Sent from the editor',
    )
  })
})
