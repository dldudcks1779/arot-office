import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileAppPrefsPatch,
  MobileChatGptStatus,
  MobileClient,
} from '@genoffice/mobile-bridge/transport'
import type { EditorKind } from '../src/renderer/editors/editorKind'
import type { HomeHost } from '../src/renderer/home/homeHost'
import {
  resetHomeRuntimeForTest,
  setActiveDocKey,
  setHomeRuntime,
} from '../src/renderer/home/homeRuntime'
import {
  getHomePrefs,
  resetHomePrefsForTest,
  updateHomePrefs,
} from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { homeStrings } from '../src/renderer/i18n/home'
import { SettingsScreen, type SettingsScreenProps } from '../src/renderer/settings/SettingsScreen'
import {
  homeCardItemsOf,
  moveCardItem,
  visibleCardOrder,
} from '../src/renderer/settings/sections/homeSettingsModel'
import { availablePage, parentPage } from '../src/renderer/settings/settingsPages'

// Pin the editor registry to the base kinds (HWP, Markdown) like tests/open-gate.test.tsx, so kinds
// other tracks register do not change the card rows and the "all editors off" rule tested here.
vi.mock('../src/renderer/editors/registry', async () => {
  const { hwpEditorKind } = await import('../src/renderer/editors/hwpKind')
  const { markdownEditorKind } = await import('../src/renderer/editors/markdownKind')
  const kinds = [hwpEditorKind, markdownEditorKind]
  return {
    EDITOR_KINDS: kinds,
    findEditorKind: (format: string) =>
      kinds.find((kind) => (kind.formats as readonly string[]).includes(format)) ?? null,
    openableExtensions: () => kinds.flatMap((kind) => kind.openExtensions),
  }
})

const ko = homeStrings.ko

const prefs: MobileAppPrefs = {
  lang: 'ko',
  theme: 'system',
  hwpDefaultFormat: 'hwpx',
  aiEnabled: false,
}

const aiSettings: MobileAiSettingsSnapshot = {
  selectedProvider: 'openrouter',
  modelByProvider: {},
  configuredProviders: {},
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
}

const chatgptStatus: MobileChatGptStatus = { state: 'signed-out' } as MobileChatGptStatus

function props(overrides: Partial<SettingsScreenProps> = {}): SettingsScreenProps {
  return {
    prefs,
    aiSettings,
    chatgptStatus,
    backups: [],
    onBack: () => {},
    onUpdatePrefs: () => {},
    onSelectProvider: () => {},
    onValidateAndSaveKey: async () => {},
    onRemoveKey: async () => {},
    onChatgptSignIn: async () => {},
    onChatgptSignOut: async () => {},
    onRestoreBackup: async () => {},
    onDeleteBackup: async () => {},
    ...overrides,
  }
}

type Answer = (args: Record<string, unknown> | undefined) => unknown

interface FakeHost {
  readonly host: HomeHost
  readonly invoke: ReturnType<typeof vi.fn>
  readonly setAppPrefs: ReturnType<typeof vi.fn>
  readonly refreshHome: ReturnType<typeof vi.fn>
  readonly showToast: ReturnType<typeof vi.fn>
  calls(command: string): Array<Record<string, unknown> | undefined>
}

/** A runtime host whose backend answers the home commands from `answers` ({ok:true} otherwise). */
function fakeHost(answers: Record<string, Answer> = {}): FakeHost {
  let stored: Record<string, unknown> = { ...prefs }
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    const answer = answers[command]
    return answer ? answer(args) : { ok: true }
  })
  const setAppPrefs = vi.fn(async (patch: MobileAppPrefsPatch) => {
    stored = { ...stored, ...patch }
    return { ...stored }
  })
  const getAppPrefs = vi.fn(async () => ({ ...stored }))
  const client = { transport: { invoke }, getAppPrefs, setAppPrefs } as unknown as MobileClient
  const refreshHome = vi.fn(async () => {})
  const showToast = vi.fn()
  const host: HomeHost = {
    client,
    openSession: async () => {},
    createNew: async () => {},
    showToast,
    refreshHome,
    openSettings: () => {},
  }
  return {
    host,
    invoke,
    setAppPrefs,
    refreshHome,
    showToast,
    calls: (command) =>
      invoke.mock.calls
        .filter((call) => call[0] === command)
        .map((call) => call[1] as Record<string, unknown> | undefined),
  }
}

const mounted: Array<{ root: Root; container: HTMLElement }> = []

function render(overrides: Partial<SettingsScreenProps> = {}): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <SettingsScreen {...props(overrides)} />
      </MobileLocaleProvider>,
    )
  })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
  })
}

function click(el: Element | null | undefined): void {
  if (!el) throw new Error('element not found')
  act(() => {
    ;(el as HTMLElement).click()
  })
}

function byTestId<T extends Element = HTMLElement>(root: ParentNode, id: string): T | null {
  return root.querySelector<T>(`[data-testid="${id}"]`)
}

function buttonByName(root: ParentNode, name: string): HTMLButtonElement | null {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
  return (
    buttons.find((b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name) ??
    null
  )
}

function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key]))
}

beforeEach(() => {
  resetHomePrefsForTest()
  resetHomeRuntimeForTest()
})

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()
    if (!entry) break
    act(() => entry.root.unmount())
    entry.container.remove()
  }
  resetHomeRuntimeForTest()
  resetHomePrefsForTest()
})

describe('settings: editors', () => {
  it('saves editorsOff at once when an editor switch moves', async () => {
    const fake = fakeHost()
    setHomeRuntime(fake.host)
    const el = render()
    await flush()

    const hwp = byTestId<HTMLInputElement>(el, 'home-set-editor-hwp')
    expect(hwp?.checked).toBe(true)
    click(hwp)
    await flush()

    expect(fake.setAppPrefs).toHaveBeenLastCalledWith({ editorsOff: ['hwp'] })
    expect(getHomePrefs().editorsOff).toEqual(['hwp'])
    expect(byTestId<HTMLInputElement>(el, 'home-set-editor-hwp')?.checked).toBe(false)

    click(byTestId(el, 'home-set-editor-pdfTools'))
    await flush()
    expect(fake.setAppPrefs).toHaveBeenLastCalledWith({ editorsOff: ['hwp', 'pdfTools'] })
  })

  it('shows every editor on when all editor kinds are off, and the next switch starts from there', async () => {
    await updateHomePrefs({ editorsOff: ['hwp', 'markdown', 'pdfTools'] })
    const el = render()
    await flush()

    expect(byTestId<HTMLInputElement>(el, 'home-set-editor-hwp')?.checked).toBe(true)
    expect(byTestId<HTMLInputElement>(el, 'home-set-editor-markdown')?.checked).toBe(true)
    // the PDF tools are not an editor kind, so they keep their own value
    expect(byTestId<HTMLInputElement>(el, 'home-set-editor-pdfTools')?.checked).toBe(false)

    click(byTestId(el, 'home-set-editor-markdown'))
    await flush()
    expect(getHomePrefs().editorsOff).toEqual(['pdfTools', 'markdown'])
    expect(byTestId<HTMLInputElement>(el, 'home-set-editor-hwp')?.checked).toBe(true)
    expect(byTestId<HTMLInputElement>(el, 'home-set-editor-markdown')?.checked).toBe(false)
  })
})

describe('settings: document types', () => {
  it('moves types behind [Change order] and writes the order', async () => {
    const fake = fakeHost()
    setHomeRuntime(fake.host)
    const el = render()
    await flush()

    const rows = () =>
      Array.from(el.querySelectorAll('[data-testid^="home-set-card-row-"]')).map((row) =>
        row.getAttribute('data-testid'),
      )
    // each type is named once, with its switch; the arrows come with [Change order]
    expect(rows()).toEqual([])
    expect(byTestId(el, 'home-set-editor-hwp')).not.toBeNull()
    click(byTestId(el, 'settings-open-kinds'))
    click(byTestId(el, 'settings-kinds-order'))
    expect(rows()).toEqual(['home-set-card-row-hwp', 'home-set-card-row-md'])
    expect(byTestId(el, 'home-set-editor-hwp')).toBeNull()

    const hwpName = ko.homeSetEditorHwp
    const up = buttonByName(el, fill(ko.homeSetCardUp, { name: hwpName }))
    expect(up?.disabled).toBe(true)

    click(buttonByName(el, fill(ko.homeSetCardDown, { name: hwpName })))
    await flush()
    expect(fake.setAppPrefs).toHaveBeenLastCalledWith({ homeKindsOrder: ['md', 'hwp'] })
    expect(rows()).toEqual(['home-set-card-row-md', 'home-set-card-row-hwp'])

    click(byTestId(el, 'settings-kinds-order'))
    expect(rows()).toEqual([])
  })

  it('keeps a type left out of the [+] sheet before, says so, and lists it when turned on', async () => {
    await updateHomePrefs({ homeKindsHidden: ['md', 'future'] })
    const el = render()
    await flush()

    const toggle = () => byTestId<HTMLInputElement>(el, 'home-set-editor-markdown')
    const rowText = () => toggle()?.closest('.mobile-set-row')?.textContent
    expect(toggle()?.checked).toBe(true)
    expect(rowText()).toContain(ko.homeSetKindsUnlisted)

    click(toggle())
    await flush()
    expect(getHomePrefs().editorsOff).toEqual(['markdown'])
    expect(getHomePrefs().homeKindsHidden).toEqual(['md', 'future'])
    expect(rowText()).not.toContain(ko.homeSetKindsUnlisted)

    click(toggle())
    await flush()
    expect(getHomePrefs().editorsOff).toEqual([])
    expect(getHomePrefs().homeKindsHidden).toEqual(['future'])
    expect(rowText()).not.toContain(ko.homeSetKindsUnlisted)
  })

  it('swaps only shown cards and leaves the places of turned-off kinds alone', () => {
    const kinds = [
      { id: 'hwp', createFormats: ['hwp', 'hwpx'] },
      { id: 'sheets', createFormats: ['xlsx', 'csv'] },
      { id: 'markdown', createFormats: ['md'] },
      { id: 'pdf' },
    ] as unknown as EditorKind[]
    const items = homeCardItemsOf(kinds)
    expect(items.map((item) => item.id)).toEqual(['hwp', 'xlsx', 'csv', 'md'])

    const all = items.map((item) => item.id)
    const shown = ['hwp', 'md']
    expect(visibleCardOrder(all, ['future', 'md'], shown)).toEqual(['md', 'hwp'])
    // 'xlsx' and 'csv' belong to a turned-off kind; 'future' is an id this build does not know
    expect(moveCardItem(all, ['future', 'csv'], shown, 'md', -1)).toEqual([
      'future',
      'csv',
      'md',
      'xlsx',
      'hwp',
    ])
    expect(moveCardItem(all, [], shown, 'hwp', -1)).toBeNull()
  })
})

describe('settings: keep the screen on', () => {
  it('is on by default and saves the switch', async () => {
    const el = render()
    await flush()
    const toggle = byTestId<HTMLInputElement>(el, 'home-set-keep-screen-on')
    expect(toggle?.checked).toBe(true)
    expect(el.textContent).toContain(ko.homeSetKeepScreenOnDesc)
    click(toggle)
    await flush()
    expect(getHomePrefs().keepScreenOnWhileReading).toBe(false)
    expect(byTestId<HTMLInputElement>(el, 'home-set-keep-screen-on')?.checked).toBe(false)
  })
})

describe('settings: storage', () => {
  it('asks once, then clears the recovery copies but keeps the open document', async () => {
    const fake = fakeHost({
      mobile_home_storage_usage: () => ({
        recoveryBytes: 4096,
        tempBytes: 2048,
        backupBytes: 0,
      }),
      mobile_home_clear_storage: () => ({ freedBytes: 4096 }),
    })
    setHomeRuntime(fake.host)
    // the app layer reports the open document
    setActiveDocKey('doc-open')
    const el = render()
    await flush()

    expect(byTestId(el, 'home-set-storage')).not.toBeNull()
    click(buttonByName(el, ko.homeSetStorageClearRecovery))
    expect(fake.calls('mobile_home_clear_storage')).toEqual([])
    const dialog = byTestId(el, 'home-set-confirm')
    expect(dialog?.textContent).toContain(ko.homeSetStorageClearRecoveryBody)

    click(buttonByName(dialog as HTMLElement, ko.homeSetStorageClearAction))
    await flush()
    expect(fake.calls('mobile_home_clear_storage')).toEqual([
      { kind: 'recovery', keepDocKey: 'doc-open' },
    ])
    expect(fake.refreshHome).toHaveBeenCalled()
    expect(byTestId(el, 'home-set-confirm')).toBeNull()
  })

  it('clears temp files after one confirm and does nothing on cancel', async () => {
    const fake = fakeHost({
      mobile_home_storage_usage: () => ({ recoveryBytes: 0, tempBytes: 10, backupBytes: 0 }),
      mobile_home_clear_storage: () => ({ freedBytes: 10 }),
    })
    setHomeRuntime(fake.host)
    const el = render()
    await flush()

    click(buttonByName(el, ko.homeSetStorageClearTemp))
    click(buttonByName(byTestId(el, 'home-set-confirm') as HTMLElement, '취소'))
    await flush()
    expect(fake.calls('mobile_home_clear_storage')).toEqual([])

    click(buttonByName(el, ko.homeSetStorageClearTemp))
    click(
      buttonByName(byTestId(el, 'home-set-confirm') as HTMLElement, ko.homeSetStorageClearAction),
    )
    await flush()
    expect(fake.calls('mobile_home_clear_storage')).toEqual([{ kind: 'temp' }])
    // an older backend that does not report received copies has no such row
    expect(byTestId(el, 'home-set-storage-clear-received')).toBeNull()
  })

  it('shows the received copies and clears them, keeping the open document', async () => {
    const fake = fakeHost({
      mobile_home_storage_usage: () => ({
        recoveryBytes: 0,
        tempBytes: 0,
        backupBytes: 0,
        receivedBytes: 2048,
      }),
      mobile_home_clear_storage: () => ({ freedBytes: 2048 }),
    })
    setHomeRuntime(fake.host)
    setActiveDocKey('doc-open')
    const el = render()
    await flush()

    expect(byTestId(el, 'home-set-storage')?.textContent).toContain(ko.homeSetStorageReceived)
    // nothing to clear, no button
    expect(byTestId(el, 'home-set-storage-clear-temp')).toBeNull()
    expect(byTestId(el, 'home-set-storage-clear-recovery')).toBeNull()
    expect(byTestId(el, 'settings-open-storage')?.textContent).toMatch(/2.?kB/i)
    click(byTestId(el, 'home-set-storage-clear-received'))
    const dialog = byTestId(el, 'home-set-confirm')
    expect(dialog?.textContent).toContain(ko.homeSetStorageClearReceivedBody)
    click(buttonByName(dialog as HTMLElement, ko.homeSetStorageClearAction))
    await flush()
    expect(fake.calls('mobile_home_clear_storage')).toEqual([
      { kind: 'received', keepDocKey: 'doc-open' },
    ])
    expect(fake.refreshHome).toHaveBeenCalled()
  })
})

describe('settings: document folders', () => {
  it('shows the row count before unlinking a folder', async () => {
    let folders = [
      { id: 'f1', name: 'Work', status: 'ok', addedAt: 1 },
      { id: 'f2', name: 'Old', status: 'lost', addedAt: 2 },
    ]
    const fake = fakeHost({
      mobile_home_list_folders: () => folders,
      mobile_home_count_folder_entries: () => ({ count: 3 }),
      mobile_home_unlink_folder: (args) => {
        folders = folders.filter((folder) => folder.id !== args?.id)
        return { removedEntries: 3 }
      },
    })
    setHomeRuntime(fake.host)
    const el = render()
    await flush()

    const section = byTestId(el, 'home-set-folders') as HTMLElement
    expect(section.textContent).toContain('Work')
    expect(section.textContent).toContain(ko.homeSetFolderLost)

    click(buttonByName(section, fill(ko.homeSetFolderRemoveNamed, { name: 'Work' })))
    await flush()
    expect(fake.calls('mobile_home_count_folder_entries')).toEqual([{ id: 'f1' }])
    const dialog = byTestId(el, 'home-set-confirm') as HTMLElement
    expect(dialog.textContent).toContain(fill(ko.homeSetFolderRemoveBody, { count: 3 }))
    expect(fake.calls('mobile_home_unlink_folder')).toEqual([])

    click(buttonByName(dialog, ko.homeSetFolderRemove))
    await flush()
    expect(fake.calls('mobile_home_unlink_folder')).toEqual([{ id: 'f1' }])
    expect(section.textContent).not.toContain('Work')
    expect(fake.refreshHome).toHaveBeenCalled()
  })
})

describe('settings: original backups', () => {
  const backup = {
    backupId: 'bk-1',
    docKey: '0011223344556677',
    originalName: 'official.hwp',
    format: 'hwp' as const,
    createdAt: 1700000000000,
    sizeBytes: 4096,
  }

  it('asks before deleting one, and cancel keeps it', async () => {
    const onDeleteBackup = vi.fn(async () => {})
    const el = render({ backups: [backup], onDeleteBackup })
    await flush()
    const list = byTestId(el, 'settings-backup-list') as HTMLElement

    click(buttonByName(list, '삭제'))
    const dialog = () => byTestId(el, 'home-set-confirm')
    expect(dialog()?.textContent).toContain('official.hwp')
    expect(dialog()?.textContent).toContain(ko.homeSetBackupDeleteBody)
    click(buttonByName(dialog() as HTMLElement, '취소'))
    await flush()
    expect(dialog()).toBeNull()
    expect(onDeleteBackup).not.toHaveBeenCalled()

    click(buttonByName(list, '삭제'))
    click(buttonByName(dialog() as HTMLElement, '삭제'))
    await flush()
    expect(onDeleteBackup).toHaveBeenCalledExactlyOnceWith('bk-1')
    expect(dialog()).toBeNull()
  })
})

describe('settings: the first page', () => {
  const setWidth = (width: number) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    window.dispatchEvent(new Event('resize'))
  }
  const wide = window.innerWidth
  afterEach(() => act(() => setWidth(wide)))

  it('starts with the AI switch and fits in a dozen rows that say how things stand', async () => {
    const fake = fakeHost({
      mobile_home_app_info: () => ({ version: '1.4.2', platform: 'android', osVersion: '16' }),
      mobile_home_list_folders: () => [{ id: 'f1', name: 'Work', status: 'ok', addedAt: 1 }],
      mobile_home_storage_usage: () => ({ recoveryBytes: 0, tempBytes: 1024, backupBytes: 0 }),
    })
    setHomeRuntime(fake.host)
    await updateHomePrefs({ editorsOff: ['markdown'] })
    const el = render({ prefs: { ...prefs, aiEnabled: true } })
    await flush()

    const root = byTestId(el, 'settings-root') as HTMLElement
    const rows = [...root.querySelectorAll<HTMLElement>('.mobile-set-row')]
    expect(rows[0].querySelector('[data-testid="settings-ai-enabled-toggle"]')).not.toBeNull()
    expect(rows.length).toBeLessThanOrEqual(12)
    const text = (page: string) => byTestId(el, `settings-open-${page}`)?.textContent
    expect(text('ai')).toContain(ko.homeSetAiNone)
    expect(text('kinds')).toContain(fill(ko.homeSetKindsSome, { count: 2, total: 3 }))
    expect(text('folders')).toContain(fill(ko.homeSetFoldersCount, { count: 1 }))
    expect(text('storage')).toMatch(/1.?kB/i)
    expect(text('about')).toContain('1.4.2')
    expect(el.querySelector('.mobile-about-ver')?.textContent).toBe('v1.4.2')
  })

  it('names the AI in use', async () => {
    const el = render({
      prefs: { ...prefs, aiEnabled: true },
      aiSettings: {
        ...aiSettings,
        configuredProviders: { openrouter: { hasKey: true, models: [] } },
      },
    })
    await flush()
    expect(byTestId(el, 'settings-open-ai')?.textContent).toContain('OpenRouter')
  })

  it('shows one page at a time on a phone: in, one step back, out', async () => {
    setWidth(390)
    const onBack = vi.fn()
    const el = render({ onBack })
    await flush()
    const root = byTestId(el, 'settings-root') as HTMLElement
    const inner = byTestId(el, 'settings-inner') as HTMLElement
    const shown = () =>
      inner.querySelector('.m-set-page:not([hidden])')?.getAttribute('data-page-id')
    expect([root.hidden, inner.hidden]).toEqual([false, true])

    click(byTestId(el, 'settings-open-storage'))
    expect([root.hidden, inner.hidden, shown()]).toEqual([true, false, 'storage'])
    expect(inner.querySelector('h1')?.textContent).toBe(ko.homeSetStoragePage)
    expect(document.activeElement).toBe(inner.querySelector('h1'))

    click(byTestId(el, 'settings-open-backups'))
    expect(shown()).toBe('backups')
    click(buttonByName(inner, '뒤로'))
    expect(shown()).toBe('storage')
    click(buttonByName(inner, '뒤로'))
    expect(root.hidden).toBe(false)
    expect(document.activeElement).toBe(byTestId(el, 'settings-open-storage'))
    expect(onBack).not.toHaveBeenCalled()
    click(buttonByName(root, '뒤로'))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('opened at a page, leaves the settings from there', async () => {
    setWidth(390)
    const onBack = vi.fn()
    const el = render({ onBack, initialPage: 'backups' })
    await flush()
    expect(byTestId(el, 'settings-root')?.hidden).toBe(true)
    click(buttonByName(byTestId(el, 'settings-inner') as HTMLElement, '뒤로'))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('stands beside the open page on a wide window', async () => {
    setWidth(1280)
    const el = render()
    await flush()
    const inner = byTestId(el, 'settings-inner') as HTMLElement
    expect(byTestId(el, 'settings-root')?.hidden).toBe(false)
    expect(inner.hidden).toBe(false)
    expect(byTestId(el, 'settings-open-kinds')?.getAttribute('aria-current')).toBe('true')
    expect(buttonByName(inner, '뒤로')).toBeNull()
    click(byTestId(el, 'settings-open-about'))
    expect(inner.querySelector('h2')?.textContent).toBe(ko.homeSetAboutTitle)
    expect(byTestId(el, 'settings-open-about')?.getAttribute('aria-current')).toBe('true')
  })

  it('hides the rows that need a client when there is no runtime', async () => {
    const el = render()
    await flush()
    expect(byTestId(el, 'home-set-folders')).toBeNull()
    expect(byTestId(el, 'settings-open-folders')).toBeNull()
    expect(byTestId(el, 'home-set-storage')).toBeNull()
    expect(byTestId(el, 'home-set-editor-hwp')).not.toBeNull()
    expect(el.querySelector('.mobile-about-ver')?.textContent).toBe('v0.1.0')
  })
})

describe('settings: which page shows', () => {
  it('steps back to the page that still exists', () => {
    const on = { aiEnabled: true, freeSolarOn: true, hasClient: true }
    expect(availablePage('solar', on)).toBe('solar')
    expect(availablePage('solar', { ...on, freeSolarOn: false })).toBe('ai')
    expect(availablePage('solar', { ...on, aiEnabled: false, freeSolarOn: false })).toBe('root')
    expect(availablePage('solar', { ...on, aiEnabled: false })).toBe('root')
    expect(availablePage('folders', { ...on, hasClient: false })).toBe('root')
    expect(parentPage('solar')).toBe('ai')
    expect(parentPage('about')).toBe('root')
  })
})
