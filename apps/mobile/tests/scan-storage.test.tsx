import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileChatGptStatus,
  MobileClient,
} from '@genoffice/mobile-bridge/transport'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomeRuntimeForTest, setHomeRuntime } from '../src/renderer/home/homeRuntime'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { SettingsScreen, type SettingsScreenProps } from '../src/renderer/settings/SettingsScreen'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

function baseProps(overrides: Partial<SettingsScreenProps> = {}): SettingsScreenProps {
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

function makeFakeHost(answers: Record<string, Answer>) {
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    const answer = answers[command]
    return answer ? answer(args) : { ok: true }
  })
  const showToast = vi.fn()
  const client = {
    transport: { invoke },
    getAppPrefs: vi.fn(async () => ({ ...prefs })),
    setAppPrefs: vi.fn(async (p: Record<string, unknown>) => ({ ...prefs, ...p })),
  } as unknown as MobileClient
  const host: HomeHost = {
    client,
    openSession: async () => {},
    createNew: async () => {},
    showToast,
    refreshHome: vi.fn(async () => {}),
    openSettings: () => {},
  }
  return {
    host,
    showToast,
    calls: (cmd: string) => invoke.mock.calls.filter((c) => c[0] === cmd),
  }
}

const mounted: Array<{ root: Root; container: HTMLElement }> = []

function renderSettings(overrides: Partial<SettingsScreenProps> = {}): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <SettingsScreen {...baseProps(overrides)} />
      </MobileLocaleProvider>,
    )
  })
  return container
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve()
  })
}

function click(el: Element | null | undefined) {
  if (!el) throw new Error('element not found')
  act(() => {
    ;(el as HTMLElement).click()
  })
}

beforeEach(() => {
  resetHomePrefsForTest()
  resetHomeRuntimeForTest()
})

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    act(() => entry.root.unmount())
    entry.container.remove()
  }
  resetHomeRuntimeForTest()
  resetHomePrefsForTest()
})

describe('settings storage: in-progress scan bundles row', () => {
  it('displays draft count and total size, includes bytes in total storage, and deletes all after confirm', async () => {
    let usage = { draftCount: 3, totalBytes: 4096 }
    const fake = makeFakeHost({
      mobile_home_storage_usage: () => ({ recoveryBytes: 0, tempBytes: 1024, backupBytes: 0 }),
      mobile_scan_draft_storage_usage: () => usage,
      mobile_scan_draft_delete_all: () => {
        const freed = usage.totalBytes
        usage = { draftCount: 0, totalBytes: 0 }
        return { deletedCount: 3, freedBytes: freed }
      },
    })
    setHomeRuntime(fake.host)

    const el = renderSettings()
    await flush()

    const row = el.querySelector('[data-testid="scan-storage-row"]')
    expect(row).not.toBeNull()
    expect(row?.textContent).toContain('찍던 묶음')
    expect(row?.textContent).toContain('3개')
    expect(row?.textContent).toMatch(/4.?kB/i)

    // Total storage includes 1 KB temp + 4 KB scan drafts = 5 KB
    expect(el.querySelector('[data-testid="settings-open-storage"]')?.textContent).toMatch(/5.?kB/i)

    // Cancel keeps drafts
    click(el.querySelector('[data-testid="scan-storage-delete-all"]'))
    const dialog = el.querySelector('[data-testid="scan-storage-delete-all-confirm"]')
    expect(dialog).not.toBeNull()
    const cancelBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('취소'),
    )
    click(cancelBtn)
    await flush()
    expect(fake.calls('mobile_scan_draft_delete_all')).toHaveLength(0)

    // Confirm deletes all and updates row to empty
    click(el.querySelector('[data-testid="scan-storage-delete-all"]'))
    const dialog2 = el.querySelector('[data-testid="scan-storage-delete-all-confirm"]')
    const confirmBtn = Array.from(dialog2!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('모두 지우기'),
    )
    click(confirmBtn)
    await flush()

    expect(fake.calls('mobile_scan_draft_delete_all')).toHaveLength(1)
    expect(fake.showToast).toHaveBeenCalled()
    expect(el.querySelector('[data-testid="scan-storage-delete-all"]')).toBeNull()
    expect(el.querySelector('[data-testid="scan-storage-hint"]')?.textContent).toContain(
      '비어 있음',
    )
  })

  it('hides [Delete all] when there are no scan drafts', async () => {
    const fake = makeFakeHost({
      mobile_home_storage_usage: () => ({ recoveryBytes: 0, tempBytes: 0, backupBytes: 0 }),
      mobile_scan_draft_storage_usage: () => ({ draftCount: 0, totalBytes: 0 }),
    })
    setHomeRuntime(fake.host)

    const el = renderSettings()
    await flush()

    expect(el.querySelector('[data-testid="scan-storage-row"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="scan-storage-delete-all"]')).toBeNull()
    expect(el.querySelector('[data-testid="scan-storage-hint"]')?.textContent).toContain(
      '비어 있음',
    )
  })

  it('reports remaining count when delete-all skips open or capturing drafts', async () => {
    let usage = { draftCount: 3, totalBytes: 3072 }
    const fake = makeFakeHost({
      mobile_home_storage_usage: () => ({ recoveryBytes: 0, tempBytes: 0, backupBytes: 0 }),
      mobile_scan_draft_storage_usage: () => usage,
      mobile_scan_draft_delete_all: () => {
        usage = { draftCount: 1, totalBytes: 1024 }
        return { deletedCount: 2, freedBytes: 2048, skippedCount: 1 }
      },
    })
    setHomeRuntime(fake.host)

    const el = renderSettings()
    await flush()

    click(el.querySelector('[data-testid="scan-storage-delete-all"]'))
    const dialog = el.querySelector('[data-testid="scan-storage-delete-all-confirm"]')
    const confirmBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('모두 지우기'),
    )
    click(confirmBtn)
    await flush()

    expect(fake.showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/1개.*남겼/),
      }),
    )
    expect(el.querySelector('[data-testid="scan-storage-hint"]')?.textContent).toContain('1개')
  })

  it('shows a short error toast when every draft is in use and none can be deleted', async () => {
    const fake = makeFakeHost({
      mobile_home_storage_usage: () => ({ recoveryBytes: 0, tempBytes: 0, backupBytes: 0 }),
      mobile_scan_draft_storage_usage: () => ({ draftCount: 2, totalBytes: 2048 }),
      mobile_scan_draft_delete_all: () => ({ deletedCount: 0, freedBytes: 0, skippedCount: 2 }),
    })
    setHomeRuntime(fake.host)

    const el = renderSettings()
    await flush()

    click(el.querySelector('[data-testid="scan-storage-delete-all"]'))
    const dialog = el.querySelector('[data-testid="scan-storage-delete-all-confirm"]')
    const confirmBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('모두 지우기'),
    )
    click(confirmBtn)
    await flush()

    expect(fake.showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'error',
        message: expect.stringMatching(/사용 중인 묶음 2개/),
      }),
    )
  })
})
