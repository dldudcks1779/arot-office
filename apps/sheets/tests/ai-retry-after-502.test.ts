/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  normalizeAiSettings,
  type AiSettings,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import { aiConnectPromptChoice, aiSendGate, type SkillChipRef, type SkillUse } from '@genoffice/ui'
import {
  AiChatPanel,
  type AiChatMessage,
  type AiPanelSubscription,
} from '../src/renderer/ai/AiChatPanel'
import { pruneFailedExchange } from '../src/renderer/ai/retry-prune'
import type { AttachmentMeta } from '../src/shared/desktop-api'

const settings = (fields: Record<string, unknown> = {}): AiSettings =>
  normalizeAiSettings({ providers: {}, subscriptionNoticeSeen: true, ...fields })

function subscriptionOf(
  stored: AiSettings,
  statuses: AiSubscriptionStatuses,
  patch: Partial<AiPanelSubscription> = {},
): AiPanelSubscription {
  const gate = aiSendGate(stored, statuses)
  return {
    settings: stored,
    statuses,
    connectChoice: aiConnectPromptChoice(gate, false),
    connectAttention: 0,
    noticeDue: gate.kind === 'notice',
    admitQueued: (pause) => {
      if (gate.kind === 'connect') pause()
      return gate.kind === 'run'
    },
    busy: false,
    actions: {
      onInstall: vi.fn(),
      onLogin: vi.fn(),
      onRecheck: vi.fn(),
      onAcceptMetered: vi.fn(),
      onOpenInstallHelp: vi.fn(),
    },
    refresh: vi.fn(),
    usage: [],
    inputTruncated: false,
    onDismissTruncated: vi.fn(),
    onAcknowledgeNotice: vi.fn(),
    onContinueWith: vi.fn(),
    ...patch,
  }
}

const READY_STATUSES: AiSubscriptionStatuses = {
  'claude-code': { provider: 'claude-code', state: 'ready', meteredAccepted: false },
  codex: { provider: 'codex', state: 'ready', meteredAccepted: false },
}

const DISCONNECTED_STATUSES: AiSubscriptionStatuses = {
  'claude-code': { provider: 'claude-code', state: 'signed-out', meteredAccepted: false },
  codex: { provider: 'codex', state: 'not-installed', meteredAccepted: false },
}

describe('AiChatPanel: HTTP 502 retry and hiddenFromSteps forwarding', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    Element.prototype.scrollTo = () => undefined
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    vi.unstubAllGlobals()
  })

  it('re-sends original text, attachments, skills, and retryIndex after an HTTP 502 error', () => {
    const att: AttachmentMeta = {
      path: 'C:/docs/q1.csv',
      name: 'q1.csv',
      ext: 'csv',
      sizeBytes: 2048,
    }
    const skill: SkillChipRef = { id: 'dashboard-kit', source: 'user', title: 'Dashboard Kit' }
    const sentCalls: Array<{
      text?: string | undefined
      atts?: readonly AttachmentMeta[] | undefined
      retryIndex?: number | undefined
      skillUse?: SkillUse | undefined
    }> = []

    function RetryHarness() {
      const [chat, setChat] = useState<readonly AiChatMessage[]>([
        {
          role: 'user',
          text: 'Build the Q1 KPI summary',
          tools: [],
          undelivered: true,
          attachments: [att],
          skills: [skill],
          skillText: '<skill id="dashboard-kit">Use KPI cards</skill>',
        },
        {
          role: 'assistant',
          text: 'HTTP 502 Bad Gateway',
          tools: [],
          isError: true,
        },
      ])
      return createElement(AiChatPanel, {
        isOpen: true,
        hasContent: true,
        chat,
        attachments: [],
        attachNotice: null,
        onPickAttachments: () => undefined,
        onAddAttachmentPaths: () => undefined,
        onAddPastedImage: () => undefined,
        onRemoveAttachment: () => undefined,
        prompt: '',
        preview: null,
        aiBusy: false,
        subscription: subscriptionOf(settings(), READY_STATUSES),
        onPromptChange: () => undefined,
        onSend: (instruction, atts, retryIndex, skillUse, onAdmitted) => {
          sentCalls.push({ text: instruction, atts, retryIndex, skillUse })
          onAdmitted?.()
          setChat((prev) => [
            ...(retryIndex !== undefined ? pruneFailedExchange(prev, retryIndex) : prev),
            {
              role: 'user',
              text: instruction ?? '',
              tools: [],
              ...(atts && atts.length > 0 ? { attachments: atts } : {}),
              ...(skillUse && skillUse.chips.length > 0 ? { skills: skillUse.chips } : {}),
            },
            {
              role: 'assistant',
              text: 'Q1 KPI summary created.',
              tools: [],
            },
          ])
        },
        onStop: () => undefined,
        onNewChat: () => undefined,
        onRevertChanges: async () => undefined,
        onClearMarks: () => undefined,
        scopeRange: null,
        scopeColumns: null,
        scopeLocked: false,
        onScopeDismiss: () => undefined,
        onCitation: () => undefined,
        onExpand: () => undefined,
        onCollapse: () => undefined,
      })
    }

    act(() => root.render(createElement(RetryHarness)))
    const retryBtn = host.querySelector<HTMLButtonElement>('.ai-retry-btn')
    expect(retryBtn).not.toBeNull()

    act(() => retryBtn!.click())

    expect(sentCalls).toHaveLength(1)
    expect(sentCalls[0]).toEqual({
      text: 'Build the Q1 KPI summary',
      atts: [att],
      retryIndex: 0,
      skillUse: {
        text: '<skill id="dashboard-kit">Use KPI cards</skill>',
        chips: [skill],
      },
    })
    expect(host.textContent).not.toContain('HTTP 502 Bad Gateway')
    expect(host.textContent).toContain('Q1 KPI summary created.')
    expect(host.querySelector('.ai-retry-btn')).toBeNull()
  })

  it('surfaces blocking UI instead of silently doing nothing when retry is blocked or held', () => {
    const scrolled: Element[] = []
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this)
    }
    const onSend = vi.fn()
    const failedChat: readonly AiChatMessage[] = [
      { role: 'user', text: 'Retry me', tools: [], undelivered: true },
      { role: 'assistant', text: 'HTTP 502 Bad Gateway', tools: [], isError: true },
    ]

    // Blocked by connect prompt: clicking Retry scrolls the connect prompt into view
    act(() =>
      root.render(
        createElement(AiChatPanel, {
          isOpen: true,
          hasContent: true,
          chat: failedChat,
          attachments: [],
          attachNotice: null,
          onPickAttachments: () => undefined,
          onAddAttachmentPaths: () => undefined,
          onAddPastedImage: () => undefined,
          onRemoveAttachment: () => undefined,
          prompt: '',
          preview: null,
          aiBusy: false,
          subscription: subscriptionOf(settings(), DISCONNECTED_STATUSES),
          onPromptChange: () => undefined,
          onSend,
          onStop: () => undefined,
          onNewChat: () => undefined,
          onRevertChanges: async () => undefined,
          onClearMarks: () => undefined,
          scopeRange: null,
          scopeColumns: null,
          scopeLocked: false,
          onScopeDismiss: () => undefined,
          onCitation: () => undefined,
          onExpand: () => undefined,
          onCollapse: () => undefined,
        }),
      ),
    )

    act(() => host.querySelector<HTMLButtonElement>('.ai-retry-btn')!.click())
    expect(onSend).toHaveBeenCalledOnce()
    expect(scrolled).toContain(host.querySelector('.ai-sub-prompt'))

    // Held by first-connection notice: clicking Retry focuses the notice action and marks pending
    onSend.mockClear()
    act(() =>
      root.render(
        createElement(AiChatPanel, {
          isOpen: true,
          hasContent: true,
          chat: failedChat,
          attachments: [],
          attachNotice: null,
          onPickAttachments: () => undefined,
          onAddAttachmentPaths: () => undefined,
          onAddPastedImage: () => undefined,
          onRemoveAttachment: () => undefined,
          prompt: '',
          preview: null,
          aiBusy: false,
          subscription: subscriptionOf(settings({ subscriptionNoticeSeen: false }), READY_STATUSES),
          onPromptChange: () => undefined,
          onSend,
          onStop: () => undefined,
          onNewChat: () => undefined,
          onRevertChanges: async () => undefined,
          onClearMarks: () => undefined,
          scopeRange: null,
          scopeColumns: null,
          scopeLocked: false,
          onScopeDismiss: () => undefined,
          onCitation: () => undefined,
          onExpand: () => undefined,
          onCollapse: () => undefined,
        }),
      ),
    )

    const retryBtn = host.querySelector<HTMLButtonElement>('.ai-retry-btn')!
    act(() => retryBtn.click())
    expect(onSend).toHaveBeenCalledOnce()
    expect(retryBtn.getAttribute('data-retry-pending')).toBe('true')
    expect(document.activeElement).toBe(host.querySelector('.ai-sub-first button'))
  })

  it('forwards hiddenFromSteps to AiWorkSteps and reveals hidden steps on error replies', () => {
    const normalReply: AiChatMessage = {
      role: 'assistant',
      text: 'All done.',
      tools: [
        {
          name: 'ask_questions',
          summary: 'Invalid schema retry',
          isError: true,
          hiddenFromSteps: true,
        },
        { name: 'propose_operations', summary: 'Applied edits', isError: false },
      ],
    }
    const errorReply: AiChatMessage = {
      role: 'assistant',
      text: 'HTTP 502 Bad Gateway',
      isError: true,
      tools: [
        {
          name: 'ask_questions',
          summary: 'Hidden diagnostic step',
          isError: true,
          hiddenFromSteps: true,
        },
        { name: 'read_range', summary: 'Read A1:B5', isError: false },
      ],
    }

    act(() =>
      root.render(
        createElement(AiChatPanel, {
          isOpen: true,
          hasContent: true,
          chat: [
            normalReply,
            {
              role: 'assistant',
              text: '',
              tools: [{ name: 'read_range', summary: 'Read C1', isError: false }],
            },
            { role: 'user', text: 'Next request', tools: [] },
            errorReply,
          ],
          attachments: [],
          attachNotice: null,
          onPickAttachments: () => undefined,
          onAddAttachmentPaths: () => undefined,
          onAddPastedImage: () => undefined,
          onRemoveAttachment: () => undefined,
          prompt: '',
          preview: null,
          aiBusy: false,
          subscription: subscriptionOf(settings(), READY_STATUSES),
          onPromptChange: () => undefined,
          onSend: () => undefined,
          onStop: () => undefined,
          onNewChat: () => undefined,
          onRevertChanges: async () => undefined,
          onClearMarks: () => undefined,
          scopeRange: null,
          scopeColumns: null,
          scopeLocked: false,
          onScopeDismiss: () => undefined,
          onCitation: () => undefined,
          onExpand: () => undefined,
          onCollapse: () => undefined,
        }),
      ),
    )

    const groups = [...host.querySelectorAll('.ai-work-group')]
    expect(groups).toHaveLength(2)

    // Normal reply hides hiddenFromSteps: true
    expect(groups[0]!.textContent).toContain('Applied edits')
    expect(groups[0]!.textContent).toContain('Read C1')
    expect(groups[0]!.textContent).not.toContain('Invalid schema retry')

    // Error reply passes isError=true so hiddenFromSteps entries are revealed
    expect(groups[1]!.textContent).toContain('Read A1:B5')
    expect(groups[1]!.textContent).toContain('Hidden diagnostic step')
  })
})
