import '../../mindmap/tests/setup'
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { createXmindDocument, openXmind, sheetsToOutline } from '@genoffice/xmind-engine'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { DocumentSession } from '../../mindmap/src/renderer/document/session'
import { copyDrawing } from '../../mindmap/src/renderer/export/snapshot'
import * as pcRender from '../../mindmap/src/renderer/export/render'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { MindmapDocumentController } from '../src/renderer/editors/mindmap/document'
import {
  buildMarkdownOutlineBytes,
  buildPdfFromSnapshot,
  buildSvgBytes,
  LANDSCAPE_A4_HEIGHT_PT,
  LANDSCAPE_A4_WIDTH_PT,
} from '../src/renderer/editors/mindmap/exportMap'
import { MindmapWorkspace } from '../src/renderer/editors/mindmap/MindmapWorkspace'
import type { EditorFrameProps, EditorHost } from '../src/renderer/editors/editorKind'

// Valid 1x1 white PNG bytes for PDF embedding test in jsdom (no browser SVG rasterizer).
const SAMPLE_PNG_1X1 = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
)

const roots: Array<{ unmount(): void; el: HTMLElement }> = []
afterEach(() => {
  while (roots.length > 0) {
    const item = roots.pop()!
    act(() => item.unmount())
    item.el.remove()
  }
})

async function renderTwoSheetWorkspace() {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
  const xdoc = await createXmindDocument({ sheetTitle: '시트 1', rootTitle: '중심 주제' })
  xdoc.sheets[0]!.rootTopic.children = {
    attached: [
      { id: 't-1', title: '항목 A' },
      { id: 't-2', title: '항목 B' },
    ],
  }
  xdoc.markChanged()
  const original = await xdoc.save()
  const reopened = await openXmind(original)
  if (reopened.status !== 'ok') throw new Error('failed to open fixture')
  const session = new DocumentSession(reopened.document, original)
  session.addSheet({ title: '시트 2', rootTitle: '두 번째 시트' })

  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      return { ok: true, name: String(args?.suggestedName ?? 'out') } as T
    },
    async listen() {
      return () => {}
    },
  }
  const client = createMobileClient(transport)
  const mobileSession: MobileDocSession = {
    sessionId: 's-exp',
    docKey: 'dk-exp',
    name: 'project.xmind',
    ext: 'xmind',
    format: 'xmind',
    writable: true,
    ephemeral: false,
  }
  const host: EditorHost = {
    client,
    markDirty: vi.fn(),
    updateSession: vi.fn(),
    setNotice: vi.fn(),
    showToast: vi.fn(),
    contentChanged: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSession: vi.fn(async () => {}),
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  const doc = new MindmapDocumentController(host, {
    session,
    notices: { preserved: 0, unknownTheme: false },
    mobileSession,
    recovered: false,
  })

  function Harness() {
    const [mode, setMode] = useState<DocumentMode>('view')
    const frame: EditorFrameProps = {
      client,
      docTitle: 'project.xmind',
      docFormat: 'xmind',
      saveState: 'saved',
      mode,
      canEdit: true,
      aiEnabled: false,
      aiPanelContent: null,
      onBack: vi.fn(),
      onEnterEdit: () => setMode('edit'),
      onDone: () => setMode('view'),
      onExitEdit: () => setMode('view'),
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      onShare: () => doc.openShareSheet(),
      onExportPdf: vi.fn(),
      onPrint: vi.fn(),
      printScope: 'sheet',
      onOpenBackups: vi.fn(),
    }
    return (
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <MindmapWorkspace
            doc={doc}
            workspaceProps={{ frame, mode, canEdit: true, lang: 'ko', theme: 'light' }}
          />
        </BackStackProvider>
      </MobileLocaleProvider>
    )
  }

  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => {
    root.render(<Harness />)
    await new Promise((r) => setTimeout(r, 30))
  })
  roots.push({ unmount: () => root.unmount(), el })
  return { el, doc, calls }
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 25))
  })
}

describe('V1 mindmap M3 exports (PC equivalence), share sheet, and presentation mode', () => {
  it('exports Markdown outline bytes identically to PC sheetsToOutline', async () => {
    const { doc } = await renderTwoSheetWorkspace()
    const mobileMd = buildMarkdownOutlineBytes(doc.session)
    const pcMd = new TextEncoder().encode(sheetsToOutline(doc.session.document.sheets))
    expect(Buffer.compare(Buffer.from(mobileMd), Buffer.from(pcMd))).toBe(0)
  })

  it('produces clean chrome-free SVG and landscape A4 PDF matching PC pageFit', async () => {
    const { doc } = await renderTwoSheetWorkspace()
    const controller = doc.getActiveController()!
    const snapshot = await copyDrawing(
      {
        mind: controller.mind,
        readEntry: (name) => doc.session.document.readEntry(name),
      },
      { left: 0, top: 0, width: 640, height: 360 },
    )

    const svgText = new TextDecoder().decode(buildSvgBytes(snapshot))
    expect(svgText.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(svgText).toContain('<svg ')
    expect(svgText).toContain('<foreignObject ')
    expect(svgText).not.toContain('<script')
    expect(svgText).not.toContain('#input-box')
    expect(svgText).not.toContain('me-epd')

    // App theme (light vs dark) must not change exported SVG content.
    document.documentElement.dataset.theme = 'dark'
    try {
      const darkSnapshot = await copyDrawing(
        {
          mind: controller.mind,
          readEntry: (name) => doc.session.document.readEntry(name),
        },
        { left: 0, top: 0, width: 640, height: 360 },
      )
      expect(new TextDecoder().decode(buildSvgBytes(darkSnapshot))).toBe(svgText)
    } finally {
      delete document.documentElement.dataset.theme
    }

    const pdfBytes = await buildPdfFromSnapshot(snapshot, SAMPLE_PNG_1X1)
    expect(new TextDecoder().decode(pdfBytes.subarray(0, 5))).toBe('%PDF-')
    const parsedPdf = await PDFDocument.load(pdfBytes)
    expect(parsedPdf.getPageCount()).toBe(1)
    const page = parsedPdf.getPage(0)
    expect(Math.abs(page.getWidth() - LANDSCAPE_A4_WIDTH_PT)).toBeLessThan(1)
    expect(Math.abs(page.getHeight() - LANDSCAPE_A4_HEIGHT_PT)).toBeLessThan(1)
  })

  it('opens share sheet and invokes dedicated mindmap share/original commands', async () => {
    const { el, calls } = await renderTwoSheetWorkspace()
    await click(el.querySelector('[data-testid="editor-share-btn"]'))
    expect(el.querySelector('[data-testid="mindmap-share-sheet"]')).not.toBeNull()

    await click(el.querySelector('[data-testid="mindmap-share-md"]'))
    const mdCall = calls.find((c) => c.command === 'mobile_mindmap_share_export')
    expect(mdCall?.args?.mime).toBe('text/markdown')
    expect(mdCall?.args?.suggestedName).toBe('project.md')

    await click(el.querySelector('[data-testid="editor-share-btn"]'))
    await click(el.querySelector('[data-testid="mindmap-share-original"]'))
    await vi.waitFor(() => {
      const origCall = calls.find((c) => c.command === 'mobile_share_file')
      expect(origCall?.args?.suggestedName).toBe('project.xmind')
    })
  })

  it('enters presentation mode, locks edits, switches sheets, and exits cleanly', async () => {
    const { el, doc, calls } = await renderTwoSheetWorkspace()
    // Start in edit mode to verify present mode locks editing.
    await click(el.querySelector('[data-testid="editor-mode-toggle"]'))
    expect(doc.getActiveController()?.editable).toBe(true)

    await click(el.querySelector('[data-testid="editor-more-btn"]'))
    const startBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('발표 시작'),
    )
    await click(startBtn ?? null)

    expect(el.querySelector('[data-testid="mindmap-present-overlay"]')).not.toBeNull()
    expect(doc.getActiveController()?.editable).toBe(false)
    expect(el.querySelector('[data-testid="mindmap-present-counter"]')?.textContent).toBe(
      '시트 1 / 2',
    )
    expect(
      calls.some((c) => c.command === 'mobile_home_keep_screen_on' && c.args?.on === true),
    ).toBe(true)

    // Advance to sheet 2 via dock next button.
    await click(el.querySelector('[data-testid="mindmap-present-next"]'))
    expect(el.querySelector('[data-testid="mindmap-present-counter"]')?.textContent).toBe(
      '시트 2 / 2',
    )

    // Exit presentation mode via Escape key -> restores editability.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(el.querySelector('[data-testid="mindmap-present-overlay"]')).toBeNull()
    expect(doc.getActiveController()?.editable).toBe(true)
  })

  it('renders raster PDF PNG at pageFit.scale * 300dpi capped by PC pictureScale', async () => {
    const { doc } = await renderTwoSheetWorkspace()
    const controller = doc.getActiveController()!
    const snapshot = await copyDrawing(
      {
        mind: controller.mind,
        readEntry: (name) => doc.session.document.readEntry(name),
      },
      { left: 0, top: 0, width: 400, height: 200 },
    )
    const pngSpy = vi.spyOn(pcRender, 'snapshotPng').mockResolvedValue(SAMPLE_PNG_1X1)
    try {
      await buildPdfFromSnapshot(snapshot)
      const expectedFit = pcRender.pageFit(400, 200)
      const expectedScale = pcRender.pictureScale(400, 200, expectedFit.scale * (300 / 96))
      expect(pngSpy).toHaveBeenCalledWith(snapshot, expectedScale)
      // Must be ~6.25 (2x pageFit * 3.125 dpi), not the flat 2x PICTURE_SCALE.
      expect(expectedScale).toBeGreaterThan(5)
    } finally {
      pngSpy.mockRestore()
    }
  })

  it('keeps presentation-mode folding screen-only without dirtying the document', async () => {
    const { el, doc } = await renderTwoSheetWorkspace()
    // Add a child under t-1, then mark baseline clean so folding t-1 would dirty if synced.
    const ctrl = doc.getActiveController()!
    const key = doc.session.tabs()[0]!.key
    const view = doc.session.view(key)
    view.root.children[0]!.children.push({
      id: 't-1-child',
      title: '하위 항목',
      folded: false,
      labels: [],
      note: null,
      link: null,
      image: null,
      markers: [],
      style: {},
      titleRuns: null,
      line: {},
      summaries: [],
      children: [],
    })
    const applied = doc.session.apply(key, view, { step: false })
    expect(applied.ok).toBe(true)
    act(() => {
      ctrl.redraw()
    })
    const cleanBytes = await doc.session.produceBytes()
    doc.session.markWritten()
    expect(doc.session.dirty).toBe(false)

    await click(el.querySelector('[data-testid="mindmap-view-present"]'))
    expect(el.querySelector('[data-testid="mindmap-present-overlay"]')).not.toBeNull()
    expect(ctrl.editable).toBe(false)

    const branchEl = ctrl.mind.findEle('t-1')
    act(() => {
      ctrl.mind.expandNode(branchEl, false)
      ctrl.setAllFolded(true)
    })
    await new Promise((r) => setTimeout(r, 360))
    expect(doc.session.dirty).toBe(false)
    const afterBytes = await doc.session.produceBytes()
    expect(Buffer.compare(Buffer.from(afterBytes), Buffer.from(cleanBytes))).toBe(0)
  })
})
