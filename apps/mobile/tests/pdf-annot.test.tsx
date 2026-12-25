// Mobile PDF annotations (track T2, PDF-T5): text markup and sticky notes go into the
// pending edits in the PC shape (markups, note drawings, noteEdits, annotDeletes) by
// the PC rules (same-color pen removes, another color recolors, saved markups are
// replaced), touch selection over the page text, remembered colors, the author name,
// and nothing changes outside edit mode.
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, Fragment, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { loadSavedAnnots } from '../../pdf/src/renderer/annotation-catalog'
import { buildNoteThreads } from '../../pdf/src/renderer/note-threads'
import { DEFAULT_HIGHLIGHT_PENS, HIGHLIGHT_PENS_KEY } from '../../pdf/src/renderer/selection-colors'
import type { SavePdfRequest } from '../../pdf/src/shared/ipc'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  annotFeature,
  caretAt,
  MEMO_AUTHOR_KEY,
  markupAt,
  newNoteOp,
  noteDeleteOps,
  noteEditOps,
  pageThreads,
  paintOps,
  replyOp,
  selectionQuads,
  selectionText,
  textRunsOf,
  type MarkupWorld,
} from '../src/renderer/editors/pdf/features/annot'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MARKUP_COLORS } from '../../pdf/src/renderer/annotations'
import {
  findNoteLinks,
  lineTextRight,
  NOTE_LINK_HIGHLIGHT,
  noteAnchorFor,
} from '../src/renderer/editors/pdf/features/annot/noteLink'
import { PENDING_VIEW_ACTION_MS } from '../src/renderer/editors/pdf/features/annot/useAnnotFeature'
import { swallowPressClick } from '../src/renderer/editors/pdf/features/annot/pressClickGuard'
import { closestPaletteColor } from '../src/renderer/editors/pdf/features/annot/penSlots'
import {
  AREA_KIND_NOTICE_KEY,
  PEN_SLOT_LAST_BY_KIND_KEY,
  PEN_SLOT_SELECTED_KEY,
  PEN_SLOTS_KEY,
} from '../src/renderer/editors/pdf/features/annot/prefs'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { spyScrollTop, stageItemsAbovePages } from './helpers/pdfStageLayout'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))

// ── fixtures ────────────────────────────────────────────────────────────────

async function textPdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) {
    doc.addPage([400, 500]).drawText(text, { x: 40, y: 400, size: 14, font })
  }
  return doc.save({ useObjectStreams: false })
}

/** A page full of text (not sparse): 30 lines from x 60 to about 380. */
async function densePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  for (let i = 0; i < 30; i++) {
    page.drawText('Lorem ipsum dolor sit amet consectetur adipiscing elit', {
      x: 60,
      y: 470 - i * 15,
      size: 11,
      font,
    })
  }
  return doc.save({ useObjectStreams: false })
}

const QUADS = [[40, 414, 120, 414, 40, 398, 120, 398]]
const YELLOW = [...DEFAULT_HIGHLIGHT_PENS[0]!] as [number, number, number]
const GREEN = [...DEFAULT_HIGHLIGHT_PENS[1]!] as [number, number, number]

function session(over: Partial<MobileDocSession> = {}): MobileDocSession {
  return {
    sessionId: 's1',
    docKey: 'k1',
    name: 'sample.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
    ...over,
  }
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

function fakeClient(fileBytes: Uint8Array) {
  const saved: Uint8Array[] = []
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async (_sessionId: string, bytesBase64: string) => {
      saved.push(fromBase64(bytesBase64))
      return {}
    },
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  return { client, saved }
}

function fakeHost(client: MobileClient) {
  const toasts: string[] = []
  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  return { host, toasts }
}

const requests: SavePdfRequest[] = []
function recordingEngine(): PdfEngine {
  const inner = createInThreadPdfEngine()
  return {
    ...inner,
    saveBytes: async (source, request) => {
      requests.push(request)
      return inner.saveBytes(source, request)
    },
  }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(bytes: Uint8Array) {
  const fake = fakeClient(bytes)
  const { host, toasts } = fakeHost(fake.client)
  const s = session()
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
  const doc = startPdfEditDocument(host, model, { session: s, unlockProbe: pcUnlockProbe })
  docs.push(doc)
  return { doc, edit: doc.editSession, fake, toasts }
}

/** A document whose page 0 already carries `ops` saved in the file. */
async function startSavedDoc(
  ops: Parameters<PdfEditDocument['editSession']['services']['dispatch']>[0],
) {
  const started = await startDoc(await textPdf(['Hello world']))
  expect(started.edit.services.dispatch(ops).failures).toEqual([])
  expect(await started.edit.services.saveNow()).toBe(true)
  requests.length = 0
  return started
}

async function worldOf(edit: PdfEditDocument['editSession']): Promise<MarkupWorld> {
  const saved = await loadSavedAnnots(edit.getModel().proxy, 0)
  return { edits: edit.services.getEdits(), saved: (i) => (i === 0 ? saved.markups : []) }
}

/** The text runs of page 0, as the feature reads them. */
async function pageRuns(edit: PdfEditDocument['editSession']) {
  const page = await edit.getModel().proxy.getPage(1)
  const content = await page.getTextContent()
  return textRunsOf(content.items, content.styles as Parameters<typeof textRunsOf>[1])
}

const roots: { root: Root; host: HTMLElement }[] = []
function mountWorkspace(
  doc: PdfEditDocument,
  mode: 'view' | 'edit' = 'edit',
  options: { backStack?: boolean } = {},
): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  const Frame = options.backStack ? BackStackProvider : Fragment
  act(() => {
    root.render(
      <Frame>
        <MobileLocaleProvider lang="ko">
          <Workspace
            frame={{
              docTitle: 'sample.pdf',
              docFormat: 'pdf' as const,
              saveState: 'saved' as const,
              mode,
              canEdit: true,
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
            canEdit
            lang="ko"
            theme="dark"
          />
        </MobileLocaleProvider>
      </Frame>,
    )
  })
  return host
}

/** The Workspace with a working [Edit]: the frame switches the mode as the app does. */
function mountSwitchable(
  doc: PdfEditDocument,
  options: { mode?: 'view' | 'edit'; canEdit?: boolean; deferEnter?: boolean } = {},
) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  const canEdit = options.canEdit ?? true
  const entered: number[] = []
  // deferEnter: [Edit] is recorded but edit mode starts only on `enterNow()`
  let setModeNow: (mode: 'view' | 'edit') => void = () => {}
  function Frame() {
    const [mode, setMode] = useState<'view' | 'edit'>(options.mode ?? 'edit')
    setModeNow = setMode
    return (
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
              onEnterEdit: () => {
                entered.push(1)
                if (!options.deferEnter) setMode('edit')
              },
              onDone: () => setMode('view'),
              onExitEdit: () => setMode('view'),
              onSave: () => {},
              onSaveAs: () => {},
              onShare: () => {},
              onOpenBackups: () => {},
              aiPanelContent: null,
            }}
            mode={mode}
            canEdit={canEdit}
            lang="ko"
            theme="dark"
          />
        </MobileLocaleProvider>
      </BackStackProvider>
    )
  }
  act(() => root.render(<Frame />))
  return { host, entered, enterNow: () => act(() => setModeNow('edit')) }
}

async function settle(until: () => boolean, tries = 200): Promise<void> {
  for (let i = 0; i < tries && !until(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
  expect(until()).toBe(true)
}

/** The declarations of the first rule in `file` whose selector list holds `selector`. */
function cssRule(file: string, selector: string): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '../src/renderer/editors/pdf', file), 'utf8')
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!m[1]!.split(',').some((s) => s.trim() === selector)) continue
    const decls = m[2]!.split(';').flatMap((d) => {
      const i = d.indexOf(':')
      return i < 0
        ? []
        : [
            [
              d.slice(0, i).trim(),
              d
                .slice(i + 1)
                .trim()
                .replace(/\s+/g, ' '),
            ],
          ]
    })
    const rules = Object.fromEntries(decls)
    const layer = /^var\((--m-z-page-\d+)\)$/.exec(rules['z-index'] ?? '')
    if (layer) {
      const tokens = readFileSync(resolve(__dirname, '../src/renderer/styles/m-tokens.css'), 'utf8')
      rules['z-index'] = tokens.match(new RegExp(layer[1] + ': (\\d+);'))![1]
    }
    return rules
  }
  throw new Error(`no rule for ${selector} in ${file}`)
}

const q = <T extends Element = HTMLElement>(root: ParentNode, testId: string) =>
  root.querySelector<T & HTMLElement>(`[data-testid="${testId}"]`)

/** A handwriting bar button, unfolding the phone bar when it sits in the fold-out row. */
function barButton(host: HTMLElement, testId: string): HTMLElement | null {
  if (!q(host, testId) && q(host, 'pdf-ink-expand')) {
    act(() => q(host, 'pdf-ink-expand')!.click())
  }
  return q(host, testId)
}
/** Clicks a handwriting bar button (the fold-out row is opened first, outside this click). */
function pressBar(host: HTMLElement, testId: string) {
  const button = barButton(host, testId)!
  act(() => button.click())
}
/** A part of the text highlighter's window, opening the window (the tool pressed again) if closed. */
function inPanel(host: HTMLElement, testId: string): HTMLElement | null {
  if (!q(host, 'pdf-annot-panel')) pressBar(host, 'pdf-tool-highlighter')
  return q(host, testId)
}
/** Turns the tool off from the bar: another tool straight away, then that one off. */
function toolOff(host: HTMLElement) {
  pressBar(host, 'pdf-tool-lasso')
  pressBar(host, 'pdf-tool-lasso')
}

function touch(target: Element, type: string, x: number, y: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerType', { value: 'touch' })
  Object.defineProperty(e, 'pointerId', { value: 7 })
  act(() => {
    target.dispatchEvent(e)
  })
}

function pointer(target: Element, type: string, x: number, y: number) {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }),
    )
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
  requests.length = 0
  setSharedPdfEngine(recordingEngine())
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

/** Holds a finger on "Hello" of page 0 until the menu shows. */
async function holdHello(host: HTMLElement) {
  await settle(() => host.querySelector('.m-pdf-page[data-rendered="true"]') !== null)
  const page = host.querySelector<HTMLElement>('.m-pdf-page')!
  const scale = parseFloat(page.style.width) / 400
  const scroll = q(host, 'pdf-scroll')!
  page.getBoundingClientRect = () => new DOMRect(0, 0, 400 * scale, 500 * scale)
  scroll.getBoundingClientRect = page.getBoundingClientRect
  const x = 60 * scale
  const y = (500 - 404) * scale
  const press = (type: string) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
    Object.defineProperties(e, {
      pointerType: { value: 'touch' },
      pointerId: { value: 3 },
      isPrimary: { value: true },
    })
    act(() => {
      page.dispatchEvent(e)
    })
  }
  press('pointerdown')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 500)))
  press('pointerup')
  await settle(() => q(host, 'pdf-selection-menu') !== null)
}

// ── text selection geometry ─────────────────────────────────────────────────

describe('text runs', () => {
  const items = [
    {
      str: 'Hello world',
      transform: [10, 0, 0, 10, 100, 700],
      width: 55,
      height: 10,
      fontName: 'f',
    },
    { str: '', transform: [10, 0, 0, 10, 155, 700], width: 0, height: 10, fontName: 'f' },
    { str: 'Second', transform: [10, 0, 0, 10, 100, 680], width: 30, height: 10, fontName: 'f' },
  ]
  const runs = textRunsOf(items, { f: { ascent: 0.8 } })

  it('drops empty items and splits characters evenly over the advance width', () => {
    expect(runs.map((r) => r.str)).toEqual(['Hello world', 'Second'])
    expect(caretAt(runs, 100, 703)).toEqual({ run: 0, offset: 0 })
    expect(caretAt(runs, 125, 703)).toEqual({ run: 0, offset: 5 })
    expect(caretAt(runs, 300, 300, 10)).toBeNull()
  })

  it('turns the characters between two carets into PC-shaped quads per line', () => {
    const quads = selectionQuads(runs, { run: 0, offset: 6 }, { run: 1, offset: 3 })
    expect(quads).toEqual([
      [130, 708, 155, 708, 130, 698, 155, 698],
      [100, 688, 115, 688, 100, 678, 115, 678],
    ])
    // either order, same characters
    expect(selectionText(runs, { run: 1, offset: 3 }, { run: 0, offset: 6 })).toBe('worldSec')
    // spaces alone mark nothing
    expect(selectionQuads(runs, { run: 0, offset: 5 }, { run: 0, offset: 6 })).toEqual([])
  })

  it('keeps one quad across a justified word gap after small punctuation, but not across columns', () => {
    // A justified line: "있다" (12pt), a small "." run (9pt tall), an 11pt word gap, "이를" (12pt);
    // then a second column 60pt away on the same baseline.
    const line = [
      { str: '있다', transform: [12, 0, 0, 12, 100, 500], width: 24, height: 12, fontName: 'f' },
      { str: '.', transform: [9, 0, 0, 9, 124, 500], width: 3, height: 9, fontName: 'f' },
      { str: '이를', transform: [12, 0, 0, 12, 138, 500], width: 24, height: 12, fontName: 'f' },
      { str: '다음', transform: [12, 0, 0, 12, 222, 500], width: 24, height: 12, fontName: 'f' },
    ]
    const lineRuns = textRunsOf(line, { f: { ascent: 0.8 } })
    const quads = selectionQuads(lineRuns, { run: 0, offset: 0 }, { run: 2, offset: 2 })
    expect(quads).toHaveLength(1)
    expect([quads[0]![0], quads[0]![2]]).toEqual([100, 162])
    // the column gap (60pt, five times the text height) still splits the marks
    expect(selectionQuads(lineRuns, { run: 0, offset: 0 }, { run: 3, offset: 2 })).toHaveLength(2)
  })
})

// ── markup rules ────────────────────────────────────────────────────────────

describe('markups through the PC rules', () => {
  it('recolors a saved highlight as the PC does (new + delete old)', async () => {
    const { edit } = await startSavedDoc([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS } },
    ])
    const world = await worldOf(edit)
    const saved = world.saved(0)
    expect(saved).toHaveLength(1)
    const ops = paintOps(GREEN, [{ saved: saved[0]! }], [])
    expect(ops).toEqual([
      { op: 'deleteSavedAnnot', annot: saved[0] },
      {
        op: 'addMarkup',
        markup: { pageIndex: 0, type: 'highlight', color: GREEN, quads: saved[0]!.quads },
      },
    ])
    expect(edit.services.dispatch(ops).failures).toEqual([])
    const edits = edit.services.getEdits()
    expect(edits.annotDeletes).toEqual([{ id: expect.any(String), annot: saved[0] }])
    expect(edits.markups).toEqual([expect.objectContaining({ type: 'highlight', color: GREEN })])
    // the replaced markup is found again by its new color; the old one is gone
    expect(markupAt(await worldOf(edit), 0, 60, 405)).toMatchObject({
      pending: { color: GREEN },
    })
  })

  it('keeps an accepted AI highlight category (/Subj) when a saved markup is recolored', async () => {
    const { edit } = await startSavedDoc([
      {
        op: 'addMarkup',
        markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS, subject: 'Key' },
      },
    ])
    const { readSubjects } = await import('../src/renderer/editors/pdf/features/annot/catalog')
    const saved = (await worldOf(edit)).saved(0)
    const subjects = await readSubjects(edit.getModel().originalBytes, saved)
    expect([...subjects.values()]).toEqual(['Key'])
    const ops = paintOps(GREEN, [{ saved: saved[0]! }], [], subjects)
    expect(ops[1]).toMatchObject({ op: 'addMarkup', markup: { subject: 'Key' } })
  })
})

// ── notes ───────────────────────────────────────────────────────────────────

describe('notes through the PC rules', () => {
  it('adds a note and a reply as PC note drawings, edits and deletes them', async () => {
    const { edit } = await startDoc(await textPdf(['Hello world']))
    const id = edit.services.newId()
    edit.services.dispatch([
      newNoteOp({ id, pageIndex: 0, at: [100, 300], contents: 'Check', author: 'Kim', now: 5 }),
    ])
    expect(edit.services.getEdits().drawings).toEqual([
      {
        id,
        input: {
          kind: 'note',
          pageIndex: 0,
          color: [0.86, 0.22, 0.18],
          at: [100, 300],
          contents: 'Check',
          author: 'Kim',
          createdMs: 5,
          localId: id,
        },
      },
    ])
    const [root] = pageThreads(edit.services.getEdits(), 0, [])
    edit.services.dispatch([
      replyOp({ pageIndex: 0, root: root!, contents: 'Done', author: '', now: 6 }),
    ])
    const reply = edit.services.getEdits().drawings[1]!
    expect(reply.input).toMatchObject({ kind: 'note', replyToLocalId: id, at: [100, 300] })
    expect(reply.input).not.toHaveProperty('author')

    const [thread] = pageThreads(edit.services.getEdits(), 0, [])
    expect(thread!.replies.map((r) => r.contents)).toEqual(['Done'])
    edit.services.dispatch(noteEditOps(thread!, ' Checked ')!)
    expect(edit.services.getEdits().drawings[0]!.input).toMatchObject({ contents: 'Checked' })
    expect(noteEditOps(thread!, 'Check')).toBeNull() // unchanged text: nothing to do

    edit.services.dispatch(noteDeleteOps(pageThreads(edit.services.getEdits(), 0, [])[0]!))
    expect(edit.services.getEdits().drawings).toEqual([])
  })

  it('edits, answers and deletes saved notes with noteEdits, replyToSaved and annotDeletes', async () => {
    const { edit } = await startSavedDoc([
      newNoteOp({
        id: 'n1',
        pageIndex: 0,
        at: [100, 300],
        contents: 'Saved',
        author: 'Lee',
        now: 5,
      }),
    ])
    const { notes } = await loadSavedAnnots(edit.getModel().proxy, 0)
    expect(notes).toHaveLength(1)
    const [root] = pageThreads(edit.services.getEdits(), 0, notes)
    expect(root!.saved?.contents).toBe('Saved')

    edit.services.dispatch(noteEditOps(root!, 'Changed')!)
    expect(edit.services.getEdits().noteEdits).toEqual([
      { id: expect.any(String), annot: notes[0], contents: 'Changed' },
    ])
    expect(pageThreads(edit.services.getEdits(), 0, notes)[0]!.contents).toBe('Changed')

    edit.services.dispatch([
      replyOp({ pageIndex: 0, root: root!, contents: 'Ok', author: 'Park', now: 7 }),
    ])
    expect(edit.services.getEdits().drawings[0]!.input).toMatchObject({
      kind: 'note',
      author: 'Park',
      replyToSaved: { objNum: notes[0]!.objNum, rect: notes[0]!.rect, contents: 'Saved' },
    })

    // deleting the saved root takes its pending reply and its content edit with it
    edit.services.dispatch(noteDeleteOps(pageThreads(edit.services.getEdits(), 0, notes)[0]!))
    const edits = edit.services.getEdits()
    expect(edits.annotDeletes).toEqual([{ id: expect.any(String), annot: notes[0] }])
    expect(edits.drawings).toEqual([])
    expect(edits.noteEdits).toEqual([])
    expect(buildNoteThreads([], [])).toEqual([])
  })
})

// ── the feature in the edit frame ───────────────────────────────────────────

describe('annot feature in the frame', () => {
  it('is the Highlighter slot', () => {
    expect(annotFeature.id).toBe('annot')
    expect(annotFeature.useFeature).toBeTypeOf('function')
  })

  async function openTool(host: HTMLElement) {
    pressBar(host, 'pdf-tool-highlighter')
    // the page text loads in the background once the tool is on
    await settle(() => q(host, 'pdf-annot-surface-0')?.dataset.runs === 'ready')
    const page = host.querySelector<HTMLElement>('.m-pdf-page')!
    const scale = parseFloat(page.style.width) / 400
    return { surface: q(host, 'pdf-annot-surface-0')!, scale }
  }

  type Kind = 'touch' | 'pen' | 'mouse'

  function firePointer(target: Element, type: string, kind: Kind, x: number, y: number, id = 7) {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      detail: type === 'click' ? 1 : 0,
    })
    Object.defineProperty(e, 'pointerType', { value: kind })
    Object.defineProperty(e, 'pointerId', { value: id })
    act(() => {
      target.dispatchEvent(e)
    })
  }

  /** A PDF point of page 0 as a client point (the page box sits at 0,0 in jsdom). */
  const client = (scale: number, [x, y]: readonly [number, number]): [number, number] => [
    x * scale,
    (500 - y) * scale,
  ]

  /** One drag in PDF points; `release: false` keeps the finger down. */
  function drag(
    surface: Element,
    scale: number,
    kind: Kind,
    from: readonly [number, number],
    to: readonly [number, number],
    release = true,
  ) {
    const [x1, y1] = client(scale, from)
    const [x2, y2] = client(scale, to)
    firePointer(surface, 'pointerdown', kind, x1, y1)
    firePointer(surface, 'pointermove', kind, (x1 + x2) / 2, (y1 + y2) / 2)
    firePointer(surface, 'pointermove', kind, x2, y2)
    if (release) firePointer(surface, 'pointerup', kind, x2, y2)
  }

  /** A press in the order a device sends it; the click lands on a sheet backdrop if one opened. */
  function pressAt(surface: Element, scale: number, kind: Kind, at: readonly [number, number]) {
    const [x, y] = client(scale, at)
    firePointer(surface, 'pointerdown', kind, x, y)
    firePointer(surface, 'pointerup', kind, x, y)
    firePointer(document.querySelector('.mobile-sheet-backdrop') ?? surface, 'click', kind, x, y)
  }

  /** A real press on a bar button: pointerdown, pointerup, click. */
  function pressButton(el: Element) {
    firePointer(el, 'pointerdown', 'touch', 1, 1)
    firePointer(el, 'pointerup', 'touch', 1, 1)
    firePointer(el, 'click', 'touch', 1, 1)
  }

  const kindOf = (slot: HTMLElement) =>
    slot.querySelector<HTMLElement>('.m-pdf-annot-glyph')!.dataset.kind
  const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))
  const previews = (host: HTMLElement) =>
    host.querySelectorAll<HTMLElement>('[data-testid="pdf-annot-preview"]')
  const SLOT_YELLOW = closestPaletteColor([1, 0.87, 0.35])
  const SLOT_GREEN = closestPaletteColor([0.486, 0.702, 0.259])
  const SLOT_RED = closestPaletteColor([0.86, 0.22, 0.18])
  const AREA_NOTICE = translateMobile('ko', 'pdfAnnotAreaNotice')
  const AREA_KIND_NOTICE = translateMobile('ko', 'pdfAnnotAreaKindNotice')
  const countOf = (list: string[], text: string) => list.filter((m) => m === text).length

  it('shows the handwriting tools by name, with the text highlighter among them', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    for (const [tool, name] of [
      ['handHighlighter', '손 형광펜'],
      ['highlighter', '글자 형광펜'],
      ['eraser', '지우개'],
      ['lasso', '올가미'],
      ['textbox', '글상자'],
      ['sign', '서명'],
    ] as const) {
      expect(barButton(host, `pdf-tool-${tool}`)!.textContent, tool).toBe(name)
    }
  })
  it('keeps one bar and opens the slots, [Memo] and the slot editor in the tool window, nothing over the pages', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    expect(q(host, 'phone-quick-toolbar')).toBeNull()
    expect(q(host, 'pdf-ink-bar')).not.toBeNull()
    await openTool(host)
    // the same bar stays; the window opens only when the tool is pressed again
    expect(q(host, 'pdf-ink-bar')).not.toBeNull()
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    pressBar(host, 'pdf-tool-highlighter')
    const panel = q(host, 'pdf-annot-panel')!
    expect(panel.closest('[data-testid="pdf-ink-dock"]')).not.toBeNull()
    expect(panel.closest('[data-testid="pdf-scroll"]')).toBeNull()
    for (const i of [0, 1, 2, 3]) expect(q(panel, `pdf-annot-slot-${i}`)).not.toBeNull()
    expect(q(panel, 'pdf-annot-slot-0')!.getAttribute('aria-pressed')).toBe('true')
    expect(kindOf(q(panel, 'pdf-annot-slot-0')!)).toBe('highlight')
    expect(kindOf(q(panel, 'pdf-annot-slot-2')!)).toBe('underline')
    expect(kindOf(q(panel, 'pdf-annot-slot-3')!)).toBe('strikeout')
    expect(q(panel, 'pdf-annot-memo')!.textContent).toContain('메모')
    expect(q(panel, 'pdf-annot-slot-popover')).not.toBeNull()
    // no mode choice or hint over the document any more (3.9 P3)
    expect(host.querySelector('.m-pdf-annot-hint')).toBeNull()
    expect(q(host, 'pdf-annot-mode-note')).toBeNull() // pressed once more with its window open: the window closes and the tool goes off
    pressBar(host, 'pdf-tool-highlighter')
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    expect(barButton(host, 'pdf-tool-highlighter')!.getAttribute('aria-pressed')).toBe('false')
    expect(q(host, 'pdf-annot-surface-0')).toBeNull()
  })
  it('keeps the pages still through every highlighter action (I1, structural)', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const orderOf = (el: HTMLElement): number => {
      if (el.getAttribute('data-layout') === 'top') return -1
      return Number.parseInt(el.style.order || '0', 10)
    }
    const above = () => stageItemsAbovePages(host, { orderOf }).map((i) => i.testId ?? i.className)
    const baseline = above()
    const spy = spyScrollTop(host)
    const check = (step: string) => {
      expect(above(), step).toEqual(baseline)
      expect(spy.writes, step).toEqual([])
    }

    const { surface, scale } = await openTool(host)
    check('tool on')

    drag(surface, scale, 'touch', [42, 404], [110, 404], false)
    check('dragging')
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [110, 404]))
    await settle(() => edit.services.getEdits().markups.length === 1)
    check('released')

    pressButton(inPanel(host, 'pdf-annot-slot-1')!)
    check('slot chosen')
    expect(q(host, 'pdf-annot-slot-popover')).not.toBeNull()
    {
      const target = inPanel(host, 'pdf-annot-kind-underline')!
      act(() => target.click())
    }
    {
      const target = inPanel(host, 'pdf-annot-color-3')!
      act(() => target.click())
    }
    check('slot changed')
    firePointer(document.body, 'pointerdown', 'touch', 5, 5)
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    check('window closed')

    pressButton(inPanel(host, 'pdf-annot-memo')!)
    check('memo armed')
    pressButton(inPanel(host, 'pdf-annot-memo')!)

    toolOff(host)
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    expect(q(host, 'pdf-ink-bar')).not.toBeNull()
    check('tool off')
  })
  it('keeps the tablet row under the app bar while the text highlighter and its window are used', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await settle(() => q(host, 'pdf-ink-bar') !== null)
    const orderOf = (el: HTMLElement) => (el.getAttribute('data-layout') === 'top' ? -1 : 0)
    const above = () => stageItemsAbovePages(host, { orderOf }).map((i) => i.testId ?? i.className)
    const baseline = above()
    expect(baseline).toEqual(['pdf-ink-dock'])
    await openTool(host)
    pressBar(host, 'pdf-tool-highlighter')
    expect(q(host, 'pdf-annot-panel')).not.toBeNull()
    expect(q(host, 'tablet-toolbar')).toBeNull()
    expect(above()).toEqual(baseline)
  })
  it('paints the chosen slot over text on a sideways drag, previewed while dragging', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [42, 404], [110, 404], false)
    expect(previews(host).length).toBeGreaterThan(0)
    expect(previews(host)[0]!.dataset.type).toBe('highlight')
    expect(q(host, 'pdf-annot-selection')).toBeNull()
    expect(edit.services.getEdits().markups).toEqual([])

    firePointer(surface, 'pointerup', 'touch', ...client(scale, [110, 404]))
    await settle(() => edit.services.getEdits().markups.length === 1)
    const [markup] = edit.services.getEdits().markups
    expect(markup).toMatchObject({ pageIndex: 0, type: 'highlight', color: SLOT_YELLOW })
    expect(markup!.quads).toHaveLength(1)
    const [x1, yMax, x2, , , yMin] = markup!.quads[0]!
    expect(x1).toBeLessThan(45)
    expect(x2).toBeGreaterThan(100)
    expect(yMax).toBeGreaterThan(404)
    expect(yMin).toBeLessThan(400)
    await settle(() => previews(host).length === 0)
    await settle(() => q(host, 'pdf-annot-pending-markup') !== null)
    // no strip or sheet after painting, and the tool stays on
    expect(q(document, 'pdf-annot-strip')).toBeNull()
    expect(q(host, 'pdf-annot-surface-0')).not.toBeNull()
    expect(barButton(host, 'pdf-tool-highlighter')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('lets a vertical finger drag scroll; a mouse or pen paints from text in any direction', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    const touchMoveHeld = () => {
      const e = new Event('touchmove', { bubbles: true, cancelable: true })
      surface.dispatchEvent(e)
      return e.defaultPrevented
    }

    // a sideways finger drag from text holds its touch moves (no scrolling)
    drag(surface, scale, 'touch', [42, 404], [110, 404], false)
    expect(touchMoveHeld()).toBe(true)
    firePointer(surface, 'pointercancel', 'touch', ...client(scale, [110, 404]))
    expect(previews(host).length).toBe(0)

    // a vertical one is the scroller's: no preview, no paint
    drag(surface, scale, 'touch', [45, 405], [50, 330], false)
    expect(touchMoveHeld()).toBe(false)
    expect(previews(host).length).toBe(0)
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [50, 330]))
    await wait(30)
    expect(edit.services.getEdits().markups).toEqual([])

    // a mouse paints from text even going down
    drag(surface, scale, 'mouse', [42, 405], [90, 330])
    await settle(() => edit.services.getEdits().markups.length === 1)
    expect(edit.services.getEdits().markups[0]!.type).toBe('highlight')

    // a pen too, with the underline slot
    pressButton(inPanel(host, 'pdf-annot-slot-2')!)
    drag(surface, scale, 'pen', [42, 405], [90, 330])
    await settle(() => edit.services.getEdits().markups.length === 2)
    expect(edit.services.getEdits().markups[1]).toMatchObject({
      type: 'underline',
      color: SLOT_RED,
    })
  })

  it('leaves a second finger to zooming: it ends the paint without painting', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [42, 404], [110, 404], false)
    expect(previews(host).length).toBeGreaterThan(0)
    firePointer(surface, 'pointerdown', 'touch', ...client(scale, [200, 200]), 8)
    expect(previews(host).length).toBe(0)
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [110, 404]))
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [200, 200]), 8)
    await wait(30)
    expect(edit.services.getEdits().markups).toEqual([])
  })

  it('ends the paint too when the second finger lands off the page', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world', 'Second page']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [42, 404], [110, 404], false)
    expect(previews(host).length).toBeGreaterThan(0)
    const ground = host.querySelector('.m-pdf-scroll')!
    firePointer(ground, 'pointerdown', 'touch', 300, 300, 8)
    expect(previews(host).length).toBe(0)
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [110, 404]))
    firePointer(ground, 'pointerup', 'touch', 300, 300, 8)
    await wait(30)
    expect(edit.services.getEdits().markups).toEqual([])
  })

  it('leaves a pen that starts beside the text to scroll the page; one on text paints', async () => {
    const { doc, edit } = await startDoc(await densePdf())
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    /** Whether the page's code stops the browser from scrolling with the pen's touch. */
    const held = (type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      const own = [{ identifier: 3 }]
      Object.defineProperty(e, 'touches', { value: own })
      Object.defineProperty(e, 'changedTouches', { value: own })
      surface.dispatchEvent(e)
      return e.defaultPrevented
    }
    firePointer(surface, 'pointerdown', 'pen', ...client(scale, [20, 250]))
    expect(held('touchstart')).toBe(false)
    firePointer(surface, 'pointermove', 'pen', ...client(scale, [20, 220]))
    expect(held('touchmove')).toBe(false)
    firePointer(surface, 'pointercancel', 'pen', ...client(scale, [20, 220]))

    firePointer(surface, 'pointerdown', 'pen', ...client(scale, [65, 473]))
    expect(held('touchstart')).toBe(true)
    firePointer(surface, 'pointermove', 'pen', ...client(scale, [120, 400]))
    expect(held('touchmove')).toBe(true)
    firePointer(surface, 'pointerup', 'pen', ...client(scale, [120, 400]))
    await settle(() => edit.services.getEdits().markups.length === 1)
  })

  // palm rejection through the shared pen router (spec S4, S16 6)
  it('keeps a pen paint when a palm lands on the page during it', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'pen', [42, 404], [110, 404], false)
    expect(previews(host).length).toBeGreaterThan(0)
    // the palm comes down and slides a little: the pen's paint goes on
    firePointer(surface, 'pointerdown', 'touch', ...client(scale, [200, 200]), 8)
    expect(previews(host).length).toBeGreaterThan(0)
    firePointer(surface, 'pointermove', 'touch', ...client(scale, [230, 200]), 8)
    firePointer(surface, 'pointerup', 'pen', ...client(scale, [110, 404]))
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [230, 200]), 8)
    await settle(() => edit.services.getEdits().markups.length === 1)
    expect(edit.services.getEdits().markups[0]!.type).toBe('highlight')
  })

  it('lets a pen paint over a palm that landed first', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    // the palm rests on the text first, then the pen draws
    firePointer(surface, 'pointerdown', 'touch', ...client(scale, [60, 404]), 8)
    drag(surface, scale, 'pen', [42, 404], [110, 404])
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [60, 404]), 8)
    await settle(() => edit.services.getEdits().markups.length === 1)
    expect(edit.services.getEdits().markups).toHaveLength(1)
  })

  it('still paints with a finger after a pen was used (the text highlighter takes fingers)', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world', 'Second page']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'pen', [42, 404], [110, 404])
    await settle(() => edit.services.getEdits().markups.length === 1)
    // a sideways finger drag on the same text line, recolored by another slot, still paints
    pressButton(inPanel(host, 'pdf-annot-slot-1')!)
    drag(surface, scale, 'touch', [42, 404], [110, 404])
    await settle(() => edit.services.getEdits().markups[0]?.color[0] === SLOT_GREEN[0])
  })

  it('never removes or doubles: same color again keeps it, another color recolors it whole', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [42, 404], [110, 404])
    await settle(() => edit.services.getEdits().markups.length === 1)
    const first = edit.services.getEdits().markups[0]!

    // the same slot over it again: nothing changes
    drag(surface, scale, 'touch', [42, 404], [110, 404])
    await wait(40)
    expect(edit.services.getEdits().markups).toEqual([first])

    // another color over part of it recolors the whole mark
    pressButton(inPanel(host, 'pdf-annot-slot-1')!)
    drag(surface, scale, 'touch', [42, 404], [70, 404])
    await settle(() => edit.services.getEdits().markups[0]?.color[0] === SLOT_GREEN[0])
    const edits = edit.services.getEdits()
    expect(edits.markups).toHaveLength(1)
    expect(edits.markups[0]!.quads).toEqual(first.quads)
  })

  it('adds only the uncovered part when a paint runs past a mark of the same type', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [42, 404], [70, 404])
    await settle(() => edit.services.getEdits().markups.length === 1)
    const first = edit.services.getEdits().markups[0]!
    drag(surface, scale, 'touch', [42, 404], [110, 404])
    await settle(() => edit.services.getEdits().markups.length === 2)
    const [a, b] = edit.services.getEdits().markups
    expect(a).toEqual(first)
    expect(b!.type).toBe('highlight')
    const aRight = Math.max(a!.quads[0]![0]!, a!.quads[0]![2]!)
    const bLeft = Math.min(...b!.quads.map((qd) => Math.min(qd[0]!, qd[2]!)))
    expect(bLeft).toBeGreaterThanOrEqual(aRight - 0.5)
  })

  it('recolors a saved mark by replacing it (delete + re-add with its quads)', async () => {
    const { doc, edit } = await startSavedDoc([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS } },
    ])
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    pressButton(inPanel(host, 'pdf-annot-slot-1')!)
    drag(surface, scale, 'touch', [42, 404], [100, 404])
    await settle(() => edit.services.getEdits().annotDeletes.length === 1)
    const edits = edit.services.getEdits()
    expect(edits.markups).toHaveLength(1)
    expect(edits.markups[0]).toMatchObject({ type: 'highlight', color: SLOT_GREEN })
    expect(edits.markups[0]!.quads).toEqual(
      (edits.annotDeletes[0]!.annot as { quads: number[][] }).quads,
    )
  })

  it('draws a box highlight where a page has almost no text, telling it once', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [200, 250], [300, 180], false)
    expect(previews(host).length).toBe(1)
    expect(previews(host)[0]!.dataset.type).toBe('highlight')
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [300, 180]))
    await settle(() => edit.services.getEdits().markups.length === 1)
    const [box] = edit.services.getEdits().markups
    expect(box).toMatchObject({ type: 'highlight', color: SLOT_YELLOW })
    expect(box!.quads).toHaveLength(1)
    const expected = [200, 250, 300, 250, 200, 180, 300, 180]
    box!.quads[0]!.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 0))
    expect(countOf(toasts, AREA_NOTICE)).toBe(1)

    // a tiny box is dropped; the notice is not repeated
    drag(surface, scale, 'touch', [200, 100], [240, 97])
    drag(surface, scale, 'touch', [100, 120], [180, 60])
    await settle(() => edit.services.getEdits().markups.length === 2)
    expect(countOf(toasts, AREA_NOTICE)).toBe(1)
  })

  it('tells once on a tap where a page has almost no text', async () => {
    const { doc, toasts } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    pressAt(surface, scale, 'touch', [250, 200])
    pressAt(surface, scale, 'touch', [260, 150])
    expect(countOf(toasts, AREA_NOTICE)).toBe(1)
  })

  it('draws no box on the margin of a page full of text', async () => {
    const { doc, edit } = await startDoc(await densePdf())
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [8, 250], [50, 250], false)
    expect(previews(host).length).toBe(0)
    firePointer(surface, 'pointerup', 'touch', ...client(scale, [50, 250]))
    await wait(30)
    expect(edit.services.getEdits().markups).toEqual([])

    // text on it still paints
    drag(surface, scale, 'touch', [62, 473], [150, 473])
    await settle(() => edit.services.getEdits().markups.length === 1)
  })

  it('paints a box as a highlight in the slot color for a line slot, saying so once on the device', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    pressButton(inPanel(host, 'pdf-annot-slot-2')!)
    drag(surface, scale, 'touch', [200, 250], [300, 180])
    await settle(() => edit.services.getEdits().markups.length === 1)
    expect(edit.services.getEdits().markups[0]).toMatchObject({
      type: 'highlight',
      color: SLOT_RED,
    })
    expect(countOf(toasts, AREA_KIND_NOTICE)).toBe(1)
    expect(window.localStorage.getItem(AREA_KIND_NOTICE_KEY)).not.toBeNull()
    drag(surface, scale, 'touch', [100, 120], [180, 60])
    await settle(() => edit.services.getEdits().markups.length === 2)
    expect(countOf(toasts, AREA_KIND_NOTICE)).toBe(1)
  })

  it('chooses a slot in the tool window, changes it there, and remembers every change', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc, 'edit', { backStack: true })
    await openTool(host)
    const slot1 = () => inPanel(host, 'pdf-annot-slot-1')!
    const popover = () => q(host, 'pdf-annot-slot-popover')

    // the press that opens the window does not close it (I2)
    pressButton(barButton(host, 'pdf-tool-highlighter')!)
    expect(popover()).not.toBeNull()
    pressButton(slot1())
    expect(slot1().getAttribute('aria-pressed')).toBe('true')
    expect(inPanel(host, 'pdf-annot-slot-0')!.getAttribute('aria-pressed')).toBe('false')
    expect(window.localStorage.getItem(PEN_SLOT_SELECTED_KEY)).toBe('1')
    expect(popover()).not.toBeNull()
    {
      const target = inPanel(host, 'pdf-annot-kind-squiggly')!
      act(() => target.click())
    }
    expect(popover()).not.toBeNull()
    expect(kindOf(slot1())).toBe('squiggly')
    {
      const target = inPanel(host, 'pdf-annot-color-3')!
      act(() => target.click())
    }
    const stored = JSON.parse(window.localStorage.getItem(PEN_SLOTS_KEY)!) as {
      kind: string
      color: number[]
    }[]
    expect(stored[1]).toEqual({ kind: 'squiggly', color: [0.169, 0.4, 1] })
    expect(inPanel(host, 'pdf-annot-color-3')!.getAttribute('aria-pressed')).toBe('true')

    // a press outside closes it; so does Back
    firePointer(document.body, 'pointerdown', 'touch', 5, 5)
    expect(popover()).toBeNull()
    pressButton(barButton(host, 'pdf-tool-highlighter')!)
    expect(popover()).not.toBeNull()
    // the history step of the window closed above lands first
    await wait(30)
    act(() => window.history.back())
    await settle(() => popover() === null)

    // the tool comes back with the last slot chosen
    toolOff(host)
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    await openTool(host)
    expect(slot1().getAttribute('aria-pressed')).toBe('true')
    expect(kindOf(slot1())).toBe('squiggly')
  })
  it('places one memo after [Memo], then goes back to painting; [Memo] again or [Close] cancels', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    const memo = () => inPanel(host, 'pdf-annot-memo')!

    pressButton(memo())
    expect(memo().getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.m-pdf-annot-hint')).toBeNull()
    pressAt(surface, scale, 'touch', [100, 300])
    expect(q(document, 'pdf-annot-note-sheet')).not.toBeNull()
    expect(memo().getAttribute('aria-pressed')).toBe('false')
    act(() => q(document, 'pdf-annot-note-sheet')!.querySelector<HTMLElement>('button')!.click())
    await settle(() => q(document, 'pdf-annot-note-sheet') === null)

    // painting again after the one memo
    drag(surface, scale, 'touch', [42, 404], [110, 404])
    await settle(() => edit.services.getEdits().markups.length === 1)

    pressButton(memo())
    pressButton(memo())
    expect(memo().getAttribute('aria-pressed')).toBe('false')
    pressButton(memo())
    toolOff(host)
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    expect(q(host, 'pdf-annot-surface-0')).toBeNull()
    expect(barButton(host, 'pdf-tool-highlighter')!.getAttribute('aria-pressed')).toBe('false')
  })

  it('takes the first two slot colors from pens changed on the device', async () => {
    window.localStorage.setItem(
      HIGHLIGHT_PENS_KEY,
      JSON.stringify([[0, 0.675, 0.757], GREEN, YELLOW]),
    )
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    drag(surface, scale, 'touch', [42, 404], [110, 404])
    await settle(() => edit.services.getEdits().markups.length === 1)
    expect(edit.services.getEdits().markups[0]!.color).toEqual(
      closestPaletteColor([0, 0.675, 0.757]),
    )
  })

  it('still opens the long-press menu while the highlighter is on', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    const page = surface.closest<HTMLElement>('.m-pdf-page')!
    const scroll = q(host, 'pdf-scroll')!
    page.getBoundingClientRect = () => new DOMRect(0, 0, 400 * scale, 500 * scale)
    scroll.getBoundingClientRect = page.getBoundingClientRect
    const y = (500 - 404) * scale
    touch(surface, 'pointerdown', 90 * scale, y)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 500)))
    touch(surface, 'pointerup', 90 * scale, y)
    await settle(() => q(host, 'pdf-selection-menu') !== null)
    expect(edit.services.getEdits().markups).toEqual([])
  })

  it('taps a saved highlight to recolor it (new + delete old) or delete it from its strip', async () => {
    const { doc, edit } = await startSavedDoc([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS } },
    ])
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    const tap = () => {
      pointer(surface, 'pointerdown', 60 * scale, (500 - 405) * scale)
      pointer(surface, 'pointerup', 60 * scale, (500 - 405) * scale)
    }
    await settle(() => {
      tap()
      return q(document, 'pdf-annot-strip-delete') !== null
    })
    act(() =>
      document
        .querySelector<HTMLButtonElement>('[role="group"] button[aria-label="색 2"]')!
        .click(),
    )
    await settle(() => edit.services.getEdits().markups.length === 1)
    const edits = edit.services.getEdits()
    expect(edits.annotDeletes).toHaveLength(1)
    expect(edits.markups[0]).toMatchObject({ type: 'highlight', color: GREEN })
    expect(edits.markups[0]!.quads).toEqual(
      (edits.annotDeletes[0]!.annot as { quads: number[][] }).quads,
    )
    // the old highlight leaves the page bitmap (spec S12 "who draws"), no outline stays
    const oldId = `${edits.annotDeletes[0]!.annot.objNum}R`
    await settle(
      () =>
        host
          .querySelector('.m-pdf-page-content[data-hidden-annots]')
          ?.getAttribute('data-hidden-annots') === oldId,
    )
    expect(host.querySelector('.m-pdf-annot-removed')).toBeNull()

    act(() => void edit.store.undo())
    await settle(() => {
      tap()
      return q(document, 'pdf-annot-strip-delete') !== null
    })
    act(() => q(document, 'pdf-annot-strip-delete')!.click())
    await settle(() => edit.services.getEdits().annotDeletes.length === 1)
    expect(edit.services.getEdits().markups).toEqual([])
  })

  it('places a memo after [Memo] with the remembered author, which also goes to the request', async () => {
    window.localStorage.setItem(MEMO_AUTHOR_KEY, 'Kim Minji')
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    {
      const target = inPanel(host, 'pdf-annot-memo')!
      act(() => target.click())
    }
    pointer(surface, 'pointerdown', 100 * scale, 200 * scale)
    pointer(surface, 'pointerup', 100 * scale, 200 * scale)
    await settle(() => q(document, 'pdf-annot-note-text') !== null)
    // a remembered name is one line, not a field
    expect(q(document, 'pdf-annot-author')).toBeNull()
    expect(q(document, 'pdf-annot-author-line')!.textContent).toContain('‘Kim Minji’(으)로 저장')
    const text = q<HTMLTextAreaElement>(document, 'pdf-annot-note-text')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        text,
        'Look',
      )
      text.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => q(document, 'pdf-annot-note-add')!.click())
    const drawings = edit.services.getEdits().drawings
    expect(drawings).toHaveLength(1)
    expect(drawings[0]!.input).toMatchObject({
      kind: 'note',
      pageIndex: 0,
      contents: 'Look',
      author: 'Kim Minji',
    })
    const at = (drawings[0]!.input as { at: [number, number] }).at
    expect(at[0]).toBeCloseTo(100, 3)
    expect(at[1]).toBeCloseTo(300, 3)
    await settle(() => q(host, `pdf-annot-pin-P${drawings[0]!.id}`) !== null)

    expect(await edit.services.saveNow()).toBe(true)
    expect(requests.at(-1)!.annotationAuthor).toBe('Kim Minji')
  })

  it('omits the author when none is stored (the PC default applies)', async () => {
    const { edit } = await startDoc(await textPdf(['Hello world']))
    edit.services.dispatch([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS } },
    ])
    expect(await edit.services.saveNow()).toBe(true)
    expect(requests.at(-1)!.annotationAuthor).toBeUndefined()
  })

  it('opens a saved note thread to reply, edit and delete', async () => {
    const { doc, edit } = await startSavedDoc([
      newNoteOp({
        id: 'n1',
        pageIndex: 0,
        at: [100, 300],
        contents: 'Saved',
        author: 'Lee',
        now: 5,
      }),
    ])
    const host = mountWorkspace(doc)
    const { notes } = await loadSavedAnnots(edit.getModel().proxy, 0)
    const key = `S${notes[0]!.objNum}`
    await settle(() => q(host, `pdf-annot-pin-${key}`) !== null)
    act(() => q(host, `pdf-annot-pin-${key}`)!.click())
    await settle(() => q(document, `pdf-annot-comment-${key}`) !== null)
    expect(q(document, `pdf-annot-comment-${key}`)!.textContent).toContain('Saved')

    const text = q<HTMLTextAreaElement>(document, 'pdf-annot-thread-text')!
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
          text,
          value,
        )
        text.dispatchEvent(new Event('input', { bubbles: true }))
      })
    type('Reply')
    act(() => q(document, 'pdf-annot-thread-submit')!.click())
    expect(edit.services.getEdits().drawings[0]!.input).toMatchObject({
      replyToSaved: { objNum: notes[0]!.objNum },
      contents: 'Reply',
    })

    act(() => q(document, `pdf-annot-edit-${key}`)!.click())
    type('Edited')
    act(() => q(document, 'pdf-annot-thread-submit')!.click())
    expect(edit.services.getEdits().noteEdits).toEqual([
      { id: expect.any(String), annot: notes[0], contents: 'Edited' },
    ])

    act(() => q(document, `pdf-annot-delete-${key}`)!.click())
    const edits = edit.services.getEdits()
    expect(edits.annotDeletes).toEqual([{ id: expect.any(String), annot: notes[0] }])
    expect(edits.drawings).toEqual([])
    expect(edits.noteEdits).toEqual([])
  })

  it('takes presses on glyphs in highlighter mode', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface } = await openTool(host)

    // the surface is stacked over the PDF.js text layer spans and under the links
    const textSpan = cssRule('view/pdfView.css', '.m-pdf-page .textLayer > :not(.markedContent)')
    const links = cssRule('view/pdfView.css', '.m-pdf-link-layer')
    const surfaceRule = cssRule('features/annot/annot.css', '.m-pdf-annot-surface')
    expect(Number(surfaceRule['z-index'])).toBeGreaterThan(Number(textSpan['z-index']))
    expect(Number(surfaceRule['z-index'])).toBeLessThan(Number(links['z-index']))
    expect(surfaceRule['pointer-events']).toBe('auto')
    // the layer holding it adds no stacking context of its own (no z-index), so the
    // surface competes with the spans in the page column
    expect(cssRule('features/annot/annot.css', '.m-pdf-annot-layer')['z-index']).toBeUndefined()
    // note pins, drawn after the surface, stay above it
    const pin = cssRule('features/annot/annot.css', '.m-pdf-annot-pin')
    expect(Number(pin['z-index'])).toBeGreaterThanOrEqual(Number(surfaceRule['z-index']))
    expect(surface.closest('.m-pdf-page')).not.toBeNull()

    // other modes: no surface, so links and text keep their presses
    toolOff(host)
    expect(q(host, 'pdf-annot-surface-0')).toBeNull()
    expect(q(host, 'pdf-annot-panel')).toBeNull()
  })

  it('changes nothing while viewing: no tool surface, read-only threads', async () => {
    const { doc, edit } = await startSavedDoc([
      newNoteOp({
        id: 'n1',
        pageIndex: 0,
        at: [100, 300],
        contents: 'Saved',
        author: 'Lee',
        now: 5,
      }),
    ])
    const host = mountWorkspace(doc, 'view')
    expect(q(host, 'pdf-ink-bar')).toBeNull()
    expect(q(host, 'pdf-annot-surface-0')).toBeNull()
    expect(q(host, 'pdf-annot-panel')).toBeNull()
    const { notes } = await loadSavedAnnots(edit.getModel().proxy, 0)
    const key = `S${notes[0]!.objNum}`
    await settle(() => q(host, `pdf-annot-pin-${key}`) !== null)
    act(() => q(host, `pdf-annot-pin-${key}`)!.click())
    await settle(() => q(document, `pdf-annot-comment-${key}`) !== null)
    expect(q(document, `pdf-annot-delete-${key}`)).toBeNull()
    expect(q(document, 'pdf-annot-thread-text')).toBeNull()
    expect(edit.store.hasEdits()).toBe(false)
  })
})

// ── a press that opens a window does not close it (I2, 3.9 P1) ────────────────

describe('a press that opens a window leaves it open', () => {
  it('eats only the trailing click of the press that armed it', () => {
    const target = document.createElement('button')
    document.body.appendChild(target)
    const clicks = vi.fn()
    target.addEventListener('click', clicks)
    const realClick = () =>
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    try {
      swallowPressClick()
      target.click() // scripted (detail 0): goes through, the guard stays armed
      realClick() // the press's own click: eaten
      realClick() // the next one goes through
      expect(clicks).toHaveBeenCalledTimes(2)

      swallowPressClick()
      target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      realClick() // a new press began: its click goes through
      expect(clicks).toHaveBeenCalledTimes(3)

      vi.useFakeTimers()
      swallowPressClick()
      vi.advanceTimersByTime(5000) // the press never produced a click
      realClick()
      expect(clicks).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
      target.remove()
    }
  })

  type PointerKind = 'touch' | 'pen' | 'mouse'

  function fire(target: Element, type: string, kind: PointerKind, x: number, y: number) {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      // a real press's click carries its click count; a scripted .click() has 0
      detail: type === 'click' ? 1 : 0,
    })
    Object.defineProperty(e, 'pointerType', { value: kind })
    Object.defineProperty(e, 'pointerId', { value: 11 })
    act(() => {
      target.dispatchEvent(e)
    })
  }

  /**
   * One whole press in the order a device sends it: pointerdown → pointerup → click.
   * As on the Android WebView, the trailing click lands on what is under the finger
   * after pointerup — the backdrop of a modal sheet that just opened, if any.
   */
  function press(target: Element, kind: PointerKind, x: number, y: number) {
    fire(target, 'pointerdown', kind, x, y)
    fire(target, 'pointerup', kind, x, y)
    const under = document.querySelector('.mobile-sheet-backdrop') ?? target
    fire(under, 'click', kind, x, y)
  }

  async function openTool(host: HTMLElement) {
    pressBar(host, 'pdf-tool-highlighter')
    await settle(() => q(host, 'pdf-annot-surface-0') !== null)
    const page = host.querySelector<HTMLElement>('.m-pdf-page')!
    const scale = parseFloat(page.style.width) / 400
    return { surface: q(host, 'pdf-annot-surface-0')!, scale }
  }

  for (const kind of ['touch', 'pen', 'mouse'] as const) {
    it(`keeps the markup strip open after the ${kind} tap that opened it`, async () => {
      const { doc, edit } = await startSavedDoc([
        {
          op: 'addMarkup',
          markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS },
        },
      ])
      const host = mountWorkspace(doc)
      const { surface, scale } = await openTool(host)
      // the saved markups load on their own time: tap until one is found
      await settle(() => {
        press(surface, kind, 60 * scale, (500 - 405) * scale)
        return q(document, 'pdf-annot-strip') !== null
      })
      // the window still works: its buttons take their own presses
      act(() => q(document, 'pdf-annot-strip-delete')!.click())
      await settle(() => edit.services.getEdits().annotDeletes.length === 1)
      expect(q(document, 'pdf-annot-strip')).toBeNull()
    })
  }

  it('keeps the new-note window open after the tap that placed it', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const { surface, scale } = await openTool(host)
    {
      const target = inPanel(host, 'pdf-annot-memo')!
      act(() => target.click())
    }
    press(surface, 'touch', 100 * scale, 200 * scale)
    expect(q(document, 'pdf-annot-note-sheet')).not.toBeNull()
    expect(q(document, 'pdf-annot-note-text')).not.toBeNull()

    // a later tap on the backdrop is a new press and closes it as before
    press(q(document, 'pdf-annot-note-sheet')!, 'touch', 5, 5)
    expect(q(document, 'pdf-annot-note-sheet')).toBeNull()
  })

  it('keeps a note thread open after the tap on its pin', async () => {
    const { doc, edit } = await startSavedDoc([
      newNoteOp({
        id: 'n1',
        pageIndex: 0,
        at: [100, 300],
        contents: 'Saved',
        author: 'Lee',
        now: 5,
      }),
    ])
    const host = mountWorkspace(doc)
    const { notes } = await loadSavedAnnots(edit.getModel().proxy, 0)
    const key = `S${notes[0]!.objNum}`
    await settle(() => q(host, `pdf-annot-pin-${key}`) !== null)
    const pin = q(host, `pdf-annot-pin-${key}`)!
    fire(pin, 'pointerdown', 'touch', 10, 10)
    fire(pin, 'pointerup', 'touch', 10, 10)
    fire(pin, 'click', 'touch', 10, 10)
    expect(q(document, 'pdf-annot-thread-sheet')).not.toBeNull()
    expect(q(document, `pdf-annot-comment-${key}`)).not.toBeNull()
  })
})

// ── the edit strip of a tapped markup (3.3) and memos while viewing (3.5) ─────

describe('tapping a markup: the edit strip and the read-only memo', () => {
  type Kind = 'touch' | 'pen' | 'mouse'

  function fire(target: Element, type: string, kind: Kind, x: number, y: number) {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      detail: type === 'click' ? 1 : 0,
    })
    Object.defineProperty(e, 'pointerType', { value: kind })
    Object.defineProperty(e, 'pointerId', { value: 21 })
    act(() => {
      target.dispatchEvent(e)
    })
  }

  const pageOf = (host: HTMLElement) => host.querySelector<HTMLElement>('.m-pdf-page')!
  const scaleOf = (host: HTMLElement) => parseFloat(pageOf(host).style.width) / 400

  /**
   * A whole press on page 0 at a PDF point (the page box sits at 0,0 in jsdom), in the
   * order a device sends it; the trailing click lands on a sheet backdrop if one opened.
   */
  function tapPage(host: HTMLElement, at: readonly [number, number], kind: Kind = 'touch') {
    const scale = scaleOf(host)
    const x = at[0] * scale
    const y = (500 - at[1]) * scale
    const target =
      q(host, 'pdf-annot-surface-0') ?? pageOf(host).querySelector('.m-pdf-annot-layer')!
    fire(target, 'pointerdown', kind, x, y)
    fire(target, 'pointerup', kind, x, y)
    fire(document.querySelector('.mobile-sheet-backdrop') ?? target, 'click', kind, x, y)
  }

  const ON_QUADS: readonly [number, number] = [60, 405]

  /** Taps the markup until its strip opens (the saved markups load on their own time). */
  async function openStrip(host: HTMLElement, kind: Kind = 'touch') {
    await settle(() => {
      if (q(document, 'pdf-annot-strip')) return true
      tapPage(host, ON_QUADS, kind)
      return q(document, 'pdf-annot-strip') !== null
    })
    return q(document, 'pdf-annot-strip')!
  }

  const highlightOp = (extra: Record<string, unknown> = {}) => ({
    op: 'addMarkup' as const,
    markup: { pageIndex: 0, type: 'highlight' as const, color: YELLOW, quads: QUADS, ...extra },
  })

  /** The memo linked to QUADS' line (noteLink.noteAnchorFor on a 400 pt wide page). */
  const linkedNote = (id: string) =>
    newNoteOp({
      id,
      pageIndex: 0,
      at: noteAnchorFor(QUADS[0]!, { pw: 400 }),
      contents: 'Linked',
      author: 'Lee',
      now: 5,
    })

  it('opens a strip beside a pending markup with no tool on, not a sheet, and it stays open', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    edit.services.dispatch([highlightOp()])
    const { host } = mountSwitchable(doc)
    expect(q(host, 'pdf-annot-surface-0')).toBeNull()
    const strip = await openStrip(host)
    // after the press's own trailing click it is still there
    expect(q(document, 'pdf-annot-strip')).toBe(strip)
    expect(strip.parentElement).toBe(q(host, 'pdf-stage'))
    expect(document.querySelector('.mobile-sheet')).toBeNull()
    expect(strip.querySelectorAll('.ds-swatch')).toHaveLength(8)
    expect(q(strip, 'pdf-annot-strip-memo')!.getAttribute('aria-label')).toBe('메모 달기')
    expect(q(strip, 'pdf-annot-strip-delete')).not.toBeNull()
    // a pending markup has no author in the file
    expect(q(strip, 'pdf-annot-strip-author')).toBeNull()

    act(() => q(strip, 'pdf-annot-strip-color-1')!.click())
    expect(q(document, 'pdf-annot-strip')).toBeNull()
    await settle(() => sameRgb(edit.services.getEdits().markups[0]!.color, GREEN))
    expect(edit.services.getEdits().markups).toHaveLength(1)
    expect(edit.services.getEdits().annotDeletes).toEqual([])
  })

  const sameRgb = (a: readonly number[], b: readonly number[]) =>
    a.every((v, i) => Math.abs(v - b[i]!) < 1e-6)

  it('with the highlighter on, recolors a saved markup keeping its /Subj and closes', async () => {
    const { doc, edit } = await startSavedDoc([highlightOp({ subject: 'Key' })])
    const { host } = mountSwitchable(doc)
    pressBar(host, 'pdf-tool-highlighter')
    await settle(() => q(host, 'pdf-annot-surface-0')?.dataset.runs === 'ready')
    const strip = await openStrip(host, 'mouse')
    act(() => q(strip, 'pdf-annot-strip-color-1')!.click())
    expect(q(document, 'pdf-annot-strip')).toBeNull()
    await settle(() => edit.services.getEdits().markups.length === 1)
    const edits = edit.services.getEdits()
    expect(edits.annotDeletes).toHaveLength(1)
    expect(edits.markups[0]).toMatchObject({ type: 'highlight', color: GREEN, subject: 'Key' })
  })

  it('deletes a markup with its linked memo and the memo replies', async () => {
    const { doc, edit } = await startSavedDoc([highlightOp(), linkedNote('n1')])
    const { notes, markups } = await loadSavedAnnots(edit.getModel().proxy, 0)
    const root = pageThreads(edit.services.getEdits(), 0, notes)[0]!
    edit.services.dispatch([
      replyOp({ pageIndex: 0, root, contents: 'Reply', author: 'Kim', now: 6 }),
    ])
    const { host } = mountSwitchable(doc)
    const strip = await openStrip(host)
    const memo = q(strip, 'pdf-annot-strip-memo')!
    expect(memo.dataset.linked).toBe('true')
    expect(memo.getAttribute('aria-label')).toBe('메모 열기')
    act(() => q(strip, 'pdf-annot-strip-delete')!.click())
    expect(q(document, 'pdf-annot-strip')).toBeNull()
    const edits = edit.services.getEdits()
    expect(edits.drawings).toEqual([])
    expect(edits.annotDeletes.map((d) => d.annot.objNum).sort()).toEqual(
      [markups[0]!.objNum, notes[0]!.objNum].sort(),
    )
  })

  it('[Open memo] opens the linked thread; [Add memo] places a memo beside the last line', async () => {
    const { doc, edit } = await startSavedDoc([highlightOp(), linkedNote('n1')])
    const { notes } = await loadSavedAnnots(edit.getModel().proxy, 0)
    const { host } = mountSwitchable(doc)
    const first = await openStrip(host)
    act(() => q(first, 'pdf-annot-strip-memo')!.click())
    expect(q(document, `pdf-annot-comment-S${notes[0]!.objNum}`)).not.toBeNull()
    for (const { root, host: h } of roots.splice(0)) {
      act(() => root.unmount())
      h.remove()
    }

    // an underline gets a plain memo beside its last line
    const second = await startDoc(await textPdf(['Hello world']))
    second.edit.services.dispatch([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'underline', color: GREEN, quads: QUADS } },
    ])
    const other = mountSwitchable(second.doc)
    const strip = await openStrip(other.host)
    act(() => q(strip, 'pdf-annot-strip-memo')!.click())
    await settle(() => q(document, 'pdf-annot-note-text') !== null)
    const text = q<HTMLTextAreaElement>(document, 'pdf-annot-note-text')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        text,
        'Why',
      )
      text.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => q(document, 'pdf-annot-note-add')!.click())
    await settle(() => second.edit.services.getEdits().drawings.length === 1)
    const edits = second.edit.services.getEdits()
    // the markup stays as it was: no light highlight is added under the memo
    expect(edits.markups).toHaveLength(1)
    expect(edits.drawings).toHaveLength(1)
    const runs = await pageRuns(second.edit)
    expect(edits.drawings[0]!.input).toMatchObject({
      kind: 'note',
      contents: 'Why',
      at: noteAnchorFor(QUADS[0]!, { pw: 400 }, runs),
    })
  })

  it.each(['underline', 'strikeout'] as const)(
    'pairs a memo with a saved %s mark: [Open memo], and [Delete] deletes both',
    async (type) => {
      const { doc, edit } = await startSavedDoc([
        {
          op: 'addMarkup',
          markup: { pageIndex: 0, type, color: GREEN, quads: QUADS },
        },
        linkedNote('n1'),
      ])
      const { notes, markups } = await loadSavedAnnots(edit.getModel().proxy, 0)
      const { host } = mountSwitchable(doc)
      const strip = await openStrip(host)
      const memo = q(strip, 'pdf-annot-strip-memo')!
      await settle(() => memo.dataset.linked === 'true')
      expect(memo.getAttribute('aria-label')).toBe('메모 열기')
      act(() => q(strip, 'pdf-annot-strip-delete')!.click())
      expect(
        edit.services
          .getEdits()
          .annotDeletes.map((d) => d.annot.objNum)
          .sort(),
      ).toEqual([markups[0]!.objNum, notes[0]!.objNum].sort())
    },
  )

  it('never shows the PC default author (GenOffice) on the strip or in the memo', async () => {
    // saved with no name on the device: the PC save writes its default /T
    const { doc } = await startSavedDoc([
      highlightOp(),
      newNoteOp({
        id: 'n1',
        pageIndex: 0,
        at: noteAnchorFor(QUADS[0]!, { pw: 400 }),
        contents: 'Nameless',
        author: '',
        now: 5,
      }),
    ])
    const { host } = mountSwitchable(doc)
    const strip = await openStrip(host)
    await settle(() => q(strip, 'pdf-annot-strip-memo')!.dataset.linked === 'true')
    await wait(30)
    expect(q(strip, 'pdf-annot-strip-author')).toBeNull()
    act(() => q(strip, 'pdf-annot-strip-memo')!.click())
    const sheet = q(document, 'pdf-annot-thread-sheet')!
    expect(sheet.textContent).toContain('Nameless')
    expect(sheet.textContent).not.toContain('GenOffice')
  })

  it('shows who marked a saved markup when the file names them, and nothing otherwise', async () => {
    const started = await startDoc(await textPdf(['Hello world']))
    started.edit.services.setRequestExtras({ annotationAuthor: 'Park' })
    started.edit.services.dispatch([highlightOp()])
    expect(await started.edit.services.saveNow()).toBe(true)
    const { host } = mountSwitchable(started.doc)
    const strip = await openStrip(host)
    await settle(() => q(strip, 'pdf-annot-strip-author') !== null)
    expect(q(strip, 'pdf-annot-strip-author')!.textContent).toBe('Park 님이 단 표시')

    // another app's highlight without /T
    const bytes = await textPdf(['Hello world'])
    const pdf = await PDFDocument.load(bytes)
    const page = pdf.getPage(0)
    const annot = pdf.context.register(
      pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Highlight',
        Rect: [40, 398, 120, 414],
        QuadPoints: QUADS[0]!,
        C: [1, 1, 0],
      }),
    )
    page.node.set(PDFName.of('Annots'), pdf.context.obj([annot]))
    const plain = await startDoc(await pdf.save({ useObjectStreams: false }))
    for (const { root, host: h } of roots.splice(0)) {
      act(() => root.unmount())
      h.remove()
    }
    const other = mountSwitchable(plain.doc)
    const bare = await openStrip(other.host)
    await wait(30)
    expect(q(bare, 'pdf-annot-strip-author')).toBeNull()
    // another app's markup can still be recolored and deleted
    act(() => q(bare, 'pdf-annot-strip-delete')!.click())
    expect(plain.edit.services.getEdits().annotDeletes).toHaveLength(1)
  })

  const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))

  it('closes on a press outside, a scroll of the pages, and Back', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    edit.services.dispatch([highlightOp()])
    const { host } = mountSwitchable(doc)

    const strip = await openStrip(host)
    fire(q(strip, 'pdf-annot-strip-color-3')!, 'pointerdown', 'touch', 1, 1)
    expect(q(document, 'pdf-annot-strip')).not.toBeNull() // its own buttons keep it
    fire(document.body, 'pointerdown', 'touch', 5, 5)
    expect(q(document, 'pdf-annot-strip')).toBeNull()

    await openStrip(host)
    act(() => {
      q(host, 'pdf-scroll')!.dispatchEvent(new Event('scroll'))
    })
    expect(q(document, 'pdf-annot-strip')).toBeNull()

    await openStrip(host)
    // the back stack adds the strip's entry once the earlier closes' backs arrived
    await wait(100)
    expect(q(document, 'pdf-annot-strip')).not.toBeNull()
    act(() => window.history.back())
    await settle(() => q(document, 'pdf-annot-strip') === null)
    expect(edit.services.getEdits().markups).toHaveLength(1)
  })

  for (const tool of ['pen', 'textbox', 'sign'] as const) {
    it(`opens no strip while the ${tool} tool is on`, async () => {
      const { doc, edit } = await startDoc(await textPdf(['Hello world']))
      edit.services.dispatch([highlightOp()])
      const { host } = mountSwitchable(doc)
      const id = tool === 'pen' ? 'pdf-ink-preset-0' : `pdf-tool-${tool}`
      pressBar(host, id)
      for (let i = 0; i < 5; i++) {
        tapPage(host, ON_QUADS)
        await wait(10)
      }
      expect(q(document, 'pdf-annot-strip')).toBeNull()
    })
  }

  it('keeps the pages still while a strip or a read-only memo opens and closes (I1)', async () => {
    const { doc } = await startSavedDoc([highlightOp(), linkedNote('n1')])
    const { host } = mountSwitchable(doc)
    const above = () => stageItemsAbovePages(host).map((i) => i.testId ?? i.className)
    const baseline = above()
    const spy = spyScrollTop(host)
    await openStrip(host)
    expect(above()).toEqual(baseline)
    fire(document.body, 'pointerdown', 'touch', 5, 5)
    expect(q(document, 'pdf-annot-strip')).toBeNull()
    expect(above()).toEqual(baseline)
    expect(spy.writes).toEqual([])
  })

  it('viewing: a pin shows the memo read-only with [Edit], which enters edit and opens it to change', async () => {
    const { doc, edit } = await startSavedDoc([linkedNote('n1')])
    const { notes } = await loadSavedAnnots(edit.getModel().proxy, 0)
    const key = `S${notes[0]!.objNum}`
    const { host, entered } = mountSwitchable(doc, { mode: 'view' })
    const above = () => stageItemsAbovePages(host).map((i) => i.testId ?? i.className)
    const baseline = above()
    const spy = spyScrollTop(host)
    await settle(() => q(host, `pdf-annot-pin-${key}`) !== null)
    const pin = q(host, `pdf-annot-pin-${key}`)!
    fire(pin, 'pointerdown', 'touch', 1, 1)
    fire(pin, 'pointerup', 'touch', 1, 1)
    fire(pin, 'click', 'touch', 1, 1)
    expect(q(document, `pdf-annot-comment-${key}`)!.textContent).toContain('Lee')
    expect(q(document, `pdf-annot-comment-${key}`)!.textContent).toContain('Linked')
    expect(q(document, 'pdf-annot-thread-text')).toBeNull()
    expect(q(document, `pdf-annot-edit-${key}`)).toBeNull()
    expect(above()).toEqual(baseline)
    expect(spy.writes).toEqual([])

    act(() => q(document, 'pdf-annot-thread-edit')!.click())
    expect(entered).toHaveLength(1)
    await settle(() => q(document, 'pdf-annot-thread-text') !== null)
    expect(q(document, `pdf-annot-edit-${key}`)).not.toBeNull()
    expect(q(document, 'pdf-annot-thread-edit')).toBeNull()
  })

  it('viewing: a markup with a linked memo shows the memo; [Edit] is missing on a read-only document', async () => {
    const { doc } = await startSavedDoc([highlightOp(), linkedNote('n1')])
    const { host } = mountSwitchable(doc, { mode: 'view', canEdit: false })
    await settle(() => {
      if (q(document, 'pdf-annot-thread-sheet')) return true
      tapPage(host, ON_QUADS)
      return q(document, 'pdf-annot-thread-sheet') !== null
    })
    expect(q(document, 'pdf-annot-thread-sheet')!.textContent).toContain('Linked')
    expect(q(document, 'pdf-annot-thread-edit')).toBeNull()
    expect(q(document, 'pdf-annot-strip')).toBeNull()
  })

  it('viewing: a tap on a markup without a memo is an ordinary tap', async () => {
    const { doc } = await startSavedDoc([highlightOp()])
    const { host } = mountSwitchable(doc, { mode: 'view' })
    // the saved markup is loaded before the taps
    await settle(() => q(host, 'pdf-annot-layer-0') !== null)
    await wait(50)
    const clicks = vi.fn()
    pageOf(host).addEventListener('click', clicks)
    for (let i = 0; i < 3; i++) tapPage(host, ON_QUADS)
    expect(clicks).toHaveBeenCalledTimes(3) // not swallowed
    expect(q(document, 'pdf-annot-strip')).toBeNull()
    expect(q(document, 'pdf-annot-thread-sheet')).toBeNull()
    expect(document.querySelector('.mobile-sheet')).toBeNull()
  })
})

describe('the long-press menu (spec 3.4)', () => {
  const SLOT_YELLOW = closestPaletteColor([1, 0.87, 0.35])
  const SLOT_GREEN = closestPaletteColor([0.486, 0.702, 0.259])
  const SLOT_RED = closestPaletteColor([0.86, 0.22, 0.18])
  const SLOT_BLUE = closestPaletteColor([0.169, 0.4, 1])

  const menuItems = (host: HTMLElement) =>
    Array.from(q(host, 'pdf-selection-menu')!.querySelectorAll<HTMLElement>('button'), (b) =>
      b.dataset.testid!.replace('pdf-selection-', ''),
    )
  const press = (host: HTMLElement, id: string) =>
    act(() => q(host, `pdf-selection-${id}`)!.click())

  it('editing: one line [Copy][Highlight][Underline][Memo][More]; [More] turns it in place and back', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await holdHello(host)
    expect(menuItems(host)).toEqual(['copy', 'highlight', 'underline', 'memo', 'more'])
    const menu = q(host, 'pdf-selection-menu')!
    expect(menu.textContent).toBe('복사형광펜밑줄메모')
    expect(q(host, 'pdf-selection-more')!.getAttribute('aria-label')).toBe('더보기')
    expect(menu.querySelector('.ds-selection-menu-row')).toBeNull()

    press(host, 'more')
    expect(menuItems(host)).toEqual(['back', 'all', 'strikeout', 'squiggly', 'edit', 'delete'])
    expect(q(host, 'pdf-selection-menu')!.textContent).toBe(
      '모두 선택취소선물결 밑줄글자 고치기글자 지우기',
    )
    expect(q(host, 'pdf-selection-back')!.getAttribute('aria-label')).toBe('뒤로')
    // no general [Permanent redaction] outside the redaction tool
    expect(q(host, 'pdf-selection-redact')).toBeNull()

    press(host, 'back')
    expect(menuItems(host)).toEqual(['copy', 'highlight', 'underline', 'memo', 'more'])
  })

  it('paints each type in the color of the slot last chosen for it, else its first slot, else the default', async () => {
    window.localStorage.setItem(PEN_SLOT_LAST_BY_KIND_KEY, JSON.stringify({ highlight: 1 }))
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    const typeColor = (type: string) =>
      edit.services.getEdits().markups.find((m) => m.type === type)?.color
    const paint = async (id: string, more: boolean) => {
      await holdHello(host)
      if (more) press(host, 'more')
      press(host, id)
      await settle(() => typeColor(id) !== undefined)
    }
    await paint('highlight', false)
    expect(typeColor('highlight')).toEqual(SLOT_GREEN) // last chosen
    await paint('underline', false)
    expect(typeColor('underline')).toEqual(SLOT_RED) // first underline slot
    await paint('strikeout', true)
    expect(typeColor('strikeout')).toEqual(SLOT_BLUE)
    await paint('squiggly', true)
    expect(typeColor('squiggly')).toEqual([...MARKUP_COLORS.squiggly]) // no squiggly slot
    expect(edit.services.getEdits().markups).toHaveLength(4)
  })

  it('never removes: the same type and color again keeps the one mark', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await holdHello(host)
    press(host, 'highlight')
    await settle(() => edit.services.getEdits().markups.length === 1)
    const first = edit.services.getEdits().markups[0]!
    expect(first.color).toEqual(SLOT_YELLOW)
    await holdHello(host)
    press(host, 'highlight')
    await wait(100)
    expect(edit.services.getEdits().markups).toEqual([first])
  })

  it('[Memo] opens the new-memo window and adds a light highlight and the memo in one step', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await holdHello(host)
    press(host, 'memo')
    await settle(() => q(document, 'pdf-annot-note-text') !== null)
    typeNote('On hello')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    const edits = edit.services.getEdits()
    expect(edits.markups).toEqual([
      expect.objectContaining({ type: 'highlight', color: NOTE_LINK_HIGHLIGHT }),
    ])
    expect(edits.drawings).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ kind: 'note', contents: 'On hello' }),
      }),
    ])
    await act(async () => edit.store.undo())
    expect(edit.services.getEdits().markups).toEqual([])
    expect(edit.services.getEdits().drawings).toEqual([])
  })

  it('viewing: [Copy][Highlight][Underline][Memo][More], and [More] holds [Select all]', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const { host } = mountSwitchable(doc, { mode: 'view' })
    await holdHello(host)
    expect(menuItems(host)).toEqual(['copy', 'highlight', 'underline', 'memo', 'more'])
    press(host, 'more')
    expect(menuItems(host)).toEqual(['back', 'all'])
  })

  it('viewing a document that cannot be edited: [Copy][Select all] only', async () => {
    const { doc } = await startDoc(await textPdf(['Hello world']))
    const { host } = mountSwitchable(doc, { mode: 'view', canEdit: false })
    await holdHello(host)
    expect(menuItems(host)).toEqual(['copy', 'all'])
  })

  it.each([
    ['highlight', SLOT_YELLOW],
    ['underline', SLOT_RED],
  ] as const)(
    'viewing: [%s] enters edit, paints the held text once, and stays in edit with no tool',
    async (id, color) => {
      const { doc, edit } = await startDoc(await textPdf(['Hello world']))
      const { host, entered } = mountSwitchable(doc, { mode: 'view' })
      await holdHello(host)
      const above = () => stageItemsAbovePages(host).map((i) => i.testId ?? i.className)
      const baseline = above()
      const spy = spyScrollTop(host)
      const dispatch = vi.spyOn(edit.services, 'dispatch')
      press(host, id)
      expect(entered).toHaveLength(1)
      await settle(() => edit.services.getEdits().markups.length === 1)
      await wait(100)
      expect(dispatch).toHaveBeenCalledTimes(1)
      const [markup] = edit.services.getEdits().markups
      expect(markup).toMatchObject({ pageIndex: 0, type: id, color })
      expect(markup!.quads).toHaveLength(1)
      // edit mode, no tool on, the pages where they were (I1)
      expect(q(host, 'pdf-ink-bar')).not.toBeNull()
      expect(barButton(host, 'pdf-tool-highlighter')!.getAttribute('aria-pressed')).toBe('false')
      expect(q(host, 'pdf-annot-panel')).toBeNull()
      expect(spy.writes).toEqual([])
      expect(above()).toEqual(baseline)

      // undo takes back only the paint
      await act(async () => edit.store.undo())
      expect(edit.services.getEdits().markups).toEqual([])
      expect(q(host, 'pdf-ink-bar')).not.toBeNull()
      expect(entered).toHaveLength(1)
    },
  )

  it('viewing: [Memo] enters edit and opens the new-memo window for the held text', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const { host, entered } = mountSwitchable(doc, { mode: 'view' })
    await holdHello(host)
    press(host, 'memo')
    expect(entered).toHaveLength(1)
    await settle(() => q(document, 'pdf-annot-note-text') !== null)
    typeNote('Viewed')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    expect(edit.services.getEdits().markups).toHaveLength(1)
    expect(edit.services.getEdits().drawings).toHaveLength(1)
    expect(q(host, 'pdf-ink-bar')).not.toBeNull()
  })

  function typeNote(value: string) {
    const text = q<HTMLTextAreaElement>(document, 'pdf-annot-note-text')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        text,
        value,
      )
      text.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))
})

// ── the memo windows (spec 3.6) ───────────────────────────────────────────────

describe('memo windows (spec 3.6)', () => {
  const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))

  function type(testId: string, value: string) {
    const el = q<HTMLTextAreaElement | HTMLInputElement>(document, testId)!
    const proto =
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    act(() => {
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  /** Long-press [Memo] on "Hello" until the new-memo window shows. */
  async function memoOnHello(host: HTMLElement) {
    await holdHello(host)
    act(() => q(host, 'pdf-selection-memo')!.click())
    await settle(() => q(document, 'pdf-annot-note-text') !== null)
  }

  it('asks the name once inside the window, then shows "as name" with [Change]', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await memoOnHello(host)
    const field = q<HTMLInputElement>(document, 'pdf-annot-author')!
    expect(field.placeholder).toBe('이름 (메모에 함께 저장돼요)')
    expect(q(document, 'pdf-annot-author-line')).toBeNull()
    // the text field has the focus (the keyboard comes up for it)
    expect(document.activeElement).toBe(q(document, 'pdf-annot-note-text'))
    expect(q(document, 'pdf-annot-note-add')!.textContent).toBe('메모 달기')
    type('pdf-annot-author', ' Kim ')
    type('pdf-annot-note-text', 'First')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    expect(window.localStorage.getItem(MEMO_AUTHOR_KEY)).toBe('Kim')
    expect(edit.services.getEdits().drawings[0]!.input).toMatchObject({ author: 'Kim' })

    // afterwards: one line, and [Change] opens the field with the name
    await memoOnHello(host)
    expect(q(document, 'pdf-annot-author')).toBeNull()
    expect(q(document, 'pdf-annot-author-line')!.textContent).toBe('‘Kim’(으)로 저장·바꾸기')
    act(() => q(document, 'pdf-annot-author-change')!.click())
    expect(q<HTMLInputElement>(document, 'pdf-annot-author')!.value).toBe('Kim')
    type('pdf-annot-author', 'Lee')
    type('pdf-annot-note-text', 'Second')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    expect(window.localStorage.getItem(MEMO_AUTHOR_KEY)).toBe('Lee')
    expect(edit.services.getEdits().drawings.at(-1)!.input).toMatchObject({ author: 'Lee' })

    // the name goes into the file as /T of what is saved
    expect(await edit.services.saveNow()).toBe(true)
    expect(requests.at(-1)!.annotationAuthor).toBe('Lee')
  })

  it('keeps asking when the name is left empty; the PC default applies to the file', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await memoOnHello(host)
    type('pdf-annot-note-text', 'No name')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    expect(edit.services.getEdits().drawings[0]!.input).not.toHaveProperty('author')
    expect(window.localStorage.getItem(MEMO_AUTHOR_KEY)).toBeNull()
    await memoOnHello(host)
    expect(q(document, 'pdf-annot-author')).not.toBeNull()
    expect(q(document, 'pdf-annot-author-line')).toBeNull()
    act(() => q(document, 'pdf-annot-note-sheet')!.click())
    expect(await edit.services.saveNow()).toBe(true)
    expect(requests.at(-1)!.annotationAuthor).toBeUndefined()
  })

  it('marks the text lightly while writing, puts the pin right of the line text, pages still (I1)', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const host = mountWorkspace(doc)
    await holdHello(host)
    const above = () => stageItemsAbovePages(host).map((i) => i.testId ?? i.className)
    const baseline = above()
    const spy = spyScrollTop(host)
    act(() => q(host, 'pdf-selection-memo')!.click())
    await settle(() => q(document, 'pdf-annot-note-text') !== null)
    // the chosen text stays marked (preview) while the window is open
    expect(q(host, 'pdf-annot-preview')).not.toBeNull()
    expect(above()).toEqual(baseline)
    type('pdf-annot-note-text', 'Margin')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    expect(q(document, 'pdf-annot-note-sheet')).toBeNull()
    expect(q(host, 'pdf-annot-preview')).toBeNull()
    expect(above()).toEqual(baseline)
    expect(spy.writes).toEqual([])

    const edits = edit.services.getEdits()
    expect(edits.markups).toEqual([
      expect.objectContaining({ type: 'highlight', color: NOTE_LINK_HIGHLIGHT }),
    ])
    const note = edits.drawings[0]!
    const at = (note.input as { at: [number, number] }).at
    // right of every text run on the line ("Hello world" runs past the chosen "Hello")
    const runs = await pageRuns(edit)
    const lineEnd = lineTextRight(edits.markups[0]!.quads[0]!, runs)!
    expect(lineEnd).toBeGreaterThan(
      Math.max(...edits.markups[0]!.quads[0]!.filter((_, i) => i % 2 === 0)),
    )
    expect(at[0]).toBeGreaterThanOrEqual(lineEnd)
    await settle(() => q(host, `pdf-annot-pin-P${note.id}`) !== null)
  })

  it('a memo on text already underlined adds no highlight and pairs with the underline', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    edit.services.dispatch([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'underline', color: GREEN, quads: QUADS } },
    ])
    const host = mountWorkspace(doc)
    await memoOnHello(host)
    expect(q(host, 'pdf-annot-preview')).toBeNull()
    type('pdf-annot-note-text', 'On underline')
    act(() => q(document, 'pdf-annot-note-add')!.click())
    const edits = edit.services.getEdits()
    expect(edits.markups.map((m) => m.type)).toEqual(['underline'])
    expect(edits.drawings).toHaveLength(1)
    const roots = pageThreads(edits, 0, [])
    const links = findNoteLinks(
      edits.markups.map((m) => ({ pending: m })),
      roots,
    )
    expect(links).toHaveLength(1)
    // one undo takes back the memo
    await act(async () => edit.store.undo())
    expect(edit.services.getEdits().drawings).toEqual([])
    expect(edit.services.getEdits().markups).toHaveLength(1)
  })

  it('the memo window is a small undimmed sheet above the keyboard', () => {
    const backdrop = cssRule(
      'features/annot/annot.css',
      ".mobile-sheet-backdrop[data-testid='pdf-annot-note-sheet']",
    )
    expect(backdrop.background).toBe('transparent')
    expect(
      cssRule(
        'features/annot/annot.css',
        ".mobile-sheet-backdrop[data-testid='pdf-annot-thread-sheet']",
      ).background,
    ).toBe('transparent')
    expect(cssRule('features/annot/annot.css', '.m-pdf-annot-author-change')['min-height']).toBe(
      'var(--m-hit)',
    )
  })

  it('drops a view-mode [Memo] when edit mode does not come within the wait', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const { host, entered, enterNow } = mountSwitchable(doc, { mode: 'view', deferEnter: true })
    await holdHello(host)
    act(() => q(host, 'pdf-selection-memo')!.click())
    expect(entered).toHaveLength(1)
    await wait(PENDING_VIEW_ACTION_MS + 150)
    enterNow()
    await wait(150)
    expect(q(document, 'pdf-annot-note-sheet')).toBeNull()
    expect(edit.services.getEdits().markups).toEqual([])
    expect(edit.services.getEdits().drawings).toEqual([])
  })

  it('tells when a dropped view-mode [Highlight] was not done; a newer action stays silent', async () => {
    const dropped = translateMobile('ko', 'pdfAnnotViewActionDropped')
    expect(dropped).toBe('편집 화면으로 바뀌지 않아 칠하지 못했습니다. 다시 눌러 주세요.')
    const { doc, edit, toasts } = await startDoc(await textPdf(['Hello world']))
    const { host, entered } = mountSwitchable(doc, { mode: 'view', deferEnter: true })
    await holdHello(host)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      act(() => q(host, 'pdf-selection-highlight')!.click())
      expect(entered).toHaveLength(1)
      act(() => void vi.advanceTimersByTime(PENDING_VIEW_ACTION_MS - 100))
      expect(toasts).not.toContain(dropped)
      act(() => void vi.advanceTimersByTime(200))
      expect(toasts.filter((m) => m === dropped)).toHaveLength(1)
      expect(edit.services.getEdits().markups).toEqual([])
    } finally {
      vi.useRealTimers()
    }
    // a newer action replaces the waiting one without a notice; only the newer one's
    // own drop is told
    // (two drops would mean two notices)
    toasts.length = 0
    await holdHello(host)
    act(() => q(host, 'pdf-selection-highlight')!.click())
    await holdHello(host)
    act(() => q(host, 'pdf-selection-underline')!.click())
    expect(entered).toHaveLength(3)
    await wait(PENDING_VIEW_ACTION_MS + 150)
    expect(toasts.filter((m) => m === dropped)).toHaveLength(1)
    expect(edit.services.getEdits().markups).toEqual([])
  })

  it('says nothing when the waiting view-mode action is dropped by a document reload', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['Hello world']))
    const { host } = mountSwitchable(doc, { mode: 'view', deferEnter: true })
    await holdHello(host)
    act(() => q(host, 'pdf-selection-highlight')!.click())
    // a save reloads the document (a new model), which drops the waiting action
    edit.services.dispatch([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'underline', color: GREEN, quads: QUADS } },
    ])
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    await wait(PENDING_VIEW_ACTION_MS + 150)
    expect(toasts).not.toContain(translateMobile('ko', 'pdfAnnotViewActionDropped'))
  })

  it('still does a view-mode [Highlight] when edit mode comes within the wait', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    const { host, enterNow } = mountSwitchable(doc, { mode: 'view', deferEnter: true })
    await holdHello(host)
    act(() => q(host, 'pdf-selection-highlight')!.click())
    await wait(PENDING_VIEW_ACTION_MS / 3)
    enterNow()
    await settle(() => edit.services.getEdits().markups.length === 1)
  })
})

describe('the markup strip keeps full touch targets (DESIGN.md: --m-hit, 8 px apart)', () => {
  const token = (name: string) => {
    const tokens = readFileSync(resolve(__dirname, '../src/renderer/styles/m-tokens.css'), 'utf8')
    return Number(new RegExp(`${name}: (\\d+)px;`).exec(tokens)![1])
  }

  it('lays the eight colors in two rows of four full hit areas beside the button column', () => {
    const colors = cssRule('features/annot/annot.css', '.m-pdf-annot-strip-colors')
    expect(colors['grid-template-columns']).toBe('repeat(4, var(--m-hit))')
    expect(colors.gap).toBe('var(--m-space-2)')
    const swatch = cssRule('features/annot/annot.css', '.m-pdf-annot-strip-colors .ds-swatch')
    expect(swatch['min-width']).toBe('var(--m-hit)')
    expect(swatch['min-height']).toBe('var(--m-hit)')
    expect(swatch['max-width']).toBeUndefined()
    const actions = cssRule('features/annot/annot.css', '.m-pdf-annot-strip-actions')
    expect(actions.gap).toBe('var(--m-space-2)')
    const buttons = cssRule('features/annot/annot.css', '.m-pdf-annot-strip-actions .ds-icon-btn')
    expect(buttons['min-width']).toBe('var(--m-hit)')
    expect(buttons['min-height']).toBe('var(--m-hit)')
    const row = cssRule('features/annot/annot.css', '.m-pdf-annot-strip-row')
    expect(row.gap).toBe('var(--m-space-2)')

    // the whole row fits the narrowest phone: 360 px less the strip's insets and padding
    const hit = token('--m-hit')
    const s2 = token('--m-space-2')
    const s3 = token('--m-space-3')
    expect(hit).toBe(48)
    expect(s2).toBeGreaterThanOrEqual(8)
    const rowWidth = 4 * hit + 3 * s2 + s2 + 1 + s2 + hit
    expect(rowWidth).toBeLessThanOrEqual(360 - 2 * s2 - 2 * s3 - 2)
  })

  it('renders the colors and the two buttons in their own groups', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Hello world']))
    edit.services.dispatch([
      { op: 'addMarkup', markup: { pageIndex: 0, type: 'highlight', color: YELLOW, quads: QUADS } },
    ])
    const { host } = mountSwitchable(doc)
    const page = () => host.querySelector<HTMLElement>('.m-pdf-page')!
    await settle(() => {
      if (q(document, 'pdf-annot-strip')) return true
      const scale = parseFloat(page().style.width) / 400
      const target = page().querySelector('.m-pdf-annot-layer')
      if (!target) return false
      for (const t of ['pointerdown', 'pointerup', 'click']) {
        const e = new MouseEvent(t, {
          bubbles: true,
          cancelable: true,
          clientX: 60 * scale,
          clientY: (500 - 405) * scale,
          detail: t === 'click' ? 1 : 0,
        })
        Object.defineProperty(e, 'pointerType', { value: 'touch' })
        act(() => {
          target.dispatchEvent(e)
        })
      }
      return q(document, 'pdf-annot-strip') !== null
    })
    const strip = q(document, 'pdf-annot-strip')!
    expect(strip.querySelectorAll('.m-pdf-annot-strip-colors .ds-swatch')).toHaveLength(8)
    const actions = strip.querySelector('.m-pdf-annot-strip-actions')!
    expect(q(actions, 'pdf-annot-strip-memo')).not.toBeNull()
    expect(q(actions, 'pdf-annot-strip-delete')).not.toBeNull()
  })
})

describe('annot strings', () => {
  const REMOVED = [
    'pdfAnnotModeSelect',
    'pdfAnnotModeNote',
    'pdfAnnotHintSelect',
    'pdfAnnotHintNote',
    'pdfAnnotPen',
    'pdfAnnotClearSelection',
    'pdfAnnotNoText',
    'pdfAnnotNewNote',
  ]

  it('has no keys left that nothing uses, in any of the 22 languages', () => {
    const dir = resolve(__dirname, '../src/renderer/i18n/pdf/parts/annot')
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'))
    expect(files).toHaveLength(22)
    for (const file of files) {
      const source = readFileSync(join(dir, file), 'utf8')
      for (const key of REMOVED)
        expect(source, `${file} ${key}`).not.toMatch(new RegExp(`\\b${key}\\b`))
      for (const key of ['pdfAnnotAuthorPrompt', 'pdfAnnotSavedAs', 'pdfAnnotChangeAuthor'])
        expect(source, `${file} ${key}`).toMatch(new RegExp(`\\b${key}:`))
      expect(source, file).toMatch(/pdfAnnotSavedAs: '[^']*\{name\}[^']*'/)
    }
    expect(translateMobile('ko', 'pdfAnnotSavedAs', { name: 'Kim' })).toBe('‘Kim’(으)로 저장')
  })
})
