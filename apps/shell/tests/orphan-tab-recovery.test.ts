import { beforeEach, describe, expect, it, vi } from 'vitest'

const existingFiles = new Set<string>()

vi.mock('node:fs', () => {
  const realpathSync = ((path?: string) => {
    if (path === undefined) return undefined
    if (!existingFiles.has(path)) {
      const err = new Error(
        `ENOENT: no such file or directory, lstat '${path}'`,
      ) as NodeJS.ErrnoException
      err.code = 'ENOENT'
      throw err
    }
    return path
  }) as typeof import('node:fs').realpathSync

  realpathSync.native = realpathSync as typeof import('node:fs').realpathSync.native
  return { realpathSync }
})

interface FakeWebContents {
  id: number
  on: ReturnType<typeof vi.fn>
  once: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  reload: ReturnType<typeof vi.fn>
  focus: ReturnType<typeof vi.fn>
  isDestroyed: ReturnType<typeof vi.fn>
  isCrashed: ReturnType<typeof vi.fn>
  markDestroyed: () => void
  markCrashed: () => void
}

interface FakeView {
  webContents: FakeWebContents
  setVisible: ReturnType<typeof vi.fn>
  setBounds: ReturnType<typeof vi.fn>
}

let nextWcId = 1

function makeFakeView(): FakeView {
  let destroyed = false
  let crashed = false
  return {
    webContents: {
      id: nextWcId++,
      on: vi.fn(),
      once: vi.fn(),
      close: vi.fn(() => {
        destroyed = true
      }),
      reload: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => destroyed),
      isCrashed: vi.fn(() => crashed),
      markDestroyed: () => {
        destroyed = true
      },
      markCrashed: () => {
        crashed = true
      },
    },
    setVisible: vi.fn(),
    setBounds: vi.fn(),
  }
}

vi.mock('electron', () => ({
  BrowserWindow: class {},
  WebContentsView: class {},
  shell: { openExternal: vi.fn() },
}))

const createDocsView = vi.fn(() => makeFakeView())
vi.mock('../../docs/src/main/docs-main', () => ({
  createDocsView: (...args: unknown[]) => createDocsView(...(args as [])),
  docsQueryDirty: vi.fn(() => Promise.resolve(false)),
  markDocsNewBlank: vi.fn(),
  queueDocsAiContent: vi.fn(),
  queueDocsCopy: vi.fn(),
  requestDocsClose: vi.fn(() => Promise.resolve(true)),
  setActiveDocsResolver: vi.fn(),
  teardownDocsRenderer: vi.fn(),
}))
vi.mock('../src/main/renderer-disposal', () => ({ releaseClosedRenderer: vi.fn(() => true) }))
vi.mock('../../pdf/src/main/pdf-main', () => ({
  createPdfView: vi.fn(() => makeFakeView()),
  clearPdfDirty: vi.fn(),
  markPdfUntitledCopy: vi.fn(),
  pdfIsDirty: vi.fn(() => false),
  requestPdfClose: vi.fn(() => Promise.resolve(true)),
}))

const createSheetsView = vi.fn(() => makeFakeView())
const nudgeQueuedWorkbook = vi.fn()
const queueWorkbookForView = vi.fn()
const setActiveSheetsWebContents = vi.fn()
const setSheetsNewBlank = vi.fn()

vi.mock('../../sheets/src/main/sheets-main', () => ({
  createSheetsView: (...args: unknown[]) => createSheetsView(...(args as [])),
  nudgeQueuedWorkbook: (...args: unknown[]) => nudgeQueuedWorkbook(...args),
  queueWorkbookForView: (...args: unknown[]) => queueWorkbookForView(...args),
  requestSheetsClose: vi.fn(() => Promise.resolve(true)),
  setActiveSheetsWebContents: (...args: unknown[]) => setActiveSheetsWebContents(...args),
  setSheetsNewBlank: (...args: unknown[]) => setSheetsNewBlank(...args),
  sheetsPendingEditCount: vi.fn(() => 0),
}))

vi.mock('../../slides/src/main/slides-main', () => ({
  createSlidesView: vi.fn(() => makeFakeView()),
  requestSlidesClose: vi.fn(() => Promise.resolve(true)),
  setActiveSlidesWebContents: vi.fn(),
  slidesIsDirty: vi.fn(() => false),
}))
vi.mock('../../markdown/src/main/markdown-main', () => ({
  createMarkdownView: vi.fn(() => makeFakeView()),
  markdownIsDirty: vi.fn(() => false),
  requestMarkdownClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../html/src/main/html-main', () => ({
  createHtmlView: vi.fn(() => makeFakeView()),
  createHtmlPresentView: vi.fn(() => makeFakeView()),
  htmlIsDirty: vi.fn(() => false),
  requestHtmlClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../mindmap/src/main/mindmap-main', () => ({
  createMindmapView: vi.fn(() => makeFakeView()),
  mindmapIsDirty: vi.fn(() => false),
  requestMindmapClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../hwp/src/main/hwp-main', () => ({
  createHwpView: vi.fn(() => makeFakeView()),
  hwpIsDirty: vi.fn(() => false),
  hwpMemoModalOpen: vi.fn(() => false),
  requestHwpClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../epub/src/main/epub-main', () => ({
  createEpubView: vi.fn(() => makeFakeView()),
  epubIsDirty: vi.fn(() => false),
  requestEpubClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../diagram/src/main/diagram-main', () => ({
  createDiagramView: vi.fn(() => makeFakeView()),
  diagramIsDirty: vi.fn(() => false),
  diagramTabIdentity: vi.fn(),
  requestDiagramClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../voice/src/main/voice-main', () => ({
  createVoiceView: vi.fn(() => makeFakeView()),
  voiceIsDirty: vi.fn(() => false),
  voiceIsRecordingIn: vi.fn(() => false),
  requestVoiceClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../image/src/main/image-main', () => ({
  createImageView: vi.fn(() => makeFakeView()),
  imageIsDirty: vi.fn(() => false),
  requestImageClose: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../whiteboard/src/main/whiteboard-main', () => ({
  createWhiteboardView: vi.fn(() => makeFakeView()),
  whiteboardIsDirty: vi.fn(() => false),
  whiteboardTabIdentity: vi.fn(),
  requestWhiteboardClose: vi.fn(() => Promise.resolve(true)),
}))

import type { BrowserWindow, WebContents } from 'electron'
import { TabManager } from '../src/main/tab-manager'

function makeShellWindow() {
  return {
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
    isDestroyed: vi.fn(() => false),
    isFocused: vi.fn(() => true),
    isMinimized: vi.fn(() => false),
    on: vi.fn(),
    webContents: { id: 999, once: vi.fn(), focus: vi.fn() },
  }
}

describe('orphan tab recovery on activateTab', () => {
  let shellWindow: ReturnType<typeof makeShellWindow>
  let manager: TabManager

  beforeEach(() => {
    vi.clearAllMocks()
    existingFiles.clear()
    nextWcId = 1
    shellWindow = makeShellWindow()
    manager = new TabManager(
      shellWindow as unknown as BrowserWindow,
      vi.fn(),
      vi.fn(),
      () => 'Untitled',
    )
  })

  it('recreates and activates a crashed sheets tab in-place when its backing file exists', () => {
    const filePath = '/docs/budget.xlsx'
    existingFiles.add(filePath)
    const onSheetsRecreated = vi.fn()
    manager.setOrphanRecoveryHooks({ onSheetsRecreated })

    const tabId = manager.openSheetsTab(filePath)
    const deadView = createSheetsView.mock.results[0].value as FakeView
    // Simulate switching to Home while the sheets renderer dies from low memory
    // and the user dismisses the recovery dialog.
    manager.activateTab('home')
    deadView.webContents.markCrashed()

    queueWorkbookForView.mockClear()
    setActiveSheetsWebContents.mockClear()

    manager.activateTab(tabId)

    expect(createSheetsView).toHaveBeenCalledTimes(2)
    const freshView = createSheetsView.mock.results[1].value as FakeView
    expect(shellWindow.contentView.removeChildView).toHaveBeenCalledWith(deadView)
    expect(shellWindow.contentView.addChildView).toHaveBeenCalledWith(freshView)
    expect(queueWorkbookForView).toHaveBeenCalledWith(freshView.webContents, filePath)
    expect(onSheetsRecreated).toHaveBeenCalledWith(freshView.webContents)
    expect(setActiveSheetsWebContents).toHaveBeenCalledWith(freshView.webContents)
    expect(freshView.webContents.focus).toHaveBeenCalled()
    expect(freshView.setVisible).toHaveBeenLastCalledWith(true)
    expect(manager.list().find((t) => t.id === tabId)?.active).toBe(true)
  })

  it('recreates a destroyed sheets tab in-place when its backing file exists', () => {
    const filePath = '/docs/report.xlsx'
    existingFiles.add(filePath)
    const onSheetsRecreated = vi.fn()
    manager.setOrphanRecoveryHooks({ onSheetsRecreated })

    const tabId = manager.openSheetsTab(filePath)
    const deadView = createSheetsView.mock.results[0].value as FakeView
    manager.activateTab('home')
    deadView.webContents.markDestroyed()

    manager.activateTab(tabId)

    expect(createSheetsView).toHaveBeenCalledTimes(2)
    const freshView = createSheetsView.mock.results[1].value as FakeView
    expect(deadView.webContents.close).not.toHaveBeenCalled()
    expect(onSheetsRecreated).toHaveBeenCalledWith(freshView.webContents)
    expect(manager.list().find((t) => t.id === tabId)?.active).toBe(true)
  })

  it('removes a crashed sheets tab and triggers onMissingSheetsFile when its backing file disappeared', () => {
    const tempPath = '/tmp/genoffice-imports/uuid/Untitled.xlsx'
    const onMissingSheetsFile = vi.fn()
    manager.setOrphanRecoveryHooks({ onMissingSheetsFile })

    const tabId = manager.openSheetsTab(tempPath)
    const deadView = createSheetsView.mock.results[0].value as FakeView
    manager.activateTab('home')
    deadView.webContents.markCrashed()

    // tempPath is not in existingFiles -> simulates cleaned-up/deleted temp file.
    manager.activateTab(tabId)

    expect(manager.list().some((t) => t.id === tabId)).toBe(false)
    expect(onMissingSheetsFile).toHaveBeenCalledWith({
      id: tabId,
      title: 'Untitled.xlsx',
      filePath: tempPath,
    })
    expect(manager.list().find((t) => t.id === 'home')?.active).toBe(true)
  })

  it('cleans up an unloaded restored sheets tab whose backing file vanished after launch list closes', () => {
    const vanishedPath = '/tmp/genoffice-imports/old/Untitled.xlsx'
    const onMissingSheetsFile = vi.fn()
    manager.setOrphanRecoveryHooks({ onMissingSheetsFile })

    const opener = {
      open: vi.fn(() => ({ view: makeFakeView() as unknown as Electron.WebContentsView })),
      needsUser: vi.fn(() => false),
    }
    const tabId = manager.addUnloadedTab({
      kind: 'sheets',
      title: 'Untitled.xlsx',
      filePath: vanishedPath,
      opener,
    })

    manager.activateTab(tabId)

    expect(opener.open).not.toHaveBeenCalled()
    expect(manager.list().some((t) => t.id === tabId)).toBe(false)
    expect(onMissingSheetsFile).toHaveBeenCalledWith({
      id: tabId,
      title: 'Untitled.xlsx',
      filePath: vanishedPath,
    })
  })

  it('does not remove an unloaded tab while the launch recovery list is still blocking', () => {
    const vanishedPath = '/tmp/genoffice-imports/old/Untitled.xlsx'
    const onMissingSheetsFile = vi.fn()
    manager.setOrphanRecoveryHooks({ onMissingSheetsFile })

    const opener = {
      open: vi.fn(() => {
        throw new Error('launch recovery list is not answered yet')
      }),
      needsUser: vi.fn(() => true),
    }
    const tabId = manager.addUnloadedTab({
      kind: 'sheets',
      title: 'Untitled.xlsx',
      filePath: vanishedPath,
      opener,
    })

    manager.activateTab(tabId)

    expect(manager.list().some((t) => t.id === tabId)).toBe(true)
    expect(onMissingSheetsFile).not.toHaveBeenCalled()
  })

  it('recreates a crashed docs tab when its backing file still exists', () => {
    const docPath = '/docs/memo.docx'
    existingFiles.add(docPath)

    const tabId = manager.openDocsTab(docPath)
    const deadView = createDocsView.mock.results[0].value as FakeView
    manager.activateTab('home')
    deadView.webContents.markCrashed()

    manager.activateTab(tabId)

    expect(createDocsView).toHaveBeenCalledTimes(2)
    expect(createDocsView).toHaveBeenLastCalledWith(docPath)
    const freshView = createDocsView.mock.results[1].value as FakeView
    expect(freshView.webContents.focus).toHaveBeenCalled()
    expect(manager.list().find((t) => t.id === tabId)?.active).toBe(true)
  })

  it('never calls focus or sets activeSheetsWebContents on a destroyed view', () => {
    const filePath = '/docs/plan.xlsx'
    existingFiles.add(filePath)
    const tabId = manager.openSheetsTab(filePath)
    const view = createSheetsView.mock.results[0].value as FakeView
    view.webContents.focus.mockClear()
    setActiveSheetsWebContents.mockClear()

    view.webContents.markDestroyed()
    manager.focusActiveView()
    manager.refreshActiveTargets()

    expect(view.webContents.focus).not.toHaveBeenCalled()
    expect(setActiveSheetsWebContents).not.toHaveBeenCalledWith(
      view.webContents as unknown as WebContents,
    )
    expect(tabId).toBeTruthy()
  })
})
