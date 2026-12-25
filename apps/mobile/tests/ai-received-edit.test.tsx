import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { preloadMobileKeyProviderProtocols } from '@genoffice/mobile-bridge/ai-bridge'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import {
  createMobileClient,
  type MobileAppPrefs,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { wrapSkillWithViewEditGate } from '@genoffice/mobile-bridge/view-edit-gate'
import { MobileApp } from '../src/renderer/App'
import { translateMobile } from '../src/renderer/i18n'
import {
  DOC,
  TOOLS_OFF,
  editSkill,
  freeOpenRouter,
  makeFakeAiRust,
  mountAi,
  reply,
  textTurn,
  toolCallTurn,
  typeAndSend,
  unmountAll,
  waitFor,
  type RelayReply,
} from './ai-panel-fake'

// The AI may edit a document exactly when the person may edit it with [Edit]:
// a received file (no write permission, or an ephemeral share) is editable and
// saves to a new file; encrypted and distribution documents stay closed to edits.
// Switching such a file into edit mode from the AI shows the same Save As notice
// manual [Edit] shows, once per opened document.
// Every stream here is a scripted fake; no provider or key is ever called.

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

afterEach(() => {
  unmountAll()
})

const editTurns = (_start: unknown, index: number): RelayReply =>
  index === 0 ? reply(toolCallTurn('edit_doc', {})) : reply(textTurn('Done.'))

/** Mounts the hook on `activeDoc`; the document's one tool goes through the shared gate. */
async function runEdit(activeDoc: ActiveDocState, canMutate: boolean) {
  const rust = makeFakeAiRust({ snapshot: freeOpenRouter(), relay: editTurns })
  const executed: string[] = []
  const switched: number[] = []
  const mounted = await mountAi(rust, {
    activeDoc,
    canMutate,
    doc: {
      createAiRun: async (ctx) => ({
        skill: wrapSkillWithViewEditGate(
          editSkill((name) => {
            executed.push(name)
            return { output: 'ok', mutated: true, summary: 'edit' }
          }),
          {
            isMutatingTool: (name) => name === 'edit_doc',
            getMode: () => 'view',
            getCapabilities: () => ctx.getCapabilities(),
            switchToEdit: () => {
              switched.push(1)
            },
          },
        ),
      }),
    },
  })
  await typeAndSend('Fix the title')
  await waitFor(() => rust.relayStarts.length >= 2)
  const caps = mounted.contexts[0]!.getCapabilities()
  return { executed, switched, caps }
}

describe('AI edit permission follows manual [Edit]', () => {
  const received: ActiveDocState = { ...DOC, session: { ...DOC.session, writable: false } }
  const ephemeral: ActiveDocState = {
    ...DOC,
    session: { ...DOC.session, writable: false, ephemeral: true },
  }

  it.each([
    ['a received file without write permission', received],
    ['an ephemeral share', ephemeral],
  ])('lets the AI edit %s', async (_label, activeDoc) => {
    const { executed, switched, caps } = await runEdit(activeDoc, true)
    expect(caps.writable).toBe(true)
    expect(caps.encrypted).toBe(false)
    expect(caps.distribution).toBe(false)
    expect(executed).toEqual(['edit_doc'])
    expect(switched).toHaveLength(1)
  })

  it.each([
    ['an encrypted document', { ...received, encrypted: true }],
    ['a distribution document', { ...received, distribution: true }],
    ['a writable encrypted document', { ...DOC, encrypted: true }],
  ])('still refuses edits on %s', async (_label, activeDoc) => {
    // App passes canMutate=false for these (canEditActive is false)
    const { executed, switched, caps } = await runEdit(activeDoc, false)
    expect(caps.writable).toBe(false)
    expect(executed).toEqual([])
    expect(switched).toHaveLength(0)
  })

  it('refuses edits when the person could not edit either', async () => {
    const { executed } = await runEdit(DOC, false)
    expect(executed).toEqual([])
  })
})

// ---- inside the whole app: a received Markdown file ----

const RECEIVED_MD: MobileDocSession = {
  sessionId: 'ext-1',
  docKey: 'untitled-share-1',
  name: 'shared.md',
  ext: 'md',
  format: 'md',
  writable: false,
  ephemeral: true,
}

function makeAppTransport(pendingIntent: MobileDocSession) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: true,
  }
  let pending: MobileDocSession | null = pendingIntent
  let relayCount = 0
  let listener: ((payload: unknown) => void) | null = null
  const emit = (requestId: string, answer: RelayReply) => {
    if (!('status' in answer)) return
    let seq = 0
    const send = (body: Record<string, unknown>) => listener?.({ requestId, seq: seq++, ...body })
    send({ type: 'head', status: answer.status, headers: answer.headers ?? [] })
    if (answer.body)
      send({ type: 'chunk', dataBase64: Buffer.from(answer.body).toString('base64') })
    send({ type: 'end' })
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      switch (command) {
        case 'mobile_get_app_prefs':
        case 'mobile_set_app_prefs':
          return prefs as T
        case 'mobile_get_ai_settings':
        case 'mobile_set_ai_settings':
          return freeOpenRouter() as T
        case 'mobile_chatgpt_status':
          return { state: 'hidden' } as T
        case 'mobile_ai_get_tool_settings':
          return TOOLS_OFF as T
        case 'mobile_list_recent_docs':
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
          return [] as T
        case 'mobile_consume_pending_open_intent': {
          const next = pending
          pending = null
          return next as T
        }
        case 'mobile_read_file_bytes':
          return {
            bytesBase64: Buffer.from('# Shared Note\nBody text.', 'utf8').toString('base64'),
          } as T
        case 'mobile_ai_relay_start': {
          const requestId = String(args?.requestId)
          const index = relayCount++
          const answer =
            index === 0
              ? reply(
                  toolCallTurn('replace_text', { find: 'Body text.', replace: 'Edited by AI.' }),
                )
              : reply(textTurn('Done.'))
          setTimeout(() => emit(requestId, answer), 0)
          return { ok: true } as T
        }
        default:
          return { ok: true } as T
      }
    },
    async listen<T>(event: string, handler: (payload: T) => void) {
      if (event !== 'mobile:ai-relay-event') return () => {}
      listener = handler as (payload: unknown) => void
      return () => {
        listener = null
      }
    },
  }
  return { client: createMobileClient(transport), calls, relayCount: () => relayCount }
}

const appRoots: Array<{ root: Root; div: HTMLElement }> = []
const originalWidth = window.innerWidth

afterEach(async () => {
  await act(async () => {
    for (const { root, div } of appRoots.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
  Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true })
})

const pause = (ms = 40) => act(async () => new Promise((r) => setTimeout(r, ms)))

async function renderReceived() {
  // phone layout: the AI opens in a sheet from the quick toolbar
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  const app = makeAppTransport(RECEIVED_MD)
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  appRoots.push({ root, div })
  // every Save As notice that appears, counted as it is added
  const notices: string[] = []
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue
        const toasts = node.matches('[data-testid="mobile-toast"]')
          ? [node]
          : [...node.querySelectorAll<HTMLElement>('[data-testid="mobile-toast"]')]
        for (const toast of toasts) notices.push(toast.textContent ?? '')
      }
    }
  })
  observer.observe(div, { childList: true, subtree: true })
  await act(async () => {
    root.render(<MobileApp client={app.client} />)
  })
  await pause(60)
  expect(mode(div)).toBe('view')
  return { div, app, notices }
}

const mode = (div: HTMLElement) =>
  div.querySelector('[data-editor="markdown"]')?.getAttribute('data-mode')

async function tap(div: HTMLElement, testId: string) {
  const el = div.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  expect(el, testId).not.toBeNull()
  await act(async () => el!.click())
  await pause()
}

async function askAi(div: HTMLElement, app: ReturnType<typeof makeAppTransport>) {
  await tap(div, 'phone-view-ai-btn')
  // the sheet offers editing: no read-only hint for a received file
  expect(div.textContent).not.toContain(translateMobile('ko', 'aiReadOnlyHint'))
  await typeAndSend('Fix the body')
  await waitFor(() => app.relayCount() >= 2)
  await pause(60)
}

const SAVE_AS = translateMobile('ko', 'homeRunSaveAsReceived')

describe('the AI edits a received file in the app', () => {
  it('switches to edit, applies the change and shows the Save As notice once', async () => {
    const { div, app, notices } = await renderReceived()
    await askAi(div, app)
    expect(mode(div)).toBe('edit')
    const textarea = div.querySelector<HTMLTextAreaElement>(
      '[data-testid="markdown-editor-textarea"]',
    )
    expect(textarea?.value).toContain('Edited by AI.')
    expect(notices.filter((n) => n === SAVE_AS)).toHaveLength(1)

    // back to view and [Edit] by hand: the notice was already given for this opening
    await tap(div, 'editor-mode-toggle')
    expect(mode(div)).toBe('view')
    await tap(div, 'editor-mode-toggle')
    expect(mode(div)).toBe('edit')
    expect(notices.filter((n) => n === SAVE_AS)).toHaveLength(1)
  })

  it('does not repeat the notice when [Edit] by hand came first', async () => {
    const { div, app, notices } = await renderReceived()
    await tap(div, 'editor-mode-toggle')
    expect(mode(div)).toBe('edit')
    expect(notices.filter((n) => n === SAVE_AS)).toHaveLength(1)
    await tap(div, 'editor-mode-toggle')
    expect(mode(div)).toBe('view')

    await askAi(div, app)
    expect(mode(div)).toBe('edit')
    expect(
      div.querySelector<HTMLTextAreaElement>('[data-testid="markdown-editor-textarea"]')?.value,
    ).toContain('Edited by AI.')
    expect(notices.filter((n) => n === SAVE_AS)).toHaveLength(1)
  })
})
