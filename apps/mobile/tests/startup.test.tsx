import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMobileClient,
  type MobileAppPrefs,
  type RecentDocEntry,
} from '@genoffice/mobile-bridge/transport'
import { MobileApp } from '../src/renderer/App'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { DEFAULT_PREFS } from '../src/renderer/settings/defaultPrefs'
import { STARTUP_LANG_KEY, STARTUP_THEME_KEY, STARTUP_TIMEOUT_MS } from '../src/renderer/startup'

const storedPrefs: MobileAppPrefs = {
  ...DEFAULT_PREFS,
  lang: 'en',
  theme: 'dark',
  firstRunDone: true,
}
const recent: RecentDocEntry = {
  id: 'recent-1',
  docKey: 'doc-1',
  name: 'Startup notes.md',
  format: 'md',
  openedAt: Date.now(),
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('mobile startup', () => {
  let container: HTMLElement
  let splash: HTMLElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    resetHomePrefsForTest()
    localStorage.setItem(STARTUP_THEME_KEY, 'light')
    localStorage.setItem(STARTUP_LANG_KEY, 'ko')
    document.documentElement.dataset.launching = ''
    document.documentElement.dataset.launchTheme = 'light'
    splash = document.createElement('div')
    splash.id = 'launch-splash'
    container = document.createElement('div')
    document.body.append(splash, container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    splash.remove()
    for (const attr of [
      'data-launching',
      'data-launch-theme',
      'data-launch-min-ms',
      'data-theme',
    ]) {
      document.documentElement.removeAttribute(attr)
    }
    localStorage.removeItem(STARTUP_THEME_KEY)
    localStorage.removeItem(STARTUP_LANG_KEY)
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    resetHomePrefsForTest()
  })

  async function mount(prefs: Promise<MobileAppPrefs>, recents: Promise<RecentDocEntry[]>) {
    const client = createMobileClient({
      async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
        switch (command) {
          case 'mobile_get_app_prefs':
            return (await prefs) as T
          case 'mobile_set_app_prefs':
            return { ...(await prefs), ...args } as T
          case 'mobile_list_recent_docs':
            return (await recents) as T
          case 'mobile_recovery_list':
            return await new Promise<T>(() => {})
          case 'mobile_hwp_backup_list':
            return [] as T
          case 'mobile_chatgpt_status':
            return { state: 'hidden' } as T
          case 'mobile_get_ai_settings':
            return {
              selectedProvider: 'auto',
              modelByProvider: {},
              configuredProviders: {},
              chatgptVisible: false,
              subscriptionNoticeVersion: 0,
            } as T
          case 'mobile_consume_pending_open_intent':
            return null as T
          default:
            return {} as T
        }
      },
      async listen() {
        return () => {}
      },
    })
    await act(async () => {
      root.render(
        <StrictMode>
          <MobileApp client={client} />
        </StrictMode>,
      )
    })
  }

  it.each(['settings', 'recent documents'] as const)(
    'keeps the splash up until %s arrive',
    async (last) => {
      const prefs = deferred<MobileAppPrefs>()
      const recents = deferred<RecentDocEntry[]>()
      await mount(prefs.promise, recents.promise)
      await act(async () => {
        if (last === 'settings') recents.resolve([recent])
        else prefs.resolve(storedPrefs)
      })
      expect(container.childElementCount).toBe(0)
      expect(splash.classList.contains('is-leaving')).toBe(false)

      await act(async () => {
        prefs.resolve(storedPrefs)
        recents.resolve([recent])
      })
      expect(container.textContent).toContain(recent.name)
      expect(document.documentElement.dataset.theme).toBe('dark')
      expect(localStorage.getItem(STARTUP_THEME_KEY)).toBe('dark')
      expect(localStorage.getItem(STARTUP_LANG_KEY)).toBe('en')
      expect(splash.classList.contains('is-leaving')).toBe(true)
      splash.dispatchEvent(new Event('transitionend'))
      expect(document.getElementById('launch-splash')).toBeNull()
      expect(document.documentElement.hasAttribute('data-launching')).toBe(false)
    },
  )

  it('opens with defaults at the deadline and removes the splash even without a transition event', async () => {
    const prefs = deferred<MobileAppPrefs>()
    const recents = deferred<RecentDocEntry[]>()
    await mount(prefs.promise, recents.promise)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STARTUP_TIMEOUT_MS - 1)
    })
    expect(container.childElementCount).toBe(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(container.childElementCount).toBeGreaterThan(0)
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem(STARTUP_THEME_KEY)).toBe('light')
    expect(localStorage.getItem(STARTUP_LANG_KEY)).toBe('ko')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    expect(document.getElementById('launch-splash')).toBeNull()
    await act(async () => {
      recents.resolve([recent])
    })
    expect(container.textContent).not.toContain(recent.name)
  })

  it('keeps the splash up to its minimum time when the home is ready early', async () => {
    document.documentElement.dataset.launchMinMs = '1500'
    vi.spyOn(performance, 'now').mockReturnValue(400)
    await mount(Promise.resolve(storedPrefs), Promise.resolve([recent]))
    expect(container.textContent).toContain(recent.name)
    expect(splash.classList.contains('is-leaving')).toBe(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1099)
    })
    expect(splash.classList.contains('is-leaving')).toBe(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(splash.classList.contains('is-leaving')).toBe(true)
    splash.dispatchEvent(new Event('transitionend'))
    expect(document.getElementById('launch-splash')).toBeNull()
    expect(document.documentElement.hasAttribute('data-launch-min-ms')).toBe(false)
  })

  it('does not wait longer when the home is ready after the minimum', async () => {
    document.documentElement.dataset.launchMinMs = '1000'
    vi.spyOn(performance, 'now').mockReturnValue(1800)
    await mount(Promise.resolve(storedPrefs), Promise.resolve([recent]))
    expect(splash.classList.contains('is-leaving')).toBe(true)
  })

  it('remembers the language after the user saves a different language in Settings', async () => {
    await mount(Promise.resolve(storedPrefs), Promise.resolve([recent]))
    expect(localStorage.getItem(STARTUP_LANG_KEY)).toBe('en')
    const settings = container.querySelector<HTMLButtonElement>('[data-testid="home-tab-settings"]')
    expect(settings).not.toBeNull()
    await act(async () => settings!.click())
    const select = container.querySelector<HTMLSelectElement>(
      '[data-testid="settings-lang-select"]',
    )
    expect(select).not.toBeNull()
    await act(async () => {
      select!.value = 'tr'
      select!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(localStorage.getItem(STARTUP_LANG_KEY)).toBe('tr')
    expect(localStorage.getItem(STARTUP_THEME_KEY)).toBe('dark')
  })
})
