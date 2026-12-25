// Solar Free's screens on the phone (decision 0239): the settings card, the
// start sheet, the AI sheet's offer while nothing is connected, and what a
// network stop says. useMobileAi and the real client run on a scripted Rust;
// nothing reaches a network.
import { act, createElement, Fragment, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { FREE_PARTNER_MOBILE_BASE_URL } from '@genoffice/ai-provider/browser'
import { aiSubscriptionText, freeSolarStopText } from '@genoffice/ui'
import { preloadMobileKeyProviderProtocols } from '@genoffice/mobile-bridge/ai-bridge'
import { FREE_SOLAR_TOKEN_PLACEHOLDER } from '@genoffice/mobile-bridge/free-solar'
import {
  createMobileClient,
  type MobileAiSettingsPatch,
  type MobileAiSettingsSnapshot,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ko } from '../src/renderer/i18n/ko'
import { useMobileAi } from '../src/renderer/ai/useMobileAi'
import { FreeSolarDetail } from '../src/renderer/ai/FreeSolarParts'
import { AiSection } from '../src/renderer/settings/sections/AiSection'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import type { EditorDocument } from '../src/renderer/editors/editorKind'
import {
  byTestId,
  click,
  composer,
  DOC,
  editSkill,
  messageTexts,
  settle,
  textTurn,
  TOOLS_OFF,
  typeAndSend,
  waitFor,
} from './ai-panel-fake'

/** Nothing connected: a fresh install with AI turned on */
const EMPTY: MobileAiSettingsSnapshot = {
  selectedProvider: 'auto',
  modelByProvider: {},
  configuredProviders: {},
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
}

interface Start {
  readonly requestId: string
  readonly url: string
  readonly headers: Array<[string, string]>
  readonly body?: string
}
interface Answer {
  readonly status: number
  readonly headers?: Array<[string, string]>
  readonly body: string
}
type Script = (path: string, start: Start) => Answer | 'hang'

const JSON_TYPE: [string, string] = ['content-type', 'application/json']
const json = (status: number, body: unknown): Answer => ({
  status,
  headers: [JSON_TYPE],
  body: JSON.stringify(body),
})
const refusal = (status: number, code: string) => json(status, { error: { code, message: 'x' } })
const chatAnswer = (text: string): Answer => ({
  status: 200,
  headers: [
    ['content-type', 'text/event-stream'],
    ['x-quota-limit', '100'],
    ['x-quota-remaining', '99'],
    ['x-quota-reset', '4102444800'],
  ],
  body: textTurn(text),
})
const working: Script = (path) => {
  if (path === '/v1/installs') return json(200, { token: FREE_SOLAR_TOKEN_PLACEHOLDER })
  if (path === '/v1/quota') return json(200, { limit: 100, remaining: 99, resets_at: 4102444800 })
  return chatAnswer('Done.')
}

function makeRust(script: Script, snapshotInit: Partial<MobileAiSettingsSnapshot> = {}) {
  let listener: ((payload: unknown) => void) | null = null
  const rust = {
    snapshot: { ...EMPTY, ...snapshotInit } as MobileAiSettingsSnapshot,
    token: snapshotInit.freePartnerOn === true,
    script,
    starts: [] as Start[],
    paths: () => rust.starts.map((s) => s.url.slice(FREE_PARTNER_MOBILE_BASE_URL.length)),
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      switch (command) {
        case 'mobile_get_ai_settings':
          return rust.snapshot as T
        case 'mobile_set_ai_settings': {
          const patch = args as MobileAiSettingsPatch
          const next = { ...rust.snapshot }
          rust.snapshot = {
            ...next,
            ...(patch.selectedProvider ? { selectedProvider: patch.selectedProvider } : {}),
            ...(patch.freePartnerOn !== undefined ? { freePartnerOn: patch.freePartnerOn } : {}),
            ...(patch.freePartnerDataConsent
              ? { freePartnerDataConsent: patch.freePartnerDataConsent }
              : {}),
          }
          if (patch.freePartnerOn === false && rust.snapshot.selectedProvider === 'upstage-free') {
            rust.snapshot = { ...rust.snapshot, selectedProvider: 'auto' }
          }
          return rust.snapshot as T
        }
        case 'mobile_chatgpt_status':
          return { state: 'hidden' } as T
        case 'mobile_ai_get_tool_settings':
          return TOOLS_OFF as T
        case 'mobile_ai_get_custom_endpoint':
          return { baseUrl: null, hasKey: false, model: null, models: [] } as T
        case 'mobile_free_solar_token_present':
          return (rust.token && args.baseUrl === FREE_PARTNER_MOBILE_BASE_URL) as T
        case 'mobile_free_solar_token_clear':
          rust.token = false
          return undefined as T
        case 'mobile_ai_relay_start': {
          const start = args as unknown as Start
          rust.starts.push(start)
          const path = start.url.slice(FREE_PARTNER_MOBILE_BASE_URL.length)
          const answer = rust.script(path, start)
          if (answer === 'hang') return { ok: true } as T
          if (path === '/v1/installs' && answer.status === 200) rust.token = true
          let seq = 0
          const send = (body: Record<string, unknown>) =>
            listener?.({ requestId: start.requestId, seq: seq++, ...body })
          setTimeout(() => {
            send({ type: 'head', status: answer.status, headers: answer.headers ?? [] })
            send({ type: 'chunk', dataBase64: Buffer.from(answer.body).toString('base64') })
            send({ type: 'end' })
          }, 0)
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
  return Object.assign(rust, { client: createMobileClient(transport) })
}
type Rust = ReturnType<typeof makeRust>

const roots: Root[] = []

async function mount(rust: Rust, screen: 'settings' | 'panel') {
  function Harness() {
    const [aiEnabled] = useState(true)
    const ai = useMobileAi({
      client: rust.client,
      aiEnabled,
      canMutate: true,
      getActiveDoc: () => DOC,
      getOpenedDocument: () =>
        ({
          createAiRun: async () => ({
            skill: editSkill(() => ({ output: 'ok', summary: 'edit' })),
          }),
        }) as unknown as EditorDocument,
      getMode: () => 'edit',
      setModeEdit: () => {},
      getLang: () => 'ko',
      openSettings: () => {},
    })
    holder.refresh = ai.refreshAiState
    if (screen === 'panel') return createElement(Fragment, null, ai.panel)
    return (
      <>
        <AiSection
          {...ai.settingsProps}
          prefs={{ lang: 'ko', theme: 'system', hwpDefaultFormat: 'hwp', aiEnabled: true }}
          slot={ai.settingsSlot}
          onOpenFreeSolar={() => {}}
        />
        <FreeSolarDetail
          inUse={ai.settingsProps.aiSettings.selectedProvider === 'upstage-free'}
          onUse={() => ai.settingsProps.onSelectProvider('upstage-free')}
        />
      </>
    )
  }
  const holder: { refresh: (() => Promise<void>) | null } = { refresh: null }
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  roots.push(root)
  await act(async () => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <Harness />
        </BackStackProvider>
      </MobileLocaleProvider>,
    )
  })
  await act(async () => holder.refresh!())
  await settle()
}

const boxes = () =>
  [...document.querySelectorAll<HTMLInputElement>('[data-consent] input[type="checkbox"]')].map(
    (box) => box.checked,
  )
const chats = (rust: Rust) => rust.paths().filter((p) => p === '/v1/chat/completions')

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  document.body.innerHTML = ''
})

describe('the settings card', () => {
  it('shows the notice and unticked boxes first and sends nothing until [Turn on] there', async () => {
    const rust = makeRust(working)
    await mount(rust, 'settings')
    const card = byTestId('settings-free-solar')!
    expect(card.dataset.state).toBe('off')
    // the free group holds Solar Free alone
    expect(card.querySelector('h2')?.textContent).toBe(ko.settingsFreeAiSection)
    expect(card.querySelector('.mobile-accordion-item')).toBeNull()
    expect(card.parentElement!.querySelector('section')).toBe(card)
    // its own page has nothing to show before it is on
    expect(byTestId('free-solar-detail')).toBeNull()

    await click(byTestId('free-solar-turn-on'))
    const sheet = byTestId('free-solar-start-sheet')!
    expect(sheet.textContent).toContain(aiSubscriptionText('ko', 'freeSolarNoticeLead'))
    expect(sheet.textContent).toContain(aiSubscriptionText('ko', 'freeSolarTermsName'))
    expect(sheet.querySelector('[data-free-solar-age]')!.textContent).toBe(
      aiSubscriptionText('ko', 'freeSolarMinAge'),
    )
    // the phone has no Drive connection, so it makes no promise about Drive
    expect(sheet.textContent).not.toContain(aiSubscriptionText('ko', 'freeSolarDataNoDrive'))
    expect(boxes()).toEqual([false, false, false])
    // a new Android WebView gives screen readers no wrapped label text: each box names itself
    const names = [...sheet.querySelectorAll('input[type="checkbox"]')].map((box) =>
      box.getAttribute('aria-label'),
    )
    expect(names).toEqual(
      (['freeSolarDataAll', 'freeSolarDataUse', 'freeSolarDataPersonal'] as const).map((key) =>
        aiSubscriptionText('ko', key),
      ),
    )
    expect(rust.starts).toHaveLength(0)

    await click(byTestId('free-solar-start'))
    await waitFor(() => byTestId('settings-free-solar')!.dataset.state === 'on')
    await settle()
    expect(byTestId('free-solar-start-sheet')).toBeNull()
    expect(rust.snapshot).toMatchObject({ freePartnerOn: true, selectedProvider: 'upstage-free' })
    expect(byTestId('free-solar-state')!.textContent).toBe(
      aiSubscriptionText('ko', 'freeSolarStatusInUse'),
    )
    expect(byTestId('free-solar-quota')!.textContent).toContain('99')
    // the notice and the optional boxes stand on its own page, one press away
    const detail = byTestId('free-solar-detail')!
    expect(detail.textContent).toContain(aiSubscriptionText('ko', 'freeSolarNoticeLead'))
    expect(detail.querySelectorAll('input[type="checkbox"]')).toHaveLength(3)
    expect(byTestId('settings-free-solar')!.querySelector('input')).toBeNull()
    expect(rust.paths()[0]).toBe('/v1/installs')
  })

  it('keeps the sheet open with the reason when no token can be had', async () => {
    const rust = makeRust(() => refusal(429, 'install_limit'))
    await mount(rust, 'settings')
    await click(byTestId('free-solar-turn-on'))
    await click(byTestId('free-solar-start'))
    await waitFor(() => byTestId('free-solar-start-failed') !== null)
    expect(byTestId('free-solar-start-failed')!.textContent).toBe(
      freeSolarStopText('ko', 'install_limit'),
    )
    expect(rust.snapshot.freePartnerOn).not.toBe(true)
    // the refusal stands for the day: it is not sent again on its own
    expect(rust.paths()).toEqual(['/v1/installs'])
  })

  it('closing the sheet while it is starting leaves it off', async () => {
    const rust = makeRust(() => 'hang')
    await mount(rust, 'settings')
    await click(byTestId('free-solar-turn-on'))
    await click(byTestId('free-solar-start'))
    await settle()
    await click(document.querySelector('[data-testid="free-solar-start-sheet"] header button'))
    await settle()
    expect(byTestId('free-solar-start-sheet')).toBeNull()
    expect(rust.snapshot.freePartnerOn).not.toBe(true)
    expect(byTestId('settings-free-solar')!.dataset.state).toBe('off')
  })

  it('offers [Use] while another AI is in use, and [Turn off]', async () => {
    const rust = makeRust(working, {
      freePartnerOn: true,
      selectedProvider: 'openai',
      configuredProviders: { openai: { hasKey: true, models: [] } },
    })
    await mount(rust, 'settings')
    await click(byTestId('free-solar-use'))
    await settle()
    expect(rust.snapshot.selectedProvider).toBe('upstage-free')
    expect(byTestId('free-solar-use')).toBeNull()

    await click(byTestId('free-solar-turn-off'))
    await settle()
    expect(rust.snapshot).toMatchObject({ freePartnerOn: false, selectedProvider: 'auto' })
    expect(byTestId('settings-free-solar')!.dataset.state).toBe('off')
    expect(rust.token).toBe(true)
  })
})

describe('the AI sheet', () => {
  it('holds what was typed, starts on the press, then sends it once', async () => {
    const rust = makeRust(working)
    await mount(rust, 'panel')
    expect(byTestId('free-solar-offer')).not.toBeNull()
    await typeAndSend('이 문단을 쉬운 말로 풀어 줘')
    expect(byTestId('free-solar-start-sheet')).not.toBeNull()
    expect(rust.starts).toHaveLength(0)
    expect(composer().value).toBe('이 문단을 쉬운 말로 풀어 줘')

    await click(byTestId('free-solar-start'))
    await waitFor(() => messageTexts().includes('Done.'))
    expect(messageTexts()).toEqual(['이 문단을 쉬운 말로 풀어 줘', 'Done.'])
    expect(composer().value).toBe('')
    expect(chats(rust)).toHaveLength(1)
  })

  it('closing the sheet keeps the text and sends nothing', async () => {
    const rust = makeRust(working)
    await mount(rust, 'panel')
    await typeAndSend('요약해 줘')
    await click(document.querySelector('[data-testid="free-solar-start-sheet"] header button'))
    await settle()
    expect(composer().value).toBe('요약해 줘')
    expect(rust.starts).toHaveLength(0)
  })

  it('a network refusal names the network, and another network goes on with the same token', async () => {
    let refuse = true
    const rust = makeRust(
      (path, start) =>
        path === '/v1/chat/completions' && refuse
          ? refusal(403, 'token_shared')
          : working(path, start),
      { freePartnerOn: true, selectedProvider: 'upstage-free' },
    )
    await mount(rust, 'panel')
    await typeAndSend('첫 요청')
    await waitFor(() => byTestId('ai-recovery-free-ai') !== null)
    expect(byTestId('ai-recovery-free-ai')!.textContent).toContain(
      freeSolarStopText('ko', 'token_shared'),
    )
    // the same network right away: nothing more goes out
    await typeAndSend('바로 다시')
    await settle(80)
    expect(chats(rust)).toHaveLength(1)

    refuse = false
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await typeAndSend('다른 네트워크에서')
    await waitFor(() => messageTexts().includes('Done.'))
    expect(chats(rust)).toHaveLength(2)
    expect(rust.paths()).not.toContain('/v1/installs')
  })
})
