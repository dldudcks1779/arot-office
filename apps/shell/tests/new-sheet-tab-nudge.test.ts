import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const realpathSync = ((path?: string) => {
    if (path === undefined) return undefined
    return path
  }) as typeof import('node:fs').realpathSync
  realpathSync.native = realpathSync as typeof import('node:fs').realpathSync.native
  return { ...actual, realpathSync }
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
  onceListeners: Map<string, Array<() => void>>
  emitOnce: (event: string) => void
}

interface FakeView {
  webContents: FakeWebContents
  setVisible: ReturnType<typeof vi.fn>
  setBounds: ReturnType<typeof vi.fn>
}

let nextWcId = 1

function makeFakeView(): FakeView {
  const onceListeners = new Map<string, Array<() => void>>()
  let destroyed = false
  let crashed = false
  return {
    webContents: {
      id: nextWcId++,
      onceListeners,
      on: vi.fn(),
      once: vi.fn((event: string, handler: () => void) => {
        const list = onceListeners.get(event) ?? []
        list.push(handler)
        onceListeners.set(event, list)
      }),
      close: vi.fn(() => {
        destroyed = true
      }),
      reload: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => destroyed),
      isCrashed: vi.fn(() => crashed),
      emitOnce: (event: string) => {
        if (event === 'destroyed') destroyed = true
        if (event === 'crashed') crashed = true
        const list = onceListeners.get(event) ?? []
        onceListeners.delete(event)
        for (const fn of list) fn()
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

vi.mock('../../docs/src/main/docs-main', () => ({
  createDocsView: vi.fn(() => makeFakeView()),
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
const requestSheetsClose = vi.fn(() => Promise.resolve(true))
const setActiveSheetsWebContents = vi.fn()
const setSheetsNewBlank = vi.fn()
const sheetsPendingEditCount = vi.fn(() => 0)

vi.mock('../../sheets/src/main/sheets-main', () => ({
  createSheetsView: (...args: unknown[]) => createSheetsView(...(args as [])),
  nudgeQueuedWorkbook: (...args: unknown[]) => nudgeQueuedWorkbook(...args),
  queueWorkbookForView: (...args: unknown[]) => queueWorkbookForView(...args),
  requestSheetsClose: (...args: unknown[]) => requestSheetsClose(...(args as [])),
  setActiveSheetsWebContents: (...args: unknown[]) => setActiveSheetsWebContents(...args),
  setSheetsNewBlank: (...args: unknown[]) => setSheetsNewBlank(...args),
  sheetsPendingEditCount: (...args: unknown[]) => sheetsPendingEditCount(...(args as [])),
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
import { createTargetedWorkbookNudger, TabManager } from '../src/main/tab-manager'

const indexSource = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
const sheetsMainSource = readFileSync(
  join(__dirname, '../../sheets/src/main/sheets-main.ts'),
  'utf8',
)

function section(text: string, start: string, end: string): string {
  const from = text.indexOf(start)
  const to = text.indexOf(end, from)
  return from >= 0 && to > from ? text.slice(from, to) : ''
}

describe('createTargetedWorkbookNudger', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    nextWcId = 1
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('targets the specific new tab webContents without leaking to another active sheets tab', () => {
    const tabA = makeFakeView().webContents
    const tabB = makeFakeView().webContents
    const queued = new Set<number>([tabB.id])
    const nudged: number[] = []

    const nudger = createTargetedWorkbookNudger({
      getActiveWebContents: () => tabA as unknown as WebContents,
      hasQueuedWorkbook: (wc) => queued.has(wc.id),
      nudge: (wc) => {
        nudged.push(wc.id)
      },
      hasSheetsTab: () => true,
    })

    nudger.start(tabB as unknown as WebContents)
    expect(nudged).toEqual([tabB.id])

    vi.advanceTimersByTime(1400)
    expect(nudged).toEqual([tabB.id, tabB.id, tabB.id])
    expect(nudged).not.toContain(tabA.id)

    queued.delete(tabB.id)
    vi.advanceTimersByTime(1400)
    expect(nudged).toEqual([tabB.id, tabB.id, tabB.id])
  })

  it('tracks independent timers when two sheets tabs open concurrently', () => {
    const tabA = makeFakeView().webContents
    const tabB = makeFakeView().webContents
    const queued = new Set<number>([tabA.id, tabB.id])
    const nudged: number[] = []

    const nudger = createTargetedWorkbookNudger({
      getActiveWebContents: () => tabB as unknown as WebContents,
      hasQueuedWorkbook: (wc) => queued.has(wc.id),
      nudge: (wc) => {
        nudged.push(wc.id)
      },
      hasSheetsTab: () => true,
    })

    nudger.start(tabA as unknown as WebContents)
    nudger.start(tabB as unknown as WebContents)
    expect(nudged).toEqual([tabA.id, tabB.id])

    // Consume tabA only; tabB must keep nudging on its own timer.
    queued.delete(tabA.id)
    vi.advanceTimersByTime(700)
    expect(nudged).toEqual([tabA.id, tabB.id, tabB.id])

    queued.delete(tabB.id)
    vi.advanceTimersByTime(1400)
    expect(nudged).toEqual([tabA.id, tabB.id, tabB.id])
  })

  it('stops nudging immediately when the target webContents is destroyed or crashes', () => {
    const tab = makeFakeView().webContents
    const queued = new Set<number>([tab.id])
    const nudged: number[] = []

    const nudger = createTargetedWorkbookNudger({
      getActiveWebContents: () => tab as unknown as WebContents,
      hasQueuedWorkbook: (wc) => queued.has(wc.id),
      nudge: (wc) => {
        nudged.push(wc.id)
      },
      hasSheetsTab: () => true,
    })

    nudger.start(tab as unknown as WebContents)
    expect(nudged).toEqual([tab.id])

    tab.emitOnce('destroyed')
    vi.advanceTimersByTime(2100)
    expect(nudged).toEqual([tab.id])
  })

  it('stops nudging after the 30-second deadline', () => {
    const tab = makeFakeView().webContents
    const queued = new Set<number>([tab.id])
    const nudged: number[] = []

    const nudger = createTargetedWorkbookNudger({
      getActiveWebContents: () => tab as unknown as WebContents,
      hasQueuedWorkbook: (wc) => queued.has(wc.id),
      nudge: (wc) => {
        nudged.push(wc.id)
      },
      hasSheetsTab: () => true,
    })

    nudger.start(tab as unknown as WebContents)
    vi.advanceTimersByTime(35_000)
    const countAtTimeout = nudged.length
    vi.advanceTimersByTime(5_000)
    expect(nudged.length).toBe(countAtTimeout)
  })
})

describe('TabManager.openSheetsTab loadError mode', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    nextWcId = 1
  })

  it('opens a fresh view in openingWorkbook state without calling setSheetsNewBlank or reusing a spare view', () => {
    vi.useFakeTimers()
    try {
      const shellWindow = {
        contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
        getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
        isDestroyed: vi.fn(() => false),
        isFocused: vi.fn(() => true),
        isMinimized: vi.fn(() => false),
        on: vi.fn(),
        webContents: { id: 999, once: vi.fn(), focus: vi.fn() },
      }
      const manager = new TabManager(
        shellWindow as unknown as BrowserWindow,
        vi.fn(),
        vi.fn(),
        () => 'Untitled',
      )

      // Warm a spare sheets view first.
      manager.openSheetsTab('/tmp/existing.xlsx')
      vi.advanceTimersByTime(3000)
      expect(createSheetsView).toHaveBeenCalledTimes(2)
      setSheetsNewBlank.mockClear()
      createSheetsView.mockClear()

      const id = manager.openSheetsTab(undefined, { loadError: 'EACCES: permission denied' })
      expect(id).toBeTruthy()
      expect(setSheetsNewBlank).not.toHaveBeenCalled()
      expect(createSheetsView).toHaveBeenCalledTimes(1)
      expect(createSheetsView).toHaveBeenCalledWith({
        includeAiHandlers: false,
        openingWorkbook: true,
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('shell newSheetTab and targeted nudge wiring', () => {
  const newSheetTab = section(
    indexSource,
    'async function newSheetTab',
    'function surfaceNewTabError',
  )
  const nudgeSection = section(
    indexSource,
    'function startQueuedWorkbookNudge',
    '// ---- project folders',
  )

  it('does not silently fall back to in-memory demo mode when blank xlsx creation fails', () => {
    expect(newSheetTab).not.toContain('newBlank: true')
    expect(newSheetTab).toContain('loadError')
    expect(newSheetTab).toContain('notifyQueuedWorkbookLoadFailed')
  })

  it('passes the newly created sheets tab webContents to startQueuedWorkbookNudge', () => {
    expect(newSheetTab).toMatch(/startQueuedWorkbookNudge\([^)]+\)/)
  })

  it('targets a specific webContents instead of global sendSheetsMenuAction in startQueuedWorkbookNudge', () => {
    expect(nudgeSection).toContain('targetContents?: WebContents')
    expect(nudgeSection).not.toContain("sendSheetsMenuAction('open')")
  })

  it('exports targeted queued-workbook failure notice and view check in sheets-main', () => {
    expect(sheetsMainSource).toContain('export function hasQueuedWorkbookForView(')
    expect(sheetsMainSource).toContain('export function notifyQueuedWorkbookLoadFailed(')
    expect(sheetsMainSource).toContain('SHEETS_WORKBOOK_LOAD_FAILED_CHANNEL')
    expect(sheetsMainSource).toContain('SHEETS_RETRY_WORKBOOK_LOAD_CHANNEL')
  })
})
