/** @vitest-environment jsdom */
// Solar Free in the AI pane and the first-run guide (design 3, 4, 5 and 1): the
// model chip's count once few requests are left, the day-over notice with the
// person's own Upstage key, and the guide's Solar Free answer.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FREE_PARTNER_ID,
  FREE_SOLAR_BRIDGE_KEY,
  normalizeAiSettings,
} from '@genoffice/ai-provider/browser'
import type { AiSettings, FreePartnerStatus } from '@genoffice/ai-provider/browser'
import { AiModelPicker, type AiModelPickerBridge } from '../src/AiModelPicker'
import { AiBlockedNotice } from '../src/AiBlockedNotice'
import { AiConnectGuide } from '../src/AiConnectGuide'
import { FREE_SOLAR_KEY_DONE_MS } from '../src/FreeSolarKeyRow'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>

function status(remaining: number): FreePartnerStatus {
  return { on: true, ready: true, busy: false, quota: { limit: 100, remaining, resetsAt: 4e12 } }
}

/** a fake `window.ieumFreeSolar`, as every preload installs it */
function installBridge(current: FreePartnerStatus, connect = vi.fn(async () => ({ ok: true }))) {
  const bridge = {
    status: vi.fn(async () => current),
    onChanged: vi.fn(() => () => undefined),
    connectKey: connect,
    disconnectKey: vi.fn(async () => undefined),
    openKeyPage: vi.fn(async () => undefined),
    openSettings: vi.fn(async () => undefined),
    setDataConsent: vi.fn(async (consent: { personal: boolean; use: boolean }) => ({
      ...current,
      ...(consent.personal || consent.use ? { dataConsent: consent } : {}),
    })),
    openPage: vi.fn(async () => undefined),
  }
  ;(globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY] = bridge
  return bridge
}

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the model chip', () => {
  const settings = (): AiSettings => ({
    ...normalizeAiSettings({ providers: {} }),
    provider: FREE_PARTNER_ID,
    freePartnerOn: true,
  })
  const bridge: AiModelPickerBridge = {
    getSettings: async () => settings(),
    setSettings: async () => undefined,
  }
  const render = async () => {
    await act(async () => {
      root.render(createElement(AiModelPicker, { bridge, lang: 'ko', subscriptionStatuses: {} }))
    })
    await flush()
    return host.querySelector<HTMLButtonElement>('.ai-model-chip')!
  }

  it('shows only the name while many requests are left', async () => {
    installBridge(status(90))
    const chip = await render()
    expect(chip.textContent).toBe('Solar Free')
  })

  it('keeps the name whole: no key mark, and only this chip is held from shortening', async () => {
    installBridge(status(18))
    const chip = await render()
    expect(chip.querySelector('.gs-provider-logo')).toBeNull()
    expect(chip.closest('.ai-model-picker')!.hasAttribute('data-whole-name')).toBe(true)
    const css = readFileSync(join(__dirname, '../src/ai-model-picker.css'), 'utf8')
    // the picker and the chip do not shrink, and the text is not cut with an ellipsis
    expect(css).toMatch(/\.ai-model-picker\[data-whole-name\] \{\s*flex-shrink: 0;/)
    expect(css).toMatch(
      /\.ai-model-picker\[data-whole-name\] \.ai-model-chip \{\s*flex-shrink: 0;\s*max-width: none;/,
    )
    expect(css).toMatch(
      /\.ai-model-picker\[data-whole-name\] \.ai-model-chip-text \{\s*overflow: visible;\s*text-overflow: clip;/,
    )
    // the shared rule that shortens every other name is unchanged
    expect(css).toMatch(
      /\.ai-model-chip-text \{\s*min-width: 0;\s*overflow: hidden;\s*text-overflow: ellipsis;/,
    )
  })

  it('leaves any other provider to shorten as before, with its mark', async () => {
    const other: AiModelPickerBridge = {
      getSettings: async () => {
        const s = normalizeAiSettings({ providers: {} })
        s.provider = 'openai'
        s.providers.openai = { apiKey: 'sk-test', model: 'gpt-5.5' }
        return s
      },
      setSettings: async () => undefined,
    }
    await act(async () => {
      root.render(
        createElement(AiModelPicker, { bridge: other, lang: 'ko', subscriptionStatuses: {} }),
      )
    })
    await flush()
    const chip = host.querySelector<HTMLButtonElement>('.ai-model-chip')!
    expect(chip.closest('.ai-model-picker')!.hasAttribute('data-whole-name')).toBe(false)
    expect(chip.querySelector('.gs-provider-logo')).not.toBeNull()
  })

  it('adds the count at 20 or fewer, with the sentence on hover and for screen readers', async () => {
    installBridge(status(18))
    const chip = await render()
    expect(chip.textContent).toBe('Solar Free · 18')
    expect(chip.getAttribute('data-tip')).toBe('오늘 무료 대화 18회 남음')
    expect(chip.getAttribute('aria-label')).toContain('Solar Free, 오늘 무료 대화 18회 남음')
  })
})

describe('the day-over notice', () => {
  const render = (onContinueWith = vi.fn()) => {
    act(() =>
      root.render(
        createElement(AiBlockedNotice, {
          kind: 'free-ai',
          provider: FREE_PARTNER_ID,
          freeCode: 'daily_limit',
          resetsAt: new Date(2026, 11, 12, 0, 0).getTime(),
          settings: normalizeAiSettings({ providers: {} }),
          statuses: {},
          lang: 'ko',
          onContinueWith,
        }),
      ),
    )
    return onContinueWith
  }
  const type = (value: string) => {
    const input = host.querySelector<HTMLInputElement>('.ai-sub-key-input')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    return input
  }
  const press = (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click())

  it('says the day is over in two sentences, with the key row and other AI settings', async () => {
    const bridge = installBridge(status(0))
    render()
    await flush()
    expect(host.querySelector('.ai-sub-blocked-reason')!.textContent).toMatch(
      /^오늘 쓸 수 있는 Solar Free 대화 100회를 다 썼습니다\. .+부터 다시 무료로 쓸 수 있습니다\.$/,
    )
    expect(host.textContent).toContain('Upstage API 키')
    expect(host.textContent).toContain('Upstage 계정에 요금이 나갑니다')
    await press('[data-action="make-key"]')
    expect(bridge.openKeyPage).toHaveBeenCalled()
    await press('[data-action="other-ai-settings"]')
    expect(bridge.openSettings).toHaveBeenCalled()
    // no other subscription is offered here: the key row is the way on
    expect(host.querySelector('[data-action="continue-with"]')).toBeNull()
  })

  it('connects the key, shows the check, then runs again on the key provider', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const bridge = installBridge(status(0))
    const onContinueWith = render()
    type('up_valid_key_123')
    await press('[data-action="connect-key"]')
    await flush()
    expect(bridge.connectKey).toHaveBeenCalledWith('up_valid_key_123')
    expect(host.querySelector('.ai-sub-key-check')).not.toBeNull()
    expect(host.querySelector('.ai-sub-key-ok')!.textContent).toBe('연결됨')
    expect(onContinueWith).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(FREE_SOLAR_KEY_DONE_MS)
    })
    expect(onContinueWith).toHaveBeenCalledExactlyOnceWith('upstage')
  })

  it('keeps what was typed and says so under the field when the key is refused', async () => {
    installBridge(
      status(0),
      vi.fn(async () => ({ ok: false as const, reason: 'invalid' as const })),
    )
    const onContinueWith = render()
    const input = type('up_wrong')
    await press('[data-action="connect-key"]')
    await flush()
    expect(input.value).toBe('up_wrong')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(host.querySelector('[role="alert"].ai-sub-detail')!.textContent).toBe(
      '이 키는 쓸 수 없습니다. 복사한 키가 맞는지 확인하세요.',
    )
    expect(onContinueWith).not.toHaveBeenCalled()
  })

  it('falls back to the plain notice in a host without the bridge', () => {
    render()
    expect(host.querySelector('.ai-sub-key')).toBeNull()
    expect(host.querySelector('.ai-sub-blocked-reason')!.textContent).toContain(
      '오늘의 무료 대화를 모두 썼습니다',
    )
  })
})

describe("the first-run guide's Solar Free answer", () => {
  const render = (solar: { on: boolean; busy: boolean; onStart: () => void }) =>
    act(() =>
      root.render(
        createElement(AiConnectGuide, {
          statuses: {},
          lang: 'ko',
          solar,
          onChooseFree: vi.fn(),
          onInstall: vi.fn(),
          onUpdate: vi.fn(),
          onLogin: vi.fn(),
          onCancelLogin: vi.fn(),
          onRecheck: vi.fn(),
          onAcceptMetered: vi.fn(),
          onOpenInstallHelp: vi.fn(),
        }),
      ),
    )
  const paths = () =>
    [...host.querySelectorAll<HTMLElement>('.ai-sub-guide-path')].map((el) => el.dataset.path)

  it('comes first, opens the notice, the boxes and the terms line, and turns on only from its button', async () => {
    const bridge = installBridge({ on: false, ready: false, busy: false })
    const onStart = vi.fn()
    render({ on: false, busy: false, onStart })
    expect(paths()[0]).toBe('solar')
    expect(paths().at(-1)).toBe('free')
    const solar = host.querySelector<HTMLButtonElement>('[data-path="solar"]')!
    expect(solar.textContent).toContain('Solar Free로 시작')
    expect(solar.textContent).toContain('선택 동의를 하지 않으면 대화 내용을 저장하지 않습니다')
    expect(solar.textContent).not.toContain('학습에 쓰이지 않습니다')
    const source = solar.querySelector<HTMLElement>('[data-note="provided-by"]')!
    expect(source.textContent).toBe('Upstage가 제공하는 무료 AI')
    expect(source.className).toBe('ai-sub-guide-path-body')
    expect(solar.querySelector('.ai-sub-guide-badge')).toBeNull()
    expect(host.querySelector('[data-free-solar-start]')).toBeNull()
    act(() => solar.click())
    await flush()
    expect(onStart).not.toHaveBeenCalled()
    expect(solar.getAttribute('aria-expanded')).toBe('true')
    const start = host.querySelector<HTMLElement>('[data-free-solar-start]')!
    const notice = start.querySelector<HTMLElement>('[data-free-solar-notice]')!
    expect(notice.textContent).toContain('수집 주체: 업스테이지')
    expect(notice.textContent).toContain('항목: 접속 정보(IP), 앱 설치 토큰, 서비스 이용 기록')
    expect(notice.textContent).toContain('보유 기간: 1년')
    expect(notice.querySelector('input')).toBeNull()
    const boxes = [...start.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    expect(boxes).toHaveLength(3)
    expect(boxes.every((box) => !box.checked)).toBe(true)
    expect(start.querySelector('[data-free-solar-terms]')!.textContent).toBe(
      '[Solar Free로 시작] 단추를 누르면 업스테이지 이용약관에 동의하는 것으로 봅니다.',
    )
    act(() => start.querySelector<HTMLButtonElement>('[data-free-solar-terms] button')!.click())
    expect(bridge.openPage).toHaveBeenCalledWith('terms')
    // starting needs no tick
    act(() => host.querySelector<HTMLButtonElement>('[data-action="start-solar"]')!.click())
    expect(onStart).toHaveBeenCalledOnce()
    expect(bridge.setDataConsent).not.toHaveBeenCalled()
    expect(host.querySelector('[data-path="free"]')!.textContent).toContain('다른 무료 AI 연결')
  })

  it('a tick on the start screen is saved through the bridge at once; "all" ticks both', async () => {
    const bridge = installBridge({ on: false, ready: false, busy: false })
    render({ on: false, busy: false, onStart: vi.fn() })
    act(() => host.querySelector<HTMLButtonElement>('[data-path="solar"]')!.click())
    await flush()
    const box = (which: string) =>
      host.querySelector<HTMLInputElement>(`[data-consent="${which}"] input`)!
    await act(async () => box('use').click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: true })
    expect(box('use').checked).toBe(true)
    expect(box('all').checked).toBe(false)
    await act(async () => box('all').click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    expect(box('personal').checked).toBe(true)
    await act(async () => box('all').click())
    expect(bridge.setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: false })
    expect(box('use').checked).toBe(false)
  })

  it('without a bridge (an older preload) pressing the answer starts it as before', () => {
    const onStart = vi.fn()
    render({ on: false, busy: false, onStart })
    act(() => host.querySelector<HTMLButtonElement>('[data-path="solar"]')!.click())
    expect(onStart).toHaveBeenCalledOnce()
  })

  it('says connected once on, and pressing it again starts nothing', () => {
    const onStart = vi.fn()
    render({ on: true, busy: false, onStart })
    const solar = host.querySelector<HTMLButtonElement>('[data-path="solar"]')!
    expect(solar.querySelector('.ai-sub-guide-badge')!.textContent).toBe('연결됨')
    act(() => solar.click())
    expect(onStart).not.toHaveBeenCalled()
  })
})
