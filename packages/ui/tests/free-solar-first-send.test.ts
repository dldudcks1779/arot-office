/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAiSettings } from '@genoffice/ai-provider'
import {
  FREE_PARTNER_ID,
  FREE_SOLAR_BRIDGE_KEY,
  type AiSettings,
  type AiSubscriptionProviderId,
  type AiSubscriptionState,
  type AiSubscriptionStatus,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import { useAiSendGate, type AiSendGateController } from '../src/use-ai-send-gate'
import { aiFreeSolarOfferFits, aiSendGate } from '../src/ai-send-gate'
import { AiConnectPrompt } from '../src/AiSubscriptionCard'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
let fetchSpy: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // nothing in here may reach the network: the press goes through the bridge only
  fetchSpy = vi.fn(async () => {
    throw new Error('no network in this test')
  })
  vi.stubGlobal('fetch', fetchSpy)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const status = (
  provider: AiSubscriptionProviderId,
  state: AiSubscriptionState,
  extra: Partial<AiSubscriptionStatus> = {},
): AiSubscriptionStatus => ({ provider, state, meteredAccepted: false, ...extra })

/** no AI found on this PC: every subscription answers "signed out" */
const NOTHING: AiSubscriptionStatuses = {
  'claude-code': status('claude-code', 'signed-out'),
  chatgpt: status('chatgpt', 'signed-out'),
  codex: status('codex', 'signed-out'),
}
/** a check that failed, not "signed out": it may still answer */
const CHECK_FAILED: AiSubscriptionStatuses = {
  ...NOTHING,
  'claude-code': status('claude-code', 'error', { error: 'timeout' } as never),
}

const fresh = (patch: Partial<AiSettings> = {}): AiSettings => ({
  ...defaultAiSettings(),
  subscriptionNoticeSeen: true,
  ...patch,
})

const OFF = { on: false, ready: false, busy: false }
const ON = { on: true, ready: true, busy: false }

/** the window's Solar Free bridge as a preload installs it: raw answers */
function installBridge(opts: { policyOff?: boolean; enable?: () => Promise<unknown> } = {}) {
  const bridge = {
    status: vi.fn(async () => (opts.policyOff ? { ...OFF, policyOff: true } : OFF)),
    onChanged: vi.fn(() => () => undefined),
    enable: vi.fn(opts.enable ?? (async () => ({ ok: true, status: ON }))),
    connectKey: vi.fn(async () => ({ ok: true })),
    disconnectKey: vi.fn(async () => undefined),
    openKeyPage: vi.fn(async () => undefined),
    openSettings: vi.fn(async () => undefined),
    setDataConsent: vi.fn(async (consent: { personal: boolean; use: boolean }) => ({
      ...OFF,
      ...(consent.personal || consent.use ? { dataConsent: consent } : {}),
    })),
    openPage: vi.fn(async () => undefined),
  }
  ;(globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY] = bridge
  return bridge
}

/** a panel reduced to its gate, as in use-ai-send-gate.test.ts */
function panel(initial: { settings: AiSettings; statuses: AiSubscriptionStatuses }) {
  const state = { ...initial }
  const store = { stored: initial.settings, writes: [] as AiSettings[] }
  const sent: string[] = []
  let ctl!: AiSendGateController<string>
  const send = (text: string) => {
    if (ctl.admit(text)) sent.push(text)
  }
  function Probe(props: { settings: AiSettings; statuses: AiSubscriptionStatuses }) {
    ctl = useAiSendGate<string>({
      settings: props.settings,
      statuses: props.statuses,
      store: {
        getSettings: async () => store.stored,
        setSettings: async (next) => {
          store.stored = next
          store.writes.push(next)
        },
      },
      start: send,
    })
    return null
  }
  const render = () => act(() => root.render(createElement(Probe, { ...state })))
  render()
  return {
    get ctl() {
      return ctl
    },
    sent,
    store,
    send: (text: string) => act(() => send(text)),
    set: (patch: Partial<typeof state>) => {
      Object.assign(state, patch)
      render()
    },
    settle: () => act(async () => {}),
  }
}

describe('the Solar Free question: when it fits', () => {
  it('fits auto with no AI found and Solar Free not on', () => {
    const settings = fresh()
    expect(aiFreeSolarOfferFits(aiSendGate(settings, NOTHING), settings, NOTHING)).toBe(true)
  })

  it('does not fit a chosen AI, Solar Free already on, a failed check, or a check under way', () => {
    const chosen = fresh({ provider: 'claude-code' })
    expect(aiFreeSolarOfferFits(aiSendGate(chosen, NOTHING), chosen, NOTHING)).toBe(false)
    const on = fresh({ freePartnerOn: true })
    expect(aiFreeSolarOfferFits(aiSendGate(on, NOTHING), on, NOTHING)).toBe(false)
    const auto = fresh()
    expect(aiFreeSolarOfferFits(aiSendGate(auto, CHECK_FAILED), auto, CHECK_FAILED)).toBe(false)
    expect(aiFreeSolarOfferFits(aiSendGate(auto, {}), auto, {})).toBe(false)
  })
})

describe('the Solar Free question in an AI panel', () => {
  it('appears only after a send, holds that request and asks nothing of the service', async () => {
    const bridge = installBridge()
    const p = panel({ settings: fresh(), statuses: NOTHING })
    await p.settle()
    // before a send: the usual connect prompt
    expect(p.ctl.connectChoice?.freeSolarOffer).toBeUndefined()
    p.send('make a table')
    expect(p.sent).toEqual([])
    expect(p.ctl.connectChoice?.freeSolarOffer).toBeDefined()
    expect(bridge.enable).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(p.store.writes).toEqual([])
  })

  it('on the press: turns Solar Free on, stores it as the AI, and sends that same request', async () => {
    const bridge = installBridge()
    const p = panel({ settings: fresh(), statuses: NOTHING })
    await p.settle()
    p.send('make a table')
    await act(async () => p.ctl.connectChoice!.freeSolarOffer!.onSend())
    await p.settle()
    expect(bridge.enable).toHaveBeenCalledOnce()
    expect(p.store.stored).toMatchObject({ provider: FREE_PARTNER_ID, freePartnerOn: true })
    expect(p.sent).toEqual(['make a table'])
    expect(p.ctl.connectChoice).toBeNull()
    // turned on once: the next send just runs, nothing is asked again
    p.send('and a chart')
    expect(p.sent).toEqual(['make a table', 'and a chart'])
    expect(bridge.enable).toHaveBeenCalledOnce()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('keeps the request and says why when turning on failed', async () => {
    installBridge({
      enable: async () => ({ ok: false, code: 'install_limit', status: OFF }),
    })
    const p = panel({ settings: fresh(), statuses: NOTHING })
    await p.settle()
    p.send('make a table')
    await act(async () => p.ctl.connectChoice!.freeSolarOffer!.onSend())
    await p.settle()
    expect(p.sent).toEqual([])
    expect(p.store.writes).toEqual([])
    expect(p.ctl.connectChoice!.freeSolarOffer!.problem).toBe('install_limit')
  })

  it('"Connect another AI" opens Settings and lets the request go', async () => {
    const bridge = installBridge()
    const p = panel({ settings: fresh(), statuses: NOTHING })
    await p.settle()
    p.send('make a table')
    act(() => p.ctl.connectChoice!.freeSolarOffer!.onOther())
    expect(bridge.openSettings).toHaveBeenCalledOnce()
    expect(bridge.enable).not.toHaveBeenCalled()
    expect(p.ctl.connectChoice?.freeSolarOffer).toBeUndefined()
    expect(p.sent).toEqual([])
  })

  it('a sign-in meanwhile runs nothing by itself and drops the question', async () => {
    installBridge()
    const p = panel({ settings: fresh(), statuses: NOTHING })
    await p.settle()
    p.send('make a table')
    p.set({ statuses: { ...NOTHING, 'claude-code': status('claude-code', 'ready') } })
    expect(p.ctl.connectChoice).toBeNull()
    expect(p.sent).toEqual([])
  })

  it('is not asked when a policy keeps Solar Free off, nor in a window without the bridge', async () => {
    const bridge = installBridge({ policyOff: true })
    const p = panel({ settings: fresh(), statuses: NOTHING })
    await p.settle()
    p.send('make a table')
    expect(p.ctl.connectChoice?.freeSolarOffer).toBeUndefined()
    expect(p.ctl.connectChoice?.reason).toBe('no-subscription')
    expect(bridge.enable).not.toHaveBeenCalled()

    delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
    act(() => root.unmount())
    root = createRoot(host)
    const q = panel({ settings: fresh(), statuses: NOTHING })
    await q.settle()
    q.send('make a table')
    expect(q.ctl.connectChoice?.freeSolarOffer).toBeUndefined()
  })

  it('is not asked when another AI was chosen or the check failed', async () => {
    installBridge()
    const chosen = panel({ settings: fresh({ provider: 'claude-code' }), statuses: NOTHING })
    await chosen.settle()
    chosen.send('make a table')
    expect(chosen.ctl.connectChoice?.freeSolarOffer).toBeUndefined()
    act(() => root.unmount())
    root = createRoot(host)
    const failed = panel({ settings: fresh(), statuses: CHECK_FAILED })
    await failed.settle()
    failed.send('make a table')
    expect(failed.ctl.connectChoice?.freeSolarOffer).toBeUndefined()
  })
})

describe('the Solar Free question card', () => {
  it('shows the title, the description, the source line and two buttons', () => {
    const onSend = vi.fn()
    const onOther = vi.fn()
    act(() =>
      root.render(
        createElement(AiConnectPrompt, {
          choice: {
            connected: false,
            selection: 'auto',
            reason: 'no-subscription',
            errorKind: 'not-connected',
            requestHeld: true,
            freeSolarOffer: { busy: false, onSend, onOther },
          },
          statuses: NOTHING,
          lang: 'ko',
        }),
      ),
    )
    const card = host.querySelector<HTMLElement>('[data-reason="free-solar-offer"]')!
    expect(card.querySelector('.ai-sub-prompt-title')!.textContent).toBe(
      'Solar Free로 바로 보낼까요?',
    )
    expect(card.querySelector('.ai-sub-prompt-body')!.textContent).toBe(
      '로그인 없이 하루 대화 100회까지 무료입니다. 긴 작업은 여러 번으로 셀 수 있습니다. 보낸 내용은 Upstage로 전송되며, 선택 동의를 하지 않으면 대화 내용을 저장하지 않습니다.',
    )
    expect(card.querySelector('[data-note="provided-by"]')!.textContent).toBe(
      'Upstage가 제공하는 무료 AI',
    )
    // only the question: no install guide, no "request held" line
    expect(card.querySelector('.ai-sub-guide-path')).toBeNull()
    expect(card.querySelector('[data-note="request-held"]')).toBeNull()
    const send = card.querySelector<HTMLButtonElement>('[data-action="send-with-solar"]')!
    expect(send.className).toBe('ai-sub-btn primary')
    expect(send.textContent).toBe('Solar Free로 보내기')
    const other = card.querySelector<HTMLButtonElement>('[data-action="connect-other-ai"]')!
    expect(other.textContent).toBe('다른 AI 연결')
    act(() => send.click())
    act(() => other.click())
    expect(onSend).toHaveBeenCalledOnce()
    expect(onOther).toHaveBeenCalledOnce()
  })

  it('with the bridge: the notice, the two optional boxes and the terms line sit above the send button', async () => {
    const bridge = installBridge()
    const onSend = vi.fn()
    act(() =>
      root.render(
        createElement(AiConnectPrompt, {
          choice: {
            connected: false,
            selection: 'auto',
            reason: 'no-subscription',
            errorKind: 'not-connected',
            requestHeld: true,
            freeSolarOffer: { busy: false, onSend, onOther: vi.fn() },
          },
          statuses: NOTHING,
          lang: 'ko',
        }),
      ),
    )
    await act(async () => await new Promise((r) => setTimeout(r, 0)))
    const card = host.querySelector<HTMLElement>('[data-reason="free-solar-offer"]')!
    const start = card.querySelector<HTMLElement>('[data-free-solar-start]')!
    expect(start.querySelector('[data-free-solar-notice]')!.textContent).toContain(
      'Solar Free 제공을 위해 다음 정보가 동의 여부와 관계없이 자동으로 수집됩니다.',
    )
    const terms = start.querySelector<HTMLElement>('[data-free-solar-terms]')!
    expect(terms.textContent).toBe(
      '[Solar Free로 보내기] 단추를 누르면 업스테이지 이용약관에 동의하는 것으로 봅니다.',
    )
    // the terms line is the last thing before the buttons
    expect(
      start.nextElementSibling!.querySelector('[data-action="send-with-solar"]'),
    ).not.toBeNull()
    const use = start.querySelector<HTMLInputElement>('[data-consent="use"] input')!
    const personal = start.querySelector<HTMLInputElement>('[data-consent="personal"] input')!
    expect(use.checked || personal.checked).toBe(false)
    await act(async () => personal.click())
    await act(async () => use.click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    expect(start.querySelector<HTMLInputElement>('[data-consent="all"] input')!.checked).toBe(true)
    act(() => card.querySelector<HTMLButtonElement>('[data-action="send-with-solar"]')!.click())
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('says it is starting while busy, and why when it failed', () => {
    act(() =>
      root.render(
        createElement(AiConnectPrompt, {
          choice: {
            connected: false,
            selection: 'auto',
            reason: 'no-subscription',
            errorKind: 'not-connected',
            freeSolarOffer: {
              busy: true,
              problem: 'install_limit',
              onSend: vi.fn(),
              onOther: vi.fn(),
            },
          },
          statuses: NOTHING,
          lang: 'en',
        }),
      ),
    )
    const send = host.querySelector<HTMLButtonElement>('[data-action="send-with-solar"]')!
    expect(send.disabled).toBe(true)
    expect(send.getAttribute('aria-busy')).toBe('true')
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('installations')
    expect(host.querySelector('.ai-sub-prompt-title')!.textContent).toBe(
      'Send it with Solar Free now?',
    )
  })
})
