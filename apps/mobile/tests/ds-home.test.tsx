// BASE2-11: the [Settings] tab inside the home, one naming for new documents, and the width and
// part rules of the home and settings screens.
import { act, type ReactNode } from 'react'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRoot, type Root } from 'react-dom/client'
import { LANGS, type Params } from '@genoffice/i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMobileClient,
  type MobileAiSettingsSnapshot,
  type MobileAppPrefs,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { MobileApp } from '../src/renderer/App'
import { EDITOR_KINDS } from '../src/renderer/editors/registry'
import { resetHomeFrameForTest } from '../src/renderer/home/frame/frameModel'
import { homeCardTitle } from '../src/renderer/home/frame/HomeCards'
import { resetHomeRuntimeForTest } from '../src/renderer/home/homeRuntime'
import { resetIncomingForTest } from '../src/renderer/home/incoming'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { translateMobile } from '../src/renderer/i18n'
import { homeCardItemsOf } from '../src/renderer/settings/sections/homeSettingsModel'
import { createEntry, pressNewDocument } from './helpers/homeEntry'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const here = dirname(fileURLToPath(import.meta.url))
const css = (path: string): string =>
  readFileSync(resolve(here, '../src/renderer', path), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')

type Call = { command: string; args?: Record<string, unknown> }

const RESTORED: MobileDocSession = {
  sessionId: 'restored-1',
  docKey: 'restored-key',
  name: 'restored.md',
  ext: 'md',
  format: 'md',
  writable: true,
  ephemeral: false,
  uriHint: 'content://restored.md',
}

const RECEIVED: MobileDocSession = {
  ...RESTORED,
  sessionId: 'received-1',
  docKey: 'received-key',
  name: 'received.md',
}

interface AppOptions {
  readonly prefs?: Partial<MobileAppPrefs>
  readonly pending?: MobileDocSession
  readonly failRead?: boolean
  /** What the restore command rejects with. */
  readonly restoreError?: unknown
  readonly deleteError?: unknown
  /** Holds the reading of a document until it resolves. */
  readonly readGate?: Promise<void>
}

function fakeTransport(options: AppOptions) {
  const calls: Call[] = []
  let prefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: true,
    ...options.prefs,
  } as MobileAppPrefs
  let pending = options.pending ?? null
  const aiSettings: MobileAiSettingsSnapshot = {
    selectedProvider: 'auto',
    modelByProvider: {},
    configuredProviders: {},
    chatgptVisible: false,
    subscriptionNoticeVersion: 0,
  }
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
          return [] as T
        case 'mobile_hwp_backup_list':
          return [
            {
              backupId: 'bk-1',
              docKey: 'k',
              originalName: 'official.hwp',
              format: 'hwp',
              createdAt: 1700000000000,
              sizeBytes: 4096,
            },
          ] as T
        case 'mobile_hwp_backup_restore':
          if (options.restoreError) throw options.restoreError
          return { ok: true, session: RESTORED } as T
        case 'mobile_hwp_backup_delete':
          if (options.deleteError) throw options.deleteError
          return { ok: true } as T
        case 'mobile_consume_pending_open_intent': {
          const next = pending
          pending = null
          return next as T
        }
        case 'mobile_home_take_incoming':
          return null as T
        case 'mobile_home_app_info':
          return { version: '0.1.0', platform: 'android', osVersion: '15' } as T
        case 'mobile_create_untitled_session':
          return {
            sessionId: 'untitled-1',
            docKey: 'untitled-key',
            name: 'Untitled.md',
            ext: 'md',
            format: 'md',
            writable: false,
            ephemeral: false,
          } as T
        case 'mobile_read_file_bytes':
          await options.readGate
          if (options.failRead) throw { code: 'USER_CANCELLED', messageKey: 'cancelled' }
          return { bytesBase64: Buffer.from('# Body', 'utf8').toString('base64') } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  return { transport, calls, receive: (session: MobileDocSession) => (pending = session) }
}

const roots: Root[] = []
const containers: HTMLElement[] = []

async function wait(ms = 60): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, ms))
  })
}

async function mount(node: ReactNode): Promise<HTMLElement> {
  const div = document.createElement('div')
  document.body.appendChild(div)
  containers.push(div)
  const root = createRoot(div)
  roots.push(root)
  await act(async () => {
    root.render(node)
  })
  await wait()
  return div
}

async function unmountAll(): Promise<void> {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
  for (const container of containers.splice(0)) container.remove()
}

async function renderApp(options: AppOptions = {}) {
  const { transport, calls, receive } = fakeTransport(options)
  const div = await mount(<MobileApp client={createMobileClient(transport)} />)
  await wait(120)
  return { div, calls, receive }
}

function byTestId(id: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="${id}"]`)
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await wait()
}

async function back(): Promise<void> {
  await act(async () => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await wait()
}

const tr = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find(
    (el) => el.getAttribute('aria-label') === name || el.textContent?.trim() === name,
  )
}

const currentTab = () =>
  document.body.querySelector('nav [aria-current="page"]')?.getAttribute('data-testid')

async function restoreBackup(): Promise<void> {
  await click(buttonNamed(tr('backupRestoreSaveAs')))
  await wait(120)
}

function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  window.dispatchEvent(new Event('resize'))
}

/** AI panel -> "open settings" while a document is open. */
async function openSettingsFromEditor(): Promise<void> {
  if (!byTestId('ai-connect-prompt')) {
    await click(byTestId('phone-view-ai-btn') ?? byTestId('phone-ai-open-btn'))
  }
  await click(byTestId('ai-connect-settings'))
}

const originalWidth = window.innerWidth

beforeEach(() => {
  // A browser answers history.back() with a popstate; jsdom does it later, so answer at once here.
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  resetHomePrefsForTest()
  resetHomeRuntimeForTest()
  resetHomeFrameForTest()
  resetIncomingForTest()
  setWidth(390)
})

afterEach(async () => {
  await unmountAll()
  vi.restoreAllMocks()
  setWidth(originalWidth)
})

describe('the settings tab', () => {
  it('draws the settings inside the home: the tabs stay and there is no [‹]', async () => {
    const { calls } = await renderApp()
    await click(byTestId('home-tab-folders'))
    calls.length = 0
    await click(byTestId('home-tab-settings'))

    expect(byTestId('mobile-home-screen')).not.toBeNull()
    expect(byTestId('mobile-settings-screen')).not.toBeNull()
    expect(byTestId('home-tab-bar')).not.toBeNull()
    expect(currentTab()).toBe('home-tab-settings')
    expect(buttonNamed(tr('back'))).toBeUndefined()
    expect(byTestId('home-fab')).toBeNull()
    expect(document.body.querySelectorAll('main')).toHaveLength(1)
    // read again on entering, as before
    const commands = calls.map((call) => call.command)
    expect(commands).toContain('mobile_get_ai_settings')
    expect(commands).toContain('mobile_hwp_backup_list')
  })

  it('keeps the rail on wide windows', async () => {
    setWidth(1280)
    await renderApp()
    await click(byTestId('home-tab-settings'))
    expect(byTestId('home-tab-rail')).not.toBeNull()
    expect(byTestId('mobile-settings-screen')).not.toBeNull()
  })

  it('Back goes to the tab before, and a sheet over the settings closes first', async () => {
    await renderApp()
    await click(byTestId('home-tab-folders'))
    await click(byTestId('home-tab-settings'))
    await click(byTestId('settings-open-about'))
    await click(byTestId('home-help-whats-new'))
    expect(byTestId('home-help-whats-new-sheet')).not.toBeNull()

    await back()
    expect(byTestId('home-help-whats-new-sheet')).toBeNull()
    expect(byTestId('settings-root')?.hidden).toBe(true)

    // a page inside goes back to the first one, and only then the tab
    await back()
    expect(byTestId('settings-root')?.hidden).toBe(false)
    expect(currentTab()).toBe('home-tab-settings')

    await back()
    expect(byTestId('mobile-settings-screen')).toBeNull()
    expect(currentTab()).toBe('home-tab-folders')
  })

  it('leaves for another tab by pressing it, and Back there does not return to settings', async () => {
    await renderApp()
    await click(byTestId('home-tab-settings'))
    await click(byTestId('home-tab-tools'))
    expect(currentTab()).toBe('home-tab-tools')
    await back()
    expect(currentTab()).toBe('home-tab-tools')
  })

  it('is not remembered as the last tab', async () => {
    await renderApp()
    await click(byTestId('home-tab-folders'))
    await click(byTestId('home-tab-settings'))
    await unmountAll()
    await renderApp()
    expect(currentTab()).toBe('home-tab-folders')
  })

  it('comes back to settings once after closing a document restored there', async () => {
    const { calls } = await renderApp()
    await click(byTestId('home-tab-folders'))
    await click(byTestId('home-tab-settings'))
    await restoreBackup()
    expect(byTestId('editor-header')?.textContent).toContain('restored')

    calls.length = 0
    await click(byTestId('editor-back-btn'))
    expect(currentTab()).toBe('home-tab-settings')
    expect(byTestId('mobile-settings-screen')).not.toBeNull()
    expect(calls.map((call) => call.command)).toContain('mobile_get_ai_settings')
    await back()
    expect(currentTab()).toBe('home-tab-folders')

    // used once: the next document goes back to its own tab
    await click(byTestId('home-tab-recent'))
    await pressNewDocument(document.body, 'md', click)
    await click(byTestId('editor-back-btn'))
    expect(currentTab()).toBe('home-tab-recent')
  })

  it('forgets the place when another document replaces the restored one', async () => {
    const { div } = await renderApp()
    await click(byTestId('home-tab-settings'))
    await restoreBackup()
    expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
    // settings over a document is the Back screen; restoring there is an ordinary open
    await openSettingsFromEditor()
    await restoreBackup()
    await click(byTestId('editor-back-btn'))
    expect(currentTab()).toBe('home-tab-recent')
  })

  it('stays on settings when the restored document does not open', async () => {
    await renderApp({ failRead: true })
    await click(byTestId('home-tab-settings'))
    await restoreBackup()
    expect(byTestId('editor-header')).toBeNull()
    expect(currentTab()).toBe('home-tab-settings')
    expect(byTestId('mobile-settings-screen')).not.toBeNull()
  })

  describe('backups that cannot be restored', () => {
    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => rejections.push(reason)
    beforeEach(() => {
      rejections.length = 0
      process.on('unhandledRejection', onRejection)
    })
    afterEach(() => {
      process.off('unhandledRejection', onRejection)
    })

    it('says nothing when the place to save was not picked', async () => {
      await renderApp({ restoreError: { code: 'USER_CANCELLED', messageKey: 'cancelled' } })
      await click(byTestId('home-tab-settings'))
      await restoreBackup()
      expect(byTestId('mobile-toast')).toBeNull()
      expect(currentTab()).toBe('home-tab-settings')
      expect(rejections).toEqual([])
    })

    it.each(['tab', 'editor'] as const)('reports a failed restore (%s)', async (from) => {
      await renderApp({ restoreError: { code: 'IO_ERROR', messageKey: 'mobile.file.writeFailed' } })
      if (from === 'tab') await click(byTestId('home-tab-settings'))
      else {
        await pressNewDocument(document.body, 'md', click)
        await openSettingsFromEditor()
      }
      await restoreBackup()
      expect(byTestId('mobile-toast')?.textContent).toBe(tr('homeActFailed'))
      expect(byTestId('mobile-settings-screen')).not.toBeNull()
      expect(rejections).toEqual([])
    })

    it('reports a failed delete', async () => {
      await renderApp({ deleteError: { code: 'IO_ERROR', messageKey: 'mobile.file.writeFailed' } })
      await click(byTestId('home-tab-settings'))
      await click(buttonNamed(tr('backupDelete')))
      await click(byTestId('home-set-confirm')!.querySelectorAll<HTMLElement>('button')[1])
      expect(byTestId('mobile-toast')?.textContent).toBe(tr('homeActFailed'))
      expect(rejections).toEqual([])
    })
  })

  it('covers the settings tab while a received document opens', async () => {
    let open = () => {}
    const readGate = new Promise<void>((done) => {
      open = done
    })
    const { div, receive } = await renderApp({ readGate })
    await click(byTestId('home-tab-settings'))
    receive(RECEIVED)
    await act(async () => {
      window.dispatchEvent(new Event('ieum:incoming-document'))
    })
    await wait()
    expect(byTestId('mobile-settings-screen')).not.toBeNull()
    expect(byTestId('home-run-opening')?.textContent).toContain(RECEIVED.name)
    open()
    await wait(120)
    expect(byTestId('home-run-opening')).toBeNull()
    expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
  })

  it('keeps the welcome guide waiting while the settings tab shows', async () => {
    let open = () => {}
    const readGate = new Promise<void>((done) => {
      open = done
    })
    // the received document is cancelled, so the guide waits until the home shows again
    await renderApp({ prefs: { firstRunDone: false }, pending: RECEIVED, failRead: true, readGate })
    await click(byTestId('home-tab-settings'))
    open()
    await wait(120)
    expect(byTestId('home-run-first')).toBeNull()
    await click(byTestId('home-tab-recent'))
    expect(byTestId('home-run-first')).not.toBeNull()
  })

  it('keeps "what\'s new" waiting while the settings tab shows', async () => {
    await renderApp({ prefs: { firstRunDone: true, lastSeenVersion: '0.0.1' } })
    const sheet = () => byTestId('home-help-whats-new-sheet')
    expect(sheet()).not.toBeNull()
    await act(async () => {
      byTestId('home-tab-settings')?.click()
    })
    await wait()
    expect(sheet()).toBeNull()
    await click(byTestId('home-tab-recent'))
    expect(sheet()).not.toBeNull()
  })

  it('says which help rows open a dialog', async () => {
    await renderApp()
    await click(byTestId('home-tab-settings'))
    for (const id of ['home-help-feedback', 'home-help-whats-new']) {
      expect(byTestId(id)?.getAttribute('aria-haspopup')).toBe('dialog')
    }
    expect(byTestId('home-help-replay')?.hasAttribute('aria-haspopup')).toBe(false)
  })

  it('"show the welcome guide again" goes to [Recent] and shows the guide there', async () => {
    const { calls } = await renderApp({ prefs: { firstRunDone: true } })
    await click(byTestId('home-tab-folders'))
    await click(byTestId('home-tab-settings'))
    await click(byTestId('home-help-replay'))
    expect(currentTab()).toBe('home-tab-recent')
    expect(byTestId('mobile-settings-screen')).toBeNull()
    expect(byTestId('home-run-first')).not.toBeNull()
    expect(
      calls.some((c) => c.command === 'mobile_set_app_prefs' && c.args?.firstRunDone === false),
    ).toBe(true)
  })

  it('shows the guide again even when the app started with a document that did not open', async () => {
    await renderApp({ prefs: { firstRunDone: true }, pending: RECEIVED, failRead: true })
    expect(byTestId('mobile-home-screen')).not.toBeNull()
    await click(byTestId('home-tab-settings'))
    await click(byTestId('home-help-replay'))
    expect(byTestId('home-run-first')).not.toBeNull()
  })
})

describe('settings opened while a document is open', () => {
  it('is a Back screen that returns to the document', async () => {
    const { div } = await renderApp()
    await pressNewDocument(document.body, 'md', click)
    await openSettingsFromEditor()
    expect(byTestId('mobile-settings-screen')).not.toBeNull()
    expect(byTestId('mobile-home-screen')).toBeNull()
    expect(byTestId('home-tab-bar')).toBeNull()
    expect(buttonNamed(tr('back'))).toBeDefined()
    await back()
    expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
  })

  it('a document restored there closes to the last home tab', async () => {
    await renderApp()
    await click(byTestId('home-tab-folders'))
    await click(byTestId('home-fab'))
    await click(byTestId('home-create-md'))
    await openSettingsFromEditor()
    await restoreBackup()
    expect(byTestId('editor-header')?.textContent).toContain('restored')
    await click(byTestId('editor-back-btn'))
    expect(currentTab()).toBe('home-tab-folders')
  })

  it('"show the welcome guide again" returns to the document and leaves it open', async () => {
    const { div } = await renderApp({ prefs: { firstRunDone: true } })
    await pressNewDocument(document.body, 'md', click)
    await openSettingsFromEditor()
    await click(byTestId('home-help-replay'))
    expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
    expect(byTestId('home-run-first')).toBeNull()
    await click(byTestId('editor-back-btn'))
    expect(byTestId('home-run-first')).not.toBeNull()
  })
})

describe('names of new documents', () => {
  it('follow one pattern in every language, without the extension', () => {
    const items = homeCardItemsOf(EDITOR_KINDS)
    expect(items.map((item) => item.id)).toEqual(
      expect.arrayContaining(['hwp', 'docx', 'md', 'xlsx', 'html', 'pdf']),
    )
    for (const lang of LANGS) {
      const t = (key: Parameters<typeof translateMobile>[1], params?: Params) =>
        translateMobile(lang, key, params)
      const [before, after] = t('homeNewKind', { name: '\u0000' }).split('\u0000')
      expect(`${before}${after}`.trim(), lang).not.toBe('')
      const names = items.map((item) => homeCardTitle(item, t))
      expect(new Set(names).size, lang).toBe(names.length)
      for (const name of names) {
        expect(name.startsWith(before) && name.endsWith(after), `${lang}: ${name}`).toBe(true)
        expect(name, lang).not.toMatch(/\.[a-z]{2,}/)
      }
    }
  })

  it('name the document, not its editor', () => {
    const items = homeCardItemsOf(EDITOR_KINDS)
    const name = (lang: 'ko' | 'en', id: string) =>
      homeCardTitle(
        items.find((item) => item.id === id) ?? items[0],
        (key: Parameters<typeof translateMobile>[1], params?: Params) =>
          translateMobile(lang, key, params),
      )
    expect(['hwp', 'docx', 'md', 'xlsx', 'html', 'pdf'].map((id) => name('ko', id))).toEqual([
      '새 한글',
      '새 Word',
      '새 마크다운',
      '새 엑셀',
      '새 HTML',
      '새 PDF',
    ])
    expect(name('en', 'pdf')).toBe('New PDF')
  })

  it('name every tile of the create sheet, the one way in to a new document', async () => {
    await renderApp()
    // no card row on the home: new documents start from the create sheet only
    expect(document.body.querySelector('[data-testid^="home-new-"]')).toBeNull()
    await click(createEntry(document.body))
    expect(byTestId('home-create-md')?.textContent).toBe('새 마크다운.md')
    for (const id of ['hwp', 'docx', 'md', 'xlsx', 'html', 'pdf']) {
      expect(byTestId(`home-create-${id}`)?.textContent).toMatch(/^새 /)
    }
  })
})

describe('parts and widths', () => {
  it('gives every settings card a heading outside it, the first one too', async () => {
    await renderApp()
    await click(byTestId('home-tab-settings'))
    const cards = [...document.body.querySelectorAll('.mobile-set-card')]
    expect(cards.length).toBeGreaterThanOrEqual(5)
    for (const card of cards) {
      expect(card.previousElementSibling?.matches('h2.mobile-section-heading')).toBe(true)
    }
    expect(cards[0].previousElementSibling?.textContent).toBe(tr('homeSetAiGroup'))
  })

  it('draws the empty lists as the one empty state', async () => {
    await renderApp()
    for (const open of [
      () => null,
      () => click(byTestId('home-chip-favorites')),
      () => click(byTestId('home-tab-folders')),
    ]) {
      await open()
      const state = document.body.querySelector('.mobile-empty-state')
      expect(state?.querySelector('h2.ds-empty-title')?.textContent).toBeTruthy()
      expect(state?.querySelector('.mobile-empty-icon svg')?.getAttribute('width')).toBe('32')
    }
  })

  it('follows the side of the rail for the safe areas', () => {
    const rules = [...css('home/frame/homeFrame.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    const of = (selector: string) =>
      rules.filter(([, s]) => s.trim() === selector).map(([, , body]) => body)
    expect(of('.home-frame').join()).toMatch(
      /--home-safe-start: var\(--m-safe-left\);\s+--home-safe-end: var\(--m-safe-right\)/,
    )
    expect(of("html[dir='rtl'] .home-frame").join()).toMatch(
      /--home-safe-start: var\(--m-safe-right\);\s+--home-safe-end: var\(--m-safe-left\)/,
    )
    expect(of('.home-frame-tabs-rail').join()).toContain('var(--home-safe-start)')
    const rail = rules.filter(([, s]) => /data-layout='rail'\] \.home-frame-(body|panel)/.test(s))
    expect(rail.length).toBeGreaterThanOrEqual(2)
    for (const [, selector, body] of rail) {
      expect(body, selector).toContain('padding-inline-start:')
      expect(body, selector).toMatch(/padding-inline-end:[^;]*var\(--home-safe-end\)/)
      expect(body, selector).not.toMatch(/padding-(?:left|right):/)
    }
  })

  it('caps the home, folders, tools and settings at the content width from 840px up', () => {
    const rules = [
      ...css('home/frame/homeFrame.css').matchAll(/([^{}]+)\{([^{}]*--m-content-max[^{}]*)\}/g),
      ...css('styles/m-settings.css').matchAll(/([^{}]+)\{([^{}]*--m-content-max[^{}]*)\}/g),
    ]
    for (const target of ['.home-frame-body', '.home-frame-panel', '.mobile-settings-body']) {
      for (const size of ['expanded', 'large']) {
        const rule = rules.find(([, selector]) =>
          selector
            .split(',')
            .some((part) => part.includes(`data-window='${size}'`) && part.includes(target)),
        )
        expect(rule?.[2], `${size} ${target}`).toMatch(
          /padding-(?:left|inline-start):.*padding-(?:right|inline-end):/s,
        )
      }
    }
    for (const [, selector] of rules) expect(selector).not.toMatch(/compact|medium/)
  })
})
