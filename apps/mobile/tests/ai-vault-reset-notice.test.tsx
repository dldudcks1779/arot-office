import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createMobileClient,
  type MobileAiSettingsSnapshot,
  type MobileAppPrefs,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { MobileApp } from '../src/renderer/App'
import { translateMobile } from '../src/renderer/i18n'

// The vault reset notice (spec 2.3): unreadable AI connection slots were wiped by Rust and
// the app tells the user once. With AI on it shows at start and is acknowledged; with AI off
// nothing AI-related shows and the notice waits until AI is turned on. It never shows twice.

const NOTICE = translateMobile('ko', 'aiVaultResetNotice')

function makeTransport(options: { aiEnabled: boolean; pending: boolean; ackFails?: boolean }) {
  const calls: string[] = []
  let pending = options.pending
  let prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: options.aiEnabled,
  }
  const aiSettings: MobileAiSettingsSnapshot = {
    selectedProvider: 'auto',
    modelByProvider: {},
    configuredProviders: {},
    chatgptVisible: false,
    subscriptionNoticeVersion: 0,
    keyStoreUnavailable: false,
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push(command)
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
        case 'mobile_ai_vault_check':
          return { resetNoticePending: pending, keyStoreUnavailable: false } as T
        case 'mobile_ai_ack_vault_reset_notice':
          if (options.ackFails) throw { code: 'INTERNAL', messageKey: 'mobile.internalError' }
          pending = false
          return { ok: true } as T
        case 'mobile_list_recent_docs':
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
          return [] as T
        case 'mobile_consume_pending_open_intent':
          return null as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  return { client: createMobileClient(transport), calls }
}

const containers: HTMLElement[] = []
let observer: MutationObserver | null = null
let noticeShows = 0

const settle = () => new Promise((r) => setTimeout(r, 30))

beforeEach(() => {
  noticeShows = 0
  // every toast shown is a new element (keyed by its sequence): count the notice ones
  observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return
        const toasts = node.matches('[data-testid="mobile-toast"]')
          ? [node]
          : Array.from(node.querySelectorAll('[data-testid="mobile-toast"]'))
        for (const toast of toasts) if (toast.textContent?.includes(NOTICE)) noticeShows += 1
      })
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
})

afterEach(() => {
  observer?.disconnect()
  observer = null
  while (containers.length > 0) containers.pop()?.remove()
})

async function renderApp(client: ReturnType<typeof createMobileClient>): Promise<HTMLElement> {
  const div = document.createElement('div')
  document.body.appendChild(div)
  containers.push(div)
  const root = createRoot(div)
  await act(async () => {
    root.render(<MobileApp client={client} />)
    await settle()
  })
  await act(async () => {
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
  await act(async () => {
    await settle()
  })
}

/** Opens the settings (this re-reads the AI state). */
async function openSettings(div: HTMLElement) {
  const entry =
    div.querySelector('[data-testid="home-tab-settings"]') ??
    div.querySelector('[data-testid="home-settings-btn"]')
  await click(entry)
}

function count(calls: readonly string[], command: string): number {
  return calls.filter((c) => c === command).length
}

describe('vault reset notice', () => {
  it('shows once at start and acknowledges when AI is on', async () => {
    const { client, calls } = makeTransport({ aiEnabled: true, pending: true })
    const div = await renderApp(client)
    expect(count(calls, 'mobile_ai_vault_check')).toBeGreaterThanOrEqual(1)
    expect(noticeShows).toBe(1)
    expect(count(calls, 'mobile_ai_ack_vault_reset_notice')).toBe(1)

    // a later AI state refresh finds nothing pending: no second notice
    await openSettings(div)
    expect(count(calls, 'mobile_ai_vault_check')).toBeGreaterThanOrEqual(2)
    expect(noticeShows).toBe(1)
    expect(count(calls, 'mobile_ai_ack_vault_reset_notice')).toBe(1)
  })

  it('does not show it again when the acknowledgement failed', async () => {
    const { client, calls } = makeTransport({ aiEnabled: true, pending: true, ackFails: true })
    const div = await renderApp(client)
    expect(noticeShows).toBe(1)
    await openSettings(div)
    expect(count(calls, 'mobile_ai_vault_check')).toBeGreaterThanOrEqual(2)
    expect(noticeShows).toBe(1)
  })

  it('shows nothing while AI is off and shows it once AI is turned on', async () => {
    const { client, calls } = makeTransport({ aiEnabled: false, pending: true })
    const div = await renderApp(client)
    expect(count(calls, 'mobile_ai_vault_check')).toBeGreaterThanOrEqual(1)
    expect(noticeShows).toBe(0)
    expect(document.body.textContent).not.toContain(NOTICE)
    expect(count(calls, 'mobile_ai_ack_vault_reset_notice')).toBe(0)

    await openSettings(div)
    expect(noticeShows).toBe(0)
    expect(count(calls, 'mobile_ai_ack_vault_reset_notice')).toBe(0)

    await click(document.querySelector('[data-testid="settings-ai-enabled-toggle"]'))
    await click(document.querySelector('[data-testid="ai-consent-confirm"]'))
    expect(noticeShows).toBe(1)
    expect(count(calls, 'mobile_ai_ack_vault_reset_notice')).toBe(1)

    // the next AI state refresh finds nothing pending
    await act(async () => {
      await settle()
    })
    expect(noticeShows).toBe(1)
  })

  it('shows nothing when no notice is pending', async () => {
    const { client, calls } = makeTransport({ aiEnabled: true, pending: false })
    await renderApp(client)
    expect(count(calls, 'mobile_ai_vault_check')).toBeGreaterThanOrEqual(1)
    expect(noticeShows).toBe(0)
    expect(count(calls, 'mobile_ai_ack_vault_reset_notice')).toBe(0)
  })
})
