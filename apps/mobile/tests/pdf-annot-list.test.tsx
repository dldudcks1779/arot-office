// The annotation list sheet (spec 3.7): an entry in [More] while viewing and editing
// (also on a document that cannot be edited); highlights, underlines, squiggles,
// strikeouts and memos only, in page order and top to bottom, under page headers; a
// linked highlight + memo is one row; a tap closes the sheet, scrolls there and marks
// the place briefly; a delete per row only while editing (undo brings it back); pages
// marked for deletion hide their rows; an empty state; pages read one by one with a
// progress line, stopped when the sheet closes.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { loadSavedAnnots } from '../../pdf/src/renderer/annotation-catalog'
import {
  FREETEXT_RECT,
  FREETEXT_TEXT,
  SECOND_FREETEXT_TEXT,
  inkKindsPdf,
} from '../../pdf/tests/helpers/ink-kinds-pdf'
import { DEFAULT_HIGHLIGHT_PENS } from '../../pdf/src/renderer/selection-colors'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { newNoteOp, textRunsOf } from '../src/renderer/editors/pdf/features/annot'
import { ANNOT_LIST_FLASH_MS } from '../src/renderer/editors/pdf/features/annot/AnnotListSheet'
import { linkedNoteOps } from '../src/renderer/editors/pdf/features/annot/noteLink'
import { pdfPageGeom, type PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { spyScrollTop } from './helpers/pdfStageLayout'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const t = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

// ── fixtures ────────────────────────────────────────────────────────────────

async function textPdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) {
    doc.addPage([400, 500]).drawText(text, { x: 40, y: 400, size: 14, font })
  }
  return doc.save({ useObjectStreams: false })
}

/** Quads over "Hello" (x 40..80) of a page's one line at y 400. */
const HELLO = [[40, 414, 78, 414, 40, 398, 78, 398]]
/** A quad far below the text: an area highlight. */
const AREA = [[60, 160, 300, 160, 60, 60, 300, 60]]
const YELLOW = [...DEFAULT_HIGHLIGHT_PENS[0]!] as [number, number, number]
const RED: [number, number, number] = [0.86, 0.22, 0.18]

const markup = (pageIndex: number, type: string, quads: number[][], color = YELLOW) =>
  ({ op: 'addMarkup', markup: { pageIndex, type, color, quads } }) as const

function session(): MobileDocSession {
  return {
    sessionId: 's1',
    docKey: 'k1',
    name: 'sample.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
  }
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

function fakeHost(fileBytes: Uint8Array): EditorHost {
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async () => ({}),
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  return {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: () => {},
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(bytes: Uint8Array) {
  const model = await openPdfModel({
    bytes,
    fileName: 'sample.pdf',
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(model)
  const doc = startPdfEditDocument(fakeHost(bytes), model, {
    session: session(),
    unlockProbe: pcUnlockProbe,
  })
  docs.push(doc)
  return { doc, edit: doc.editSession }
}

const roots: { root: Root; host: HTMLElement }[] = []
function mount(doc: PdfEditDocument, mode: 'view' | 'edit', canEdit = true): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  act(() => {
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">
          <Workspace
            frame={{
              docTitle: 'sample.pdf',
              docFormat: 'pdf' as const,
              saveState: 'saved' as const,
              mode,
              canEdit,
              aiEnabled: false,
              noticeBanner: null,
              onBack: () => {},
              onEnterEdit: () => {},
              onDone: () => {},
              onExitEdit: () => {},
              onSave: () => {},
              onSaveAs: () => {},
              onShare: () => {},
              onOpenBackups: () => {},
              aiPanelContent: null,
            }}
            mode={mode}
            canEdit={canEdit}
            lang="ko"
            theme="light"
          />
        </MobileLocaleProvider>
      </BackStackProvider>,
    )
  })
  return host
}

async function settle(until: () => boolean, tries = 300): Promise<void> {
  for (let i = 0; i < tries && !until(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
  expect(until()).toBe(true)
}

const q = (root: ParentNode, testId: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const qa = (root: ParentNode, testId: string) => [
  ...root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
]

function click(el: Element | null) {
  expect(el).not.toBeNull()
  act(() => void (el as HTMLElement).click())
}

const sheet = () => q(document, 'pdf-annot-list-sheet')
const listRows = () => qa(document, 'pdf-annot-list-row')
const listDone = () => sheet() !== null && q(document, 'pdf-annot-list-loading') === null

/** [More] → [Annotation list], then waits for every page to be read. */
async function openList(host: HTMLElement) {
  click(q(host, 'editor-more-btn'))
  click(q(document, 'editor-more-pdfAnnotList'))
  await settle(listDone)
}

/** The header texts and row kinds of the list, in screen order. */
function listShape(): string[] {
  const out: string[] = []
  for (const el of sheet()!.querySelectorAll<HTMLElement>(
    '[data-testid="pdf-annot-list-page"], [data-testid="pdf-annot-list-row"]',
  )) {
    out.push(el.dataset.testid === 'pdf-annot-list-page' ? `# ${el.textContent}` : el.dataset.kind!)
  }
  return out
}

async function pageRuns(model: PdfOpenedDocument, pageIndex: number) {
  const page = await model.proxy.getPage(pageIndex + 1)
  const content = await page.getTextContent()
  return textRunsOf(content.items, content.styles as Parameters<typeof textRunsOf>[1])
}

/** A memo linked to "Hello" of page 0 (its light highlight and the memo). */
async function linkedMemo(edit: PdfEditDocument['editSession'], contents: string) {
  const model = edit.getModel()
  const saved = await loadSavedAnnots(model.proxy, 0)
  return linkedNoteOps({
    world: { edits: edit.services.getEdits(), saved: (i) => (i === 0 ? saved.markups : []) },
    pageIndex: 0,
    quads: HELLO,
    noteId: 'memo1',
    contents,
    author: 'Kim',
    now: 5,
    page: pdfPageGeom(model, 0),
    runs: await pageRuns(model, 0),
  })
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    if (asset === 'hb-subset.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
    }
    throw new Error(`asset not used by these tests: ${asset}`)
  })
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  setSharedPdfEngine(createInThreadPdfEngine())
  window.localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

// ── tests ───────────────────────────────────────────────────────────────────

describe('annotation list entry (spec 3.7)', () => {
  it.each([
    ['view', true],
    ['edit', true],
    ['view', false],
  ] as const)(
    'is in [More] while %s (editable: %s) and opens the list sheet',
    async (mode, can) => {
      const { doc } = await startDoc(await textPdf(['Hello world']))
      const host = mount(doc, mode, can)
      click(q(host, 'editor-more-btn'))
      const entry = q(document, 'editor-more-pdfAnnotList')
      expect(entry?.textContent).toContain(t('pdfAnnotList'))
      click(entry)
      await settle(listDone)
      expect(sheet()).not.toBeNull()
      expect(q(document, 'editor-more-sheet')).toBeNull()
    },
  )
})

describe('annotation list rows (spec 3.7)', () => {
  it('lists markups and memos only, by page then top to bottom, under page headers', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world', 'Second page']))
    expect(
      edit.services.dispatch([
        markup(1, 'squiggly', HELLO),
        markup(0, 'underline', [[40, 214, 140, 214, 40, 198, 140, 198]], RED),
        markup(0, 'strikeout', HELLO, RED),
        newNoteOp({
          id: 'n1',
          pageIndex: 0,
          at: [300, 300],
          contents: 'Look here',
          author: '',
          now: 1,
        }),
        {
          op: 'addDrawing',
          drawing: { kind: 'rect', pageIndex: 0, color: RED, width: 2, rect: [50, 50, 150, 120] },
        },
        {
          op: 'addDrawing',
          drawing: { kind: 'ink', pageIndex: 1, color: RED, width: 2, paths: [[10, 10, 50, 50]] },
        },
      ] as never).failures,
    ).toEqual([])
    const host = mount(doc, 'view')
    await openList(host)
    expect(listShape()).toEqual([
      `# ${t('pdfViewPageLabel', { page: 1 })}`,
      'strikeout',
      'note',
      'underline',
      `# ${t('pdfViewPageLabel', { page: 2 })}`,
      'squiggly',
    ])
    const [strike, note] = listRows()
    expect(strike!.textContent).toContain('Hello')
    expect(strike!.textContent).toContain(t('pdfAnnotStrikeout'))
    expect(note!.textContent).toContain('Look here')
  })

  it('shows a linked highlight + memo as one row and an area highlight as a picture area', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    expect(edit.services.dispatch(await linkedMemo(edit, 'Check this')).failures).toEqual([])
    expect(edit.services.dispatch([markup(0, 'highlight', AREA)] as never).failures).toEqual([])
    const host = mount(doc, 'view')
    await openList(host)
    const rows = listRows()
    expect(rows.map((r) => r.dataset.kind)).toEqual(['highlight', 'highlight'])
    expect(rows[0]!.dataset.linked).toBe('true')
    expect(rows[0]!.textContent).toContain('Hello')
    expect(rows[0]!.textContent).toContain('Check this')
    expect(rows[0]!.textContent).toContain('Kim')
    expect(rows[0]!.textContent).toContain(
      t('pdfAnnotListLinked', { kind: t('pdfAnnotHighlight') }),
    )
    expect(rows[1]!.textContent).toContain(t('pdfAnnotListArea'))
  })

  it('shows a saved author but never the PC default name', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    expect(edit.services.dispatch([markup(0, 'highlight', HELLO)] as never).failures).toEqual([])
    expect(await edit.services.saveNow()).toBe(true)
    edit.services.setRequestExtras({ annotationAuthor: 'Park' })
    expect(edit.services.dispatch([markup(0, 'underline', AREA, RED)] as never).failures).toEqual(
      [],
    )
    expect(await edit.services.saveNow()).toBe(true)
    const host = mount(doc, 'view')
    await openList(host)
    const rows = listRows()
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.textContent).join('|')).not.toContain('GenOffice')
    expect(q(rows[0]!, 'pdf-annot-list-meta')).toBeNull()
    expect(q(rows[1]!, 'pdf-annot-list-meta')?.textContent).toBe('Park')
  })

  it('hides the rows of a page marked for deletion', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world', 'Second page']))
    expect(
      edit.services.dispatch([
        markup(0, 'highlight', HELLO),
        markup(1, 'highlight', HELLO),
        { op: 'deletePage', pageIndex: 1 },
      ] as never).failures,
    ).toEqual([])
    const host = mount(doc, 'edit')
    await openList(host)
    expect(listShape()).toEqual([`# ${t('pdfViewPageLabel', { page: 1 })}`, 'highlight'])
  })

  it('follows page deletes, restores and moves made while the sheet is open', async () => {
    const { doc, edit } = await startDoc(
      await textPdf(['Hello world', 'Second page', 'Third page']),
    )
    // saved marks: their rows come from reading the pages
    expect(
      edit.services.dispatch([
        markup(0, 'highlight', HELLO),
        markup(1, 'underline', HELLO, RED),
        markup(2, 'squiggly', HELLO),
      ] as never).failures,
    ).toEqual([])
    expect(await edit.services.saveNow()).toBe(true)
    expect(edit.services.dispatch([{ op: 'deletePage', pageIndex: 1 }] as never).failures).toEqual(
      [],
    )
    const host = mount(doc, 'edit')
    await openList(host)
    const page = (n: number) => `# ${t('pdfViewPageLabel', { page: n })}`
    expect(listShape()).toEqual([page(1), 'highlight', page(3), 'squiggly'])
    const proxy = edit.getModel().proxy
    const asked: number[] = []
    const getPage = proxy.getPage.bind(proxy)
    vi.spyOn(proxy, 'getPage').mockImplementation((n: number) => {
      asked.push(n)
      return getPage(n)
    })
    // undo brings page 2 back: its row shows while the sheet stays open
    await act(async () => {
      await edit.store.undo()
    })
    await settle(() => listShape().includes('underline') && listDone())
    expect(listShape()).toEqual([page(1), 'highlight', page(2), 'underline', page(3), 'squiggly'])
    // a move puts the rows in the new order
    expect(
      edit.services.dispatch([{ op: 'setPageOrder', order: [2, 0, 1] }] as never).failures,
    ).toEqual([])
    await settle(() => listShape()[1] === 'squiggly' && listDone())
    expect(listShape()).toEqual([page(3), 'squiggly', page(1), 'highlight', page(2), 'underline'])
    // deleting a page while open hides its rows
    expect(edit.services.dispatch([{ op: 'deletePage', pageIndex: 0 }] as never).failures).toEqual(
      [],
    )
    await settle(() => !listShape().includes('highlight'))
    expect(listShape()).toEqual([page(3), 'squiggly', page(2), 'underline'])
    // only the page that was never read is read; the others are not read again
    expect(new Set(asked)).toEqual(new Set([2]))
  }, 60_000)

  it('shows the empty state when there is nothing to list', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world', 'Second page']))
    const host = mount(doc, 'view')
    await openList(host)
    expect(listRows()).toHaveLength(0)
    expect(q(document, 'pdf-annot-list-empty')?.textContent).toContain(t('pdfAnnotListEmpty'))
  })
})

describe('annotation list actions (spec 3.7)', () => {
  it('a tap closes the sheet, scrolls to the place and marks it briefly', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world', 'Second page']))
    expect(edit.services.dispatch([markup(1, 'highlight', HELLO)] as never).failures).toEqual([])
    const host = mount(doc, 'view')
    await settle(() => host.querySelector('.m-pdf-page') !== null)
    const scroll = spyScrollTop(host)
    await openList(host)
    expect(scroll.writes).toEqual([])
    click(q(listRows()[0]!, 'pdf-annot-list-go'))
    expect(sheet()).toBeNull()
    expect(scroll.writes.length).toBeGreaterThan(0)
    const pages = host.querySelectorAll<HTMLElement>('.m-pdf-page')
    await settle(() => q(pages[1]!, 'pdf-annot-list-flash') !== null)
    expect(q(pages[0]!, 'pdf-annot-list-flash')).toBeNull()
    await act(async () => {
      await new Promise((r) => setTimeout(r, ANNOT_LIST_FLASH_MS + 50))
    })
    expect(q(host, 'pdf-annot-list-flash')).toBeNull()
  })

  it('has no delete while viewing', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    expect(edit.services.dispatch([markup(0, 'highlight', HELLO)] as never).failures).toEqual([])
    const host = mount(doc, 'view')
    await openList(host)
    expect(listRows()).toHaveLength(1)
    expect(qa(document, 'pdf-annot-list-delete')).toHaveLength(0)
  })

  it('deletes a linked row whole while editing, and undo brings it back', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    expect(edit.services.dispatch(await linkedMemo(edit, 'Check this')).failures).toEqual([])
    expect(edit.services.dispatch([markup(0, 'underline', AREA, RED)] as never).failures).toEqual(
      [],
    )
    const host = mount(doc, 'edit')
    await openList(host)
    expect(listRows()).toHaveLength(2)
    const linked = listRows().find((r) => r.dataset.linked === 'true')!
    click(q(linked, 'pdf-annot-list-delete'))
    // the highlight and its memo are gone together; the sheet stays open
    expect(sheet()).not.toBeNull()
    expect(listRows().map((r) => r.dataset.kind)).toEqual(['underline'])
    const edits = edit.services.getEdits()
    expect(edits.markups.map((m) => m.type)).toEqual(['underline'])
    expect(edits.drawings.filter((d) => d.input.kind === 'note')).toEqual([])
    await act(async () => {
      await edit.store.undo()
    })
    expect(listRows()).toHaveLength(2)
    expect(listRows().some((r) => r.dataset.linked === 'true')).toBe(true)
  })

  it('deletes a saved markup from the file while editing', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    expect(edit.services.dispatch([markup(0, 'highlight', HELLO)] as never).failures).toEqual([])
    expect(await edit.services.saveNow()).toBe(true)
    const host = mount(doc, 'edit')
    await openList(host)
    click(q(listRows()[0]!, 'pdf-annot-list-delete'))
    expect(listRows()).toHaveLength(0)
    expect(edit.services.getEdits().annotDeletes).toHaveLength(1)
  })
})

describe('annotation list loading (spec 3.7)', () => {
  it('reads pages one by one with a progress line and stops when the sheet closes', async () => {
    const pages = Array.from({ length: 30 }, (_, i) => `Page ${i + 1}`)
    const { doc, edit } = await startDoc(await textPdf(pages))
    expect(
      edit.services.dispatch([
        markup(0, 'highlight', HELLO),
        markup(29, 'underline', HELLO),
      ] as never).failures,
    ).toEqual([])
    const host = mount(doc, 'view')
    const proxy = edit.getModel().proxy
    const asked = new Set<number>()
    const getPage = proxy.getPage.bind(proxy)
    vi.spyOn(proxy, 'getPage').mockImplementation((n: number) => {
      asked.add(n)
      return getPage(n)
    })
    click(q(host, 'editor-more-btn'))
    click(q(document, 'editor-more-pdfAnnotList'))
    // the progress line shows while pages are read
    expect(q(document, 'pdf-annot-list-loading')?.textContent).toContain(
      t('pdfAnnotListLoading', { done: 0, total: 30 }),
    )
    // closing right away stops the reading after the page in hand
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(sheet()).toBeNull()
    for (let i = 0; i < 20; i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 5))
      })
    }
    expect(asked.size).toBeLessThan(5)
    // opening again goes on to the end
    click(q(host, 'editor-more-btn'))
    click(q(document, 'editor-more-pdfAnnotList'))
    await settle(listDone, 2000)
    expect(asked.size).toBe(30)
    expect(listShape()).toEqual([
      `# ${t('pdfViewPageLabel', { page: 1 })}`,
      'highlight',
      `# ${t('pdfViewPageLabel', { page: 30 })}`,
      'underline',
    ])
  }, 60_000)
})

// ── text boxes (ink spec S15) ───────────────────────────────────────────────

/** A pending text box (the text box tool's drawing). */
const newBox = (pageIndex: number, text: string, rect: [number, number, number, number]) =>
  ({
    op: 'addDrawing',
    drawing: {
      kind: 'freetext',
      pageIndex,
      rect,
      text,
      fontSize: 12,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
    },
  }) as const

/** The saved FreeText annotations of a page as PDF.js reads them. */
async function savedBoxes(model: PdfOpenedDocument, pageIndex: number) {
  const page = await model.proxy.getPage(pageIndex + 1)
  const annots = (await page.getAnnotations()) as {
    id: string
    subtype: string
    contentsObj?: { str: string }
  }[]
  return annots
    .filter((a) => a.subtype === 'FreeText')
    .map((a) => ({ objNum: Number(/^(\d+)R$/.exec(a.id)![1]), text: a.contentsObj?.str ?? '' }))
}

describe('annotation list text boxes (ink spec S15)', () => {
  it('lists saved and pending text boxes by their first line, never pen strokes', async () => {
    const { doc, edit } = await startDoc(await inkKindsPdf())
    expect(
      edit.services.dispatch([newBox(0, '\n  New box  \nmore', [50, 450, 200, 480])] as never)
        .failures,
    ).toEqual([])
    const host = mount(doc, 'view')
    await openList(host)
    expect(listShape()).toEqual([
      `# ${t('pdfViewPageLabel', { page: 1 })}`,
      'freetext',
      'highlight',
      'note',
      'freetext',
      `# ${t('pdfViewPageLabel', { page: 2 })}`,
      'freetext',
    ])
    const rows = listRows()
    expect(rows[0]!.textContent).toContain('New box')
    expect(rows[0]!.textContent).not.toContain('more')
    expect(rows[0]!.textContent).toContain(t('pdfEditTextBox'))
    expect(rows[3]!.textContent).toContain('First line')
    expect(rows[3]!.textContent).not.toContain('Second line')
    expect(q(rows[3]!, 'pdf-annot-list-meta')?.textContent).toBe('Lee')
    expect(rows[4]!.textContent).toContain(SECOND_FREETEXT_TEXT)
  })

  it('shows a blank text box by its kind', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    expect(edit.services.dispatch([newBox(0, '  ', [50, 50, 200, 90])] as never).failures).toEqual(
      [],
    )
    const host = mount(doc, 'view')
    await openList(host)
    expect(listRows().map((r) => r.dataset.kind)).toEqual(['freetext'])
    expect(q(listRows()[0]!, 'pdf-annot-list-go')!.textContent).toContain(t('pdfEditTextBox'))
  })

  it('a tap on a text box goes to its page', async () => {
    const { doc } = await startDoc(await inkKindsPdf())
    const host = mount(doc, 'view')
    await settle(() => host.querySelectorAll('.m-pdf-page').length === 2)
    await openList(host)
    const margin = listRows().find((r) => r.textContent?.includes(SECOND_FREETEXT_TEXT))!
    click(q(margin, 'pdf-annot-list-go'))
    expect(sheet()).toBeNull()
    const pages = host.querySelectorAll<HTMLElement>('.m-pdf-page')
    await settle(() => q(pages[1]!, 'pdf-annot-list-flash') !== null)
  })

  it('deletes a saved text box from the file while editing', async () => {
    const { doc, edit } = await startDoc(await inkKindsPdf())
    const [box] = await savedBoxes(edit.getModel(), 0)
    const host = mount(doc, 'edit')
    await openList(host)
    const row = listRows().find((r) => r.textContent?.includes('First line'))!
    click(q(row, 'pdf-annot-list-delete'))
    expect(listRows().some((r) => r.textContent?.includes('First line'))).toBe(false)
    const deletes = edit.services.getEdits().annotDeletes
    expect(deletes).toHaveLength(1)
    expect(deletes[0]!.annot).toEqual({
      pageIndex: 0,
      objNum: box!.objNum,
      type: 'freetext',
      rect: FREETEXT_RECT,
      contents: FREETEXT_TEXT,
    })
    expect(await edit.services.saveNow()).toBe(true)
    // only the text box left the file: the pens, the highlight and the note stay
    const model = edit.getModel()
    expect(await savedBoxes(model, 0)).toEqual([])
    expect(await savedBoxes(model, 1)).toHaveLength(1)
    const page = await model.proxy.getPage(1)
    const kinds = ((await page.getAnnotations()) as { subtype: string }[]).map((a) => a.subtype)
    expect(kinds.sort()).toEqual(['Highlight', 'Ink', 'Ink', 'Ink', 'Text'])
  }, 60_000)

  it('drops a pending move before deleting a moved saved text box', async () => {
    const { doc, edit } = await startDoc(await inkKindsPdf())
    const [box] = await savedBoxes(edit.getModel(), 0)
    const annot = {
      pageIndex: 0,
      objNum: box!.objNum,
      type: 'freetext',
      rect: FREETEXT_RECT,
      contents: FREETEXT_TEXT,
    }
    expect(
      edit.services.dispatch([{ op: 'moveSavedAnnot', annot, dx: 0, dy: 200 }] as never).failures,
    ).toEqual([])
    const host = mount(doc, 'edit')
    await openList(host)
    // moved up 200: now above the highlight
    expect(listShape().slice(0, 3)).toEqual([
      `# ${t('pdfViewPageLabel', { page: 1 })}`,
      'freetext',
      'highlight',
    ])
    click(q(listRows()[0]!, 'pdf-annot-list-delete'))
    const edits = edit.services.getEdits()
    expect(edits.annotMoves ?? []).toEqual([])
    expect(edits.annotDeletes.map((d) => d.annot.objNum)).toEqual([box!.objNum])
    expect(listRows().some((r) => r.textContent?.includes('First line'))).toBe(false)
  })

  it("deletes a pending text box, a rewrite's new box included, and undo brings it back", async () => {
    const { doc, edit } = await startDoc(await inkKindsPdf())
    const [box] = await savedBoxes(edit.getModel(), 0)
    expect(
      edit.services.dispatch([
        {
          op: 'rewriteSavedAnnot',
          id: 'rw1',
          annot: {
            pageIndex: 0,
            objNum: box!.objNum,
            type: 'freetext',
            rect: FREETEXT_RECT,
            contents: FREETEXT_TEXT,
          },
          drawings: [newBox(0, 'Rewritten', FREETEXT_RECT).drawing],
        },
      ] as never).failures,
    ).toEqual([])
    const host = mount(doc, 'edit')
    await openList(host)
    // the rewritten box shows once, with its new text
    const boxes = () => listRows().filter((r) => r.dataset.kind === 'freetext')
    expect(boxes().map((r) => r.textContent?.includes('Rewritten'))).toEqual([true, false])
    click(q(boxes()[0]!, 'pdf-annot-list-delete'))
    expect(boxes()).toHaveLength(1)
    const edits = edit.services.getEdits()
    expect(edits.drawings.filter((d) => d.input.kind === 'freetext')).toEqual([])
    // the rewrite's delete stays: the old box goes on save
    expect(edits.annotDeletes.map((d) => d.annot.objNum)).toEqual([box!.objNum])
    await act(async () => {
      await edit.store.undo()
    })
    expect(boxes().map((r) => r.textContent?.includes('Rewritten'))).toEqual([true, false])
  })
})
