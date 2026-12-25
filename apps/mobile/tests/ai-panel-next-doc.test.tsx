/**
 * Tests the one-shot next-document AI panel open request used by scan [Ask AI]
 * (`runState.ts` + `useMobileAi.ts`):
 * 1. Request -> document switch -> panel opens once (both immediate and App.tsx deferred order).
 * 2. AI off -> panel stays closed and request is cleared.
 * 3. Document without AI (`aiAvailable: false` or format without AI kind) -> panel stays closed.
 * 4. No request -> document switch closes the panel as before.
 * 5. `clearMobileAiPanelRequest` clears a pending request (e.g. open failure/cancel).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import {
  createMobileClient,
  type MobileDocFormat,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import type { EditorDocument } from '../src/renderer/editors/editorKind'
import {
  clearMobileAiPanelRequest,
  consumeMobileAiPanelRequest,
  requestMobileAiPanelOnNextDocument,
} from '../src/renderer/ai/runState'
import { useMobileAi, type MobileAi } from '../src/renderer/ai/useMobileAi'
import { freeOpenRouter, TOOLS_OFF } from './ai-panel-fake'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makeDoc(docKey: string, format: MobileDocFormat = 'pdf'): ActiveDocState {
  return {
    session: {
      sessionId: `sess-${docKey}`,
      docKey,
      name: `${docKey}.${format}`,
      ext: format,
      format,
      writable: true,
      ephemeral: false,
    },
    dirty: false,
    encrypted: false,
    distribution: false,
    trackingDropped: false,
    isUntitled: true,
  }
}

function makeOpenedDoc(aiAvailable = true): EditorDocument {
  return {
    share: async () => {},
    aiAvailable,
    Workspace: () => null,
  }
}

function makeTestClient() {
  const invoke = vi.fn(async (cmd: string) => {
    if (cmd === 'mobile_ai_get_settings') return freeOpenRouter()
    if (cmd === 'mobile_ai_chatgpt_status') return { state: 'hidden' }
    if (cmd === 'mobile_ai_vault_check') return { resetNoticePending: false }
    if (cmd === 'mobile_ai_tool_settings_get') return TOOLS_OFF
    if (cmd === 'mobile_ai_chat_read') return { text: null }
    return { ok: true }
  }) as unknown as MobileTransport['invoke']
  const transport: MobileTransport = {
    invoke,
    listen: async () => () => {},
  }
  return createMobileClient(transport)
}

const roots: Array<{ root: Root; el: HTMLElement }> = []

function mountAiHook(initial: {
  aiEnabled: boolean
  activeDoc: ActiveDocState | null
  openedDoc: EditorDocument | null
}) {
  const client = makeTestClient()
  const state = { ...initial }
  const aiRef: { current: MobileAi | null } = { current: null }

  function Harness({ tick: _tick }: { readonly tick: number }) {
    aiRef.current = useMobileAi({
      client,
      aiEnabled: state.aiEnabled,
      canMutate: true,
      getActiveDoc: () => state.activeDoc,
      getOpenedDocument: () => state.openedDoc,
      getMode: () => 'edit',
      setModeEdit: () => {},
      getLang: () => 'ko',
      openSettings: () => {},
    })
    return null
  }

  let tick = 0
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  roots.push({ root, el })

  const rerender = () => {
    tick += 1
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <BackStackProvider>
            <Harness tick={tick} />
          </BackStackProvider>
        </MobileLocaleProvider>,
      )
    })
  }
  rerender()

  return {
    state,
    ai: () => aiRef.current!,
    rerender,
  }
}

beforeEach(() => {
  clearMobileAiPanelRequest()
})

afterEach(() => {
  clearMobileAiPanelRequest()
  for (const { root, el } of roots.splice(0)) {
    act(() => root.unmount())
    el.remove()
  }
})

describe('next-document AI panel open request (runState + useMobileAi)', () => {
  it('opens the AI panel once on document switch when requested (immediate and App.tsx deferred order)', () => {
    // 1. App.tsx deferred order: resetForDocument runs while activeDoc/openedDoc are still null,
    //    then activeDoc & openedDoc update on the next render commit.
    const h = mountAiHook({
      aiEnabled: true,
      activeDoc: null,
      openedDoc: null,
    })
    expect(h.ai().panelOpen).toBe(false)

    requestMobileAiPanelOnNextDocument()
    act(() => {
      h.ai().resetForDocument('doc-pdf')
    })
    // Global request is consumed immediately on document switch
    expect(consumeMobileAiPanelRequest()).toBe(false)

    h.state.activeDoc = makeDoc('doc-pdf', 'pdf')
    h.state.openedDoc = makeOpenedDoc(true)
    h.rerender()
    expect(h.ai().panelOpen).toBe(true)

    // Subsequent unrelated document switch without a new request closes the panel
    act(() => {
      h.ai().resetForDocument('doc-next')
    })
    h.state.activeDoc = makeDoc('doc-next', 'md')
    h.state.openedDoc = makeOpenedDoc(true)
    h.rerender()
    expect(h.ai().panelOpen).toBe(false)

    // 2. Immediate order: activeDoc/openedDoc already point at the new document before resetForDocument
    requestMobileAiPanelOnNextDocument()
    h.state.activeDoc = makeDoc('doc-txt', 'txt')
    h.state.openedDoc = makeOpenedDoc(true)
    h.rerender()
    act(() => {
      h.ai().resetForDocument('doc-txt')
    })
    expect(h.ai().panelOpen).toBe(true)
  })

  it('does not open the AI panel when AI is disabled and clears the request', () => {
    const h = mountAiHook({
      aiEnabled: false,
      activeDoc: null,
      openedDoc: null,
    })

    requestMobileAiPanelOnNextDocument()
    act(() => {
      h.ai().resetForDocument('doc-pdf')
    })
    h.state.activeDoc = makeDoc('doc-pdf', 'pdf')
    h.state.openedDoc = makeOpenedDoc(true)
    h.rerender()

    expect(h.ai().panelOpen).toBe(false)
    expect(consumeMobileAiPanelRequest()).toBe(false)

    // Turning AI on later does not unexpectedly open the panel from the old request
    h.state.aiEnabled = true
    h.rerender()
    expect(h.ai().panelOpen).toBe(false)
  })

  it('does not open the AI panel when the opened document has aiAvailable=false or a format without an AI kind', () => {
    const h = mountAiHook({
      aiEnabled: true,
      activeDoc: null,
      openedDoc: null,
    })

    // aiAvailable: false (e.g. password-protected document)
    requestMobileAiPanelOnNextDocument()
    act(() => {
      h.ai().resetForDocument('doc-protected')
    })
    h.state.activeDoc = makeDoc('doc-protected', 'pdf')
    h.state.openedDoc = makeOpenedDoc(false)
    h.rerender()
    expect(h.ai().panelOpen).toBe(false)

    // Format with no AI-enabled editor kind
    requestMobileAiPanelOnNextDocument()
    act(() => {
      h.ai().resetForDocument('doc-no-ai')
    })
    h.state.activeDoc = makeDoc('doc-no-ai', 'unsupported' as MobileDocFormat)
    h.state.openedDoc = makeOpenedDoc(true)
    h.rerender()
    expect(h.ai().panelOpen).toBe(false)
  })

  it('keeps existing behavior when no request is set and clears request on explicit clear', () => {
    const h = mountAiHook({
      aiEnabled: true,
      activeDoc: makeDoc('doc-1', 'md'),
      openedDoc: makeOpenedDoc(true),
    })
    act(() => {
      h.ai().setPanelOpen(true)
    })
    expect(h.ai().panelOpen).toBe(true)

    // No request -> resetForDocument closes the panel
    act(() => {
      h.ai().resetForDocument('doc-2')
    })
    expect(h.ai().panelOpen).toBe(false)

    // Explicit clear cancels a pending request
    requestMobileAiPanelOnNextDocument()
    clearMobileAiPanelRequest()
    act(() => {
      h.ai().resetForDocument('doc-3')
    })
    h.state.activeDoc = makeDoc('doc-3', 'pdf')
    h.state.openedDoc = makeOpenedDoc(true)
    h.rerender()
    expect(h.ai().panelOpen).toBe(false)
  })
})
