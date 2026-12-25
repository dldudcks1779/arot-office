/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FREE_PARTNER_ID,
  FREE_SOLAR_BRIDGE_KEY,
  normalizeAiSettings,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerEnableResult,
  FreePartnerStatus,
} from '@genoffice/ai-provider/browser'
import type { HomeApi } from '../src/shared/home-api'
import { FreeSolarSection } from '../src/renderer/src/FreeSolarSection'
import { freeSolarRowView } from '../src/renderer/src/free-solar'

const OFF: FreePartnerStatus = { on: false, ready: false, busy: false }
const AGREED = '2026-12-12T03:00:00.000Z'
const ON: FreePartnerStatus = {
  on: true,
  ready: true,
  busy: false,
  quota: { limit: 100, remaining: 90, resetsAt: 4e12 },
}

const settings = (patch: Partial<AiSettings> = {}): AiSettings => ({
  ...normalizeAiSettings({ providers: {} }),
  ...patch,
})
const freeInUse = () => settings({ provider: FREE_PARTNER_ID, freePartnerOn: true })
const ownKey = () => {
  const s = settings({ provider: 'upstage', freePartnerOn: true })
  s.providers.upstage = { apiKey: 'up_mine', model: 'solar-pro4' }
  return s
}

describe('the Solar Free card', () => {
  it('shows today’s requests while on, with or without an own key', () => {
    expect(freeSolarRowView('ko', ON, null, false, freeInUse())).toEqual({
      on: true,
      busy: false,
      ownKey: false,
      freeInUse: true,
      keyInUse: false,
      inUse: true,
      quota: { remaining: 90, limit: 100 },
    })
    expect(freeSolarRowView('ko', { ...ON, on: false }, null, false).quota).toBeUndefined()
    // the own key sits beside Solar Free: the free count stays
    const keyed = freeSolarRowView('ko', ON, null, false, ownKey())
    expect(keyed).toMatchObject({ ownKey: true, freeInUse: false, keyInUse: true, inUse: true })
    expect(keyed.quota).toEqual({ remaining: 90, limit: 100 })
    // with a key and Solar Free picked, the free connection is the one in use
    const both = freeSolarRowView('ko', ON, null, false, {
      ...ownKey(),
      provider: FREE_PARTNER_ID,
    })
    expect(both).toMatchObject({ ownKey: true, freeInUse: true, keyInUse: false })
  })

  it('words a failed turn-on and a stop in the screen language', () => {
    expect(freeSolarRowView('ko', OFF, 'region_not_allowed', false).problem).toBe(
      '지금은 해외에서 Solar Free를 새로 시작할 수 없습니다. 잠시 후 다시 시도하세요.',
    )
    const stopped = freeSolarRowView('en', { ...ON, stopped: { code: 'daily_limit' } }, null, false)
    expect(stopped.problem).toBe(
      "Today's free conversations are used up. They reset at midnight Korea time.",
    )
    // while a press is under way there is nothing to complain about yet
    expect(freeSolarRowView('ko', OFF, 'network', true).problem).toBeUndefined()
  })
})

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

describe('FreeSolarSection', () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
  })

  function install(enable: () => Promise<FreePartnerEnableResult>, first = OFF) {
    const api = {
      getFreeSolarStatus: vi.fn(async () => first),
      onFreeSolarChanged: vi.fn(() => () => {}),
      enableFreeSolar: vi.fn(enable),
      disableFreeSolar: vi.fn(async () => OFF),
    }
    window.aiOffice = api as unknown as HomeApi
    const bridge = {
      status: vi.fn(async () => first),
      onChanged: vi.fn(() => () => undefined),
      connectKey: vi.fn(async () => ({ ok: true })),
      disconnectKey: vi.fn(async () => undefined),
      openKeyPage: vi.fn(async () => undefined),
      openSettings: vi.fn(async () => undefined),
      setDataConsent: vi.fn(
        async (consent: { personal: boolean; use: boolean }): Promise<FreePartnerStatus> => ({
          ...first,
          ...(consent.personal || consent.use ? { dataConsent: consent } : {}),
          ...(consent.personal && consent.use ? { dataConsentAgreedAt: AGREED } : {}),
        }),
      ),
      openPage: vi.fn(async () => undefined),
    }
    ;(globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY] = bridge
    return { api, bridge }
  }

  const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)))
  const card = () => host.querySelector<HTMLElement>('[data-free-solar]')!

  it('asks for the quota when Settings opens and turns on only on a press', async () => {
    const { api } = install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    expect(api.getFreeSolarStatus).toHaveBeenCalledWith(true)
    expect(api.enableFreeSolar).not.toHaveBeenCalled()
    expect(card().querySelector('.ai-sub-card-status')!.textContent).toBe('연결 안 됨')
    // before the press there is no key row: the free use comes first
    expect(card().querySelector('.ai-sub-key')).toBeNull()
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    await flush()
    expect(api.enableFreeSolar).toHaveBeenCalledTimes(1)
    expect(card().dataset.state).toBe('on')
  })

  it('once on: name, free badge, status at the top right, the count under the name, the key row', async () => {
    install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    expect(card().querySelector('.ai-sub-card-name')!.textContent).toBe('Solar Free')
    expect(card().querySelector('.ai-sub-guide-badge')!.textContent).toBe('무료')
    expect(card().querySelector('.ai-sub-card-status')!.textContent).toBe('연결됨 · 사용 중')
    expect(card().querySelector('[data-note="quota"]')!.textContent).toBe(
      '오늘 무료 대화 100회 중 90회 남음',
    )
    const source = card().querySelector<HTMLElement>('[data-note="provided-by"]')!
    expect(source.textContent).toBe('Upstage가 제공하는 무료 AI')
    expect(source.previousElementSibling!.getAttribute('data-note')).toBe('quota')
    expect(card().querySelector('.ai-sub-key')!.textContent).toContain('Upstage API 키')
    expect(card().querySelector('[data-action="turn-off"]')).not.toBeNull()
  })

  it('the key field starts folded behind one press, the billing line inside it', async () => {
    install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    const fold = card().querySelector<HTMLDetailsElement>('details[data-free-solar-key]')!
    expect(fold.open).toBe(false)
    expect(fold.querySelector(':scope > summary')!.textContent).toBe('내 Upstage 키로 쓰기')
    const key = fold.querySelector('.ai-sub-key')!
    expect(key.querySelector('input')).not.toBeNull()
    expect(key.textContent).toContain('내 Upstage 키로 쓰면 Upstage 계정에 요금이 나갑니다.')
    act(() => {
      fold.open = true
    })
    expect(fold.open).toBe(true)
  })

  it('with the own key: the key badge, the billing line, and disconnecting the key', async () => {
    const { bridge } = install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: ownKey() })))
    await flush()
    const badges = [...card().querySelectorAll('.ai-sub-guide-badge')].map((b) => b.textContent)
    expect(badges).toEqual(['무료', '키 사용'])
    expect(card().textContent).toContain(
      '내 Upstage 키 · 하루 한도 없음, Upstage 계정에 요금이 나갑니다',
    )
    // Solar Free stays on beside the key: its count and its [Turn off]
    expect(card().querySelector('[data-note="quota"]')).not.toBeNull()
    const off = card().querySelector('[data-action="turn-off"]')!
    const keyPart = card().querySelector('.ai-sub-own-key')!
    // [Turn off] belongs to the free part: it comes before the key block, not after it
    expect(off.compareDocumentPosition(keyPart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card().querySelector('details[data-free-solar-key]')).toBeNull()
    expect(card().querySelectorAll('[data-note="provided-by"]')).toHaveLength(1)
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="disconnect-key"]')!.click(),
    )
    expect(bridge.disconnectKey).toHaveBeenCalledOnce()
  })

  it('with the own key and Solar Free off: [Turn on] is still there', async () => {
    install(async () => ({ ok: true, status: ON }))
    const keyOnly = ownKey()
    act(() =>
      root.render(
        createElement(FreeSolarSection, {
          lang: 'ko',
          settings: { ...keyOnly, freePartnerOn: false },
        }),
      ),
    )
    await flush()
    expect(card().querySelector('[data-action="turn-on"]')).not.toBeNull()
    expect(card().querySelector('[data-action="disconnect-key"]')).not.toBeNull()
    expect(card().querySelector('[data-free-solar-start]')).not.toBeNull()
    const badges = [...card().querySelectorAll('.ai-sub-guide-badge')].map((b) => b.textContent)
    expect(badges).toEqual(['키 사용'])
  })

  it('names Upstage under the description as a plain note, before the button', async () => {
    const source = () => card().querySelector<HTMLElement>('[data-note="provided-by"]')!
    install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    expect(source().textContent).toBe('Upstage가 제공하는 무료 AI')
    expect(source().className).toBe('ai-sub-note')
    // right after the description, before the button
    expect(source().previousElementSibling!.textContent).toContain(
      card().querySelector('.ai-sub-note')!.textContent!,
    )
    // then the start part every start screen shares, then the button
    expect(source().nextElementSibling!.hasAttribute('data-free-solar-start')).toBe(true)
    expect(source().nextElementSibling!.nextElementSibling!.className).toBe('ai-sub-actions')
  })

  it('stays off and says why when turning on failed', async () => {
    install(async () => ({ ok: false, code: 'install_limit', status: OFF }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    await flush()
    expect(card().dataset.state).toBe('off')
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('설치가 너무 많아')
  })

  it('before the first turn-on: the notice, two optional boxes off, and the terms line naming [켜기]', async () => {
    const { bridge, api } = install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    const start = card().querySelector<HTMLElement>('[data-free-solar-start]')!
    const notice = start.querySelector<HTMLElement>('[data-free-solar-notice]')!
    expect(notice.tagName).toBe('DIV')
    expect(notice.textContent).toContain('수집 주체: 업스테이지')
    expect(notice.textContent).toContain('목적: Solar Free 인증, 사용 한도 관리, 부정 사용 방지')
    const consent = start.querySelector<HTMLElement>('[data-free-solar-consent]')!
    expect(consent.textContent).toContain(
      '아래 두 항목에 모두 동의해야 대화 내용을 저장합니다. 동의하지 않으면 대화 내용은 답을 만드는 데만 쓰고 저장하지 않습니다.',
    )
    expect(consent.querySelector('[data-consent="use"]')!.textContent).toContain(
      '[선택] 1. 대화 내용 활용 동의',
    )
    expect(consent.querySelector('[data-consent="use"] details')!.textContent).toContain(
      '학습에 반영된 모델은 지우지 않습니다.',
    )
    expect(consent.querySelector('[data-consent="personal"] details')!.textContent).toContain(
      '전화번호, 이메일 같은 개인정보는 가린 뒤 저장합니다.',
    )
    expect(consent.textContent).toContain(
      '설정에서 언제든 끌 수 있습니다. 끄면 그 뒤로 저장하지 않고, 5일이 지나면 저장된 원본 데이터를 지웁니다.',
    )
    expect(consent.querySelector('[data-consent-note="drive"]')!.textContent).toBe(
      '동의를 켠 동안에는 Google 드라이브 파일을 Solar Free로 보내지 않습니다.',
    )
    const boxes = [...consent.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    expect(boxes.map((b) => b.checked)).toEqual([false, false, false])
    expect(start.querySelector('[data-free-solar-terms]')!.textContent).toBe(
      '[켜기] 단추를 누르면 업스테이지 이용약관에 동의하는 것으로 봅니다.',
    )
    // the links: article 22 of the terms, the privacy policy
    await act(async () =>
      consent.querySelector<HTMLButtonElement>('[data-consent="use"] [data-page="terms"]')!.click(),
    )
    await act(async () => notice.querySelector<HTMLButtonElement>('[data-page="privacy"]')!.click())
    expect(bridge.openPage.mock.calls).toEqual([['terms'], ['privacy']])
    // turning on needs no tick
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    expect(api.enableFreeSolar).toHaveBeenCalledOnce()
    expect(bridge.setDataConsent).not.toHaveBeenCalled()
  })

  it('a box ticked before turning on is the same value Settings shows once on', async () => {
    const { bridge } = install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    await act(async () =>
      card().querySelector<HTMLInputElement>('[data-consent="all"] input')!.click(),
    )
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    // the main process now holds the ticks; the card once on reads them from there
    bridge.status.mockResolvedValue({ ...ON, dataConsent: { personal: true, use: true } })
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    await flush()
    expect(card().dataset.state).toBe('on')
    const boxes = card().querySelectorAll<HTMLInputElement>(
      '[data-free-solar-consent] input[type="checkbox"]',
    )
    expect([...boxes].map((b) => b.checked)).toEqual([true, true, true])
  })

  it('once on: the notice folds under its first sentence, the boxes stay, unticking is saved', async () => {
    const { bridge } = install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'en', settings: freeInUse() })))
    await flush()
    expect(card().querySelector('[data-free-solar-start]')).toBeNull()
    expect(card().querySelector('[data-free-solar-terms]')).toBeNull()
    const notice = card().querySelector<HTMLDetailsElement>('details[data-free-solar-notice]')!
    expect(notice.open).toBe(false)
    expect(notice.querySelector('summary')!.textContent).toBe(
      'To provide Solar Free, the following information is collected automatically, whether or not you consent.',
    )
    expect(notice.textContent).toContain('Retention period: 1 year')
    const box = (which: string) =>
      card().querySelector<HTMLInputElement>(`[data-consent="${which}"] input`)!
    await act(async () => box('personal').click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: false })
    expect(box('personal').checked).toBe(true)
    expect(box('all').checked).toBe(false)
    const note = (which: string) => card().querySelector(`[data-consent-note="${which}"]`)
    expect(note('agreed')).toBeNull()
    await act(async () => box('use').click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    expect(box('all').checked).toBe(true)
    // both ticked: the day it was agreed, in the screen language's date form
    expect(note('agreed')!.textContent).toBe('Agreed on December 12, 2026')
    expect(note('withdrawn')).toBeNull()
    // unticking is a withdrawal, saved the same way, and the card says what it means
    await act(async () => box('personal').click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: true })
    expect(box('personal').checked).toBe(false)
    expect(note('agreed')).toBeNull()
    expect(note('withdrawn')!.textContent).toBe(
      'From now on nothing is stored. The stored original data will be deleted in 5 days.',
    )
    // ticked again: the line goes
    await act(async () => box('personal').click())
    expect(note('withdrawn')).toBeNull()
  })

  it('the agreed date in Korean, and no withdrawal line before Solar Free ever had a token', async () => {
    install(async () => ({ ok: true, status: ON }), {
      ...ON,
      dataConsent: { personal: true, use: true },
      dataConsentAgreedAt: AGREED,
    })
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    expect(card().querySelector('[data-consent-note="agreed"]')!.textContent).toBe(
      '2026년 12월 12일에 동의함',
    )
    act(() => root.unmount())
    root = createRoot(host)
    // before the first turn-on (no token): ticking both and unticking says nothing about stored data
    install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    const all = () => card().querySelector<HTMLInputElement>('[data-consent="all"] input')!
    await act(async () => all().click())
    await act(async () => all().click())
    expect(card().querySelector('[data-consent-note="withdrawn"]')).toBeNull()
  })

  it('consent: the boxes start as the main process has them', async () => {
    install(async () => ({ ok: true, status: ON }), {
      ...ON,
      dataConsent: { personal: true, use: true },
    })
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    const boxes = card().querySelectorAll<HTMLInputElement>(
      '[data-free-solar-consent] input[type="checkbox"]',
    )
    expect([...boxes].map((b) => b.checked)).toEqual([true, true, true])
  })

  it('never shows a token: the bridge hands none', async () => {
    install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'en', settings: freeInUse() })))
    await flush()
    // the source line is in English too, with Upstage untranslated
    expect(card().querySelector('[data-note="provided-by"]')!.textContent).toBe(
      'Free AI provided by Upstage',
    )
    expect(host.innerHTML).not.toMatch(/ppt1\.|Bearer/)
  })
})
