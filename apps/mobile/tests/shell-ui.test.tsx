import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SUBSCRIPTION_CHATGPT_USAGE_URL } from '@genoffice/ai-provider/browser'
import type {
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileChatGptStatus,
} from '@genoffice/mobile-bridge/transport'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { HomeScreen } from '../src/renderer/components/HomeScreen'
import { EditorShell } from '../src/renderer/shell/EditorShell'
import {
  systemFontScale,
  useViewportLayout,
  windowClassForWidth,
} from '../src/renderer/shell/useViewportLayout'
import { SettingsScreen } from '../src/renderer/settings/SettingsScreen'

const mounts: Array<{ div: HTMLElement; root: Root }> = []

function renderInDom(node: React.ReactNode): HTMLElement {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  act(() => {
    root.render(<MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>)
  })
  return div
}

afterEach(async () => {
  await act(async () => {
    for (const { div, root } of mounts.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
})

const defaultPrefs: MobileAppPrefs = {
  lang: 'ko',
  theme: 'system',
  hwpDefaultFormat: 'hwp',
  aiEnabled: true,
}

const baseAiSettings: MobileAiSettingsSnapshot = {
  selectedProvider: 'auto',
  modelByProvider: {},
  configuredProviders: {
    openrouter: {
      hasKey: true,
      freeOnly: true,
      models: ['meta-llama/llama-3.3-70b-instruct:free'],
    },
  },
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
}

describe('window size classes', () => {
  it('splits widths at 600, 840 and 1200', () => {
    expect(windowClassForWidth(390)).toBe('compact')
    expect(windowClassForWidth(599)).toBe('compact')
    expect(windowClassForWidth(600)).toBe('medium')
    expect(windowClassForWidth(839)).toBe('medium')
    expect(windowClassForWidth(840)).toBe('expanded')
    expect(windowClassForWidth(1199)).toBe('expanded')
    expect(windowClassForWidth(1200)).toBe('large')
  })
})

describe('responsive mobile shell layout (<840px phone layout vs >=840px tablet layout)', () => {
  it('renders phone quick toolbar in edit mode and bottom sheet AI on <840px', () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    const el = renderInDom(
      <EditorShell
        docTitle="plan.md"
        docFormat="md"
        saveState="saved"
        mode="edit"
        canEdit={true}
        aiEnabled={true}
        quickActions={[{ id: 'bold', label: 'B', onPress: () => {} }]}
        aiPanelContent={<div>AI Content</div>}
        onBack={() => {}}
        onEnterEdit={() => {}}
        onDone={() => {}}
        onExitEdit={() => {}}
        onSave={() => {}}
        onSaveAs={() => {}}
        onShare={() => {}}
        onFitToWidth={() => {}}
        onOpenBackups={() => {}}
      >
        <div>Doc body</div>
      </EditorShell>,
    )

    expect(el.querySelector('[data-layout="phone"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="phone-quick-toolbar"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="tablet-toolbar"]')).toBeNull()
  })

  it('keeps the phone layout on a medium window (700px) and publishes data-window', () => {
    Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true })
    const el = renderInDom(
      <EditorShell
        docTitle="plan.md"
        docFormat="md"
        saveState="saved"
        mode="edit"
        canEdit={true}
        aiEnabled={false}
        quickActions={[{ id: 'bold', label: 'B', onPress: () => {} }]}
        aiPanelContent={<div>AI Content</div>}
        onBack={() => {}}
        onEnterEdit={() => {}}
        onDone={() => {}}
        onExitEdit={() => {}}
        onSave={() => {}}
        onSaveAs={() => {}}
        onShare={() => {}}
        onFitToWidth={() => {}}
        onOpenBackups={() => {}}
      >
        <div>Doc body</div>
      </EditorShell>,
    )

    expect(el.querySelector('[data-layout="phone"]')).not.toBeNull()
    expect(document.documentElement.dataset.window).toBe('medium')
    expect(el.textContent).not.toContain('AI Content')
  })

  it('renders tablet toolbar and docked AI toggle on >=840px', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    const el = renderInDom(
      <EditorShell
        docTitle="report.hwp"
        docFormat="hwp"
        saveState="dirty"
        mode="edit"
        canEdit={true}
        aiEnabled={true}
        quickActions={[
          { id: 'undo', label: 'Undo', onPress: () => {} },
          { id: 'bold', label: 'Bold', onPress: () => {} },
        ]}
        aiPanelContent={<div>AI Dock</div>}
        onBack={() => {}}
        onEnterEdit={() => {}}
        onDone={() => {}}
        onExitEdit={() => {}}
        onSave={() => {}}
        onSaveAs={() => {}}
        onShare={() => {}}
        onFitToWidth={() => {}}
        onOpenBackups={() => {}}
      >
        <div>HWP body</div>
      </EditorShell>,
    )

    expect(el.querySelector('[data-layout="tablet"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="tablet-toolbar"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="phone-quick-toolbar"]')).toBeNull()
    expect(el.querySelector('[data-testid="tablet-ai-toggle"]')).not.toBeNull()
  })

  it('exposes stable data-testid hooks on the More sheet actions including Save As', () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    const onSaveAs = vi.fn()
    const onShare = vi.fn()
    const onFitToWidth = vi.fn()
    const onOpenBackups = vi.fn()
    const el = renderInDom(
      <EditorShell
        docTitle="report.hwp"
        docFormat="hwp"
        saveState="saved"
        mode="view"
        canEdit={true}
        aiEnabled={false}
        quickActions={[]}
        aiPanelContent={null}
        onBack={() => {}}
        onEnterEdit={() => {}}
        onDone={() => {}}
        onExitEdit={() => {}}
        onSave={() => {}}
        onSaveAs={onSaveAs}
        onShare={onShare}
        onFitToWidth={onFitToWidth}
        onOpenBackups={onOpenBackups}
      >
        <div>HWP body</div>
      </EditorShell>,
    )

    const moreBtn = el.querySelector<HTMLButtonElement>('[data-testid="editor-more-btn"]')
    expect(moreBtn).not.toBeNull()
    act(() => {
      moreBtn!.click()
    })

    const saveAsBtn = document.querySelector<HTMLButtonElement>(
      '[data-testid="editor-save-as-btn"]',
    )
    expect(saveAsBtn).not.toBeNull()
    expect(document.querySelector('[data-testid="editor-sheet-share-btn"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="editor-fit-width-btn"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="editor-backups-btn"]')).not.toBeNull()

    act(() => {
      saveAsBtn!.click()
    })
    expect(onSaveAs).toHaveBeenCalledTimes(1)
  })
})

describe('SettingsScreen ChatGPT visibility gate, usage link, and HWP backup actions', () => {
  it('hides the ChatGPT card completely when chatgptVisible is false', () => {
    const el = renderInDom(
      <SettingsScreen
        prefs={defaultPrefs}
        aiSettings={{ ...baseAiSettings, chatgptVisible: false }}
        chatgptStatus={{ state: 'hidden' }}
        backups={[]}
        onBack={() => {}}
        onUpdatePrefs={() => {}}
        onSelectProvider={() => {}}
        onValidateAndSaveKey={async () => {}}
        onRemoveKey={async () => {}}
        onChatgptSignIn={async () => {}}
        onChatgptSignOut={async () => {}}
        onRestoreBackup={async () => {}}
        onDeleteBackup={async () => {}}
      />,
    )

    expect(el.querySelector('[data-testid="settings-chatgpt-card"]')).toBeNull()
    expect(el.querySelector('[data-testid="settings-byok-section"]')).not.toBeNull()
  })

  it('renders ChatGPT card with Manage usage URL when visible and wires HWP backup actions', () => {
    const restoreSpy = vi.fn(async () => {})
    const readyStatus: MobileChatGptStatus = {
      state: 'ready',
      account: 'user@example.com',
      sharing: true,
    }
    const el = renderInDom(
      <SettingsScreen
        prefs={defaultPrefs}
        aiSettings={{ ...baseAiSettings, chatgptVisible: true }}
        chatgptStatus={readyStatus}
        backups={[
          {
            backupId: 'bk-1',
            docKey: '0011223344556677',
            originalName: 'official.hwp',
            format: 'hwp',
            createdAt: 1700000000000,
            sizeBytes: 4096,
          },
        ]}
        onBack={() => {}}
        onUpdatePrefs={() => {}}
        onSelectProvider={() => {}}
        onValidateAndSaveKey={async () => {}}
        onRemoveKey={async () => {}}
        onChatgptSignIn={async () => {}}
        onChatgptSignOut={async () => {}}
        onRestoreBackup={restoreSpy}
        onDeleteBackup={async () => {}}
      />,
    )

    expect(el.querySelector('[data-testid="settings-chatgpt-card"]')).not.toBeNull()
    const link = el.querySelector<HTMLAnchorElement>('[data-testid="chatgpt-manage-usage-link"]')
    expect(link?.href).toBe(SUBSCRIPTION_CHATGPT_USAGE_URL)
    expect(el.querySelector('[data-testid="settings-backup-list"]')?.textContent).toContain(
      'official.hwp',
    )
  })
})

describe('HomeScreen permission-expired recent doc recovery UI', () => {
  it('shows permission expired recovery controls when a recent doc returns PERMISSION_DENIED', () => {
    const el = renderInDom(
      <HomeScreen
        recentDocs={[
          {
            id: 'rec-1',
            docKey: 'aaaa1111bbbb2222',
            name: 'moved.hwp',
            format: 'hwp',
            openedAt: 1700000000000,
          },
        ]}
        recoveryEntries={[]}
        permissionDeniedRecentId="rec-1"
        defaultHwpFormat="hwp"
        onCreateNew={() => {}}
        onOpenFile={() => {}}
        onOpenRecent={() => {}}
        onRemoveRecent={() => {}}
        onRestoreRecovery={() => {}}
        onDiscardRecovery={() => {}}
        onOpenSettings={() => {}}
      />,
    )

    expect(el.querySelector('[data-testid="recent-expired-rec-1"]')).not.toBeNull()
  })
})

describe('useViewportLayout root scroll reset', () => {
  it('calls window.scrollTo(0, 0) when iOS visualViewport drifts off top on focus or scroll', () => {
    const scrollToSpy = vi.fn()
    const origScrollTo = window.scrollTo
    const origVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const listeners = new Map<string, Set<EventListener>>()
    const fakeVv = {
      height: 844,
      width: 420,
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      addEventListener: (type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn)
      },
    }

    function Probe() {
      const layout = useViewportLayout()
      return <div data-testid="vp-probe" data-kb={String(layout.keyboardInsetPx)} />
    }

    window.scrollTo = scrollToSpy
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: fakeVv,
    })

    try {
      renderInDom(<Probe />)
      expect(scrollToSpy).not.toHaveBeenCalled()

      fakeVv.offsetTop = 47
      act(() => {
        for (const fn of listeners.get('scroll') ?? []) fn(new Event('scroll'))
      })
      expect(scrollToSpy).toHaveBeenCalledWith(0, 0)
    } finally {
      window.scrollTo = origScrollTo
      if (origVisualViewport) {
        Object.defineProperty(window, 'visualViewport', origVisualViewport)
      } else {
        delete (window as unknown as { visualViewport?: unknown }).visualViewport
      }
    }
  })

  it('marks a window with room for the text only, and the system font size as a factor', () => {
    const height = window.innerHeight
    const root = document.documentElement
    const win = window as { __ieumFontScale?: number }
    function Probe() {
      useViewportLayout()
      return null
    }
    const resizeTo = (value: number) =>
      act(() => {
        Object.defineProperty(window, 'innerHeight', { value, configurable: true })
        window.dispatchEvent(new Event('resize'))
      })
    try {
      renderInDom(<Probe />)
      expect(root.hasAttribute('data-short')).toBe(false)
      resizeTo(176)
      expect(root.hasAttribute('data-short')).toBe(true)
      resizeTo(411)
      expect(root.hasAttribute('data-short')).toBe(false)
      expect(systemFontScale()).toBe(1)
      win.__ieumFontScale = 2
      expect(systemFontScale()).toBe(2)
    } finally {
      delete win.__ieumFontScale
      resizeTo(height)
    }
  })

  it('resets root and shell scroll drift when tapping an already-focused textarea with keyboard open', () => {
    vi.useFakeTimers()
    const scrollToSpy = vi.fn()
    const origScrollTo = window.scrollTo
    const origVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const fakeVv = {
      height: 510,
      width: 420,
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }

    function Probe() {
      useViewportLayout()
      return (
        <div className="mobile-shell" data-testid="probe-shell">
          <textarea data-testid="probe-ta" defaultValue="hello" />
        </div>
      )
    }

    window.scrollTo = scrollToSpy
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: fakeVv,
    })

    try {
      const container = renderInDom(<Probe />)
      const ta = container.querySelector('[data-testid="probe-ta"]') as HTMLTextAreaElement
      const shell = container.querySelector('[data-testid="probe-shell"]') as HTMLElement
      ta.focus()
      scrollToSpy.mockClear()

      // Simulate iOS WKWebView shifting the visual viewport and outer scrollTop by 47px
      // when tapping the already-focused textarea (no new focusin event fires).
      fakeVv.offsetTop = 47
      document.documentElement.scrollTop = 47
      document.body.scrollTop = 47
      shell.scrollTop = 47

      act(() => {
        ta.dispatchEvent(new Event('pointerup', { bubbles: true }))
      })
      expect(scrollToSpy).toHaveBeenCalledWith(0, 0)
      expect(document.documentElement.scrollTop).toBe(0)
      expect(document.body.scrollTop).toBe(0)
      expect(shell.scrollTop).toBe(0)

      // Late post-animation drift (e.g. after keyboard animation settles at ~120ms) is also pinned.
      scrollToSpy.mockClear()
      fakeVv.offsetTop = 47
      act(() => {
        vi.advanceTimersByTime(150)
      })
      expect(scrollToSpy).toHaveBeenCalledWith(0, 0)
    } finally {
      vi.useRealTimers()
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
      window.scrollTo = origScrollTo
      if (origVisualViewport) {
        Object.defineProperty(window, 'visualViewport', origVisualViewport)
      } else {
        delete (window as unknown as { visualViewport?: unknown }).visualViewport
      }
    }
  })
})
