// Marks locked in the file (decision 0259 item 58, isLockedAnnot): no phone tool erases, picks,
// moves, recolors, edits or deletes one, each says so, and what lies beside it goes on as usual.
// Every case opens a real file whose annotations carry /F 132 (Print, Locked) or 68 (Print,
// ReadOnly) next to plain /F 4 ones; the same file with /F 4 throughout is the control.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts,
  type PDFRef,
} from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { growPageMargin } from '../../pdf/src/main/page-margin'
import type { EditorAiContext, EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { INK_ERASER_KEY } from '../src/renderer/editors/pdf/features/ink/eraser/eraserPrefs'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const ko = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)
const LOCKED = ko('pdfAnnotLocked')
/** Print + Locked, Print + ReadOnly */
const LOCKED_FLAGS = [132, 68]

// ── files ───────────────────────────────────────────────────────────────────

interface Mark {
  readonly Subtype: string
  readonly F: number
  /** Index of the mark this one answers (/IRT). */
  readonly to?: number
  readonly [key: string]: unknown
}

/** A 400×500 page with "Hello world" at y = 400 and these annotations. */
async function pdfWith(marks: readonly Mark[], margin?: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  page.drawText('Hello world', { x: 40, y: 400, size: 14, font })
  if (margin) growPageMargin(page, 'right', margin)
  const refs: PDFRef[] = []
  for (const { to, ...fields } of marks) {
    const dict = { Type: 'Annot', ...fields, ...(to === undefined ? {} : { IRT: refs[to]! }) }
    refs.push(doc.context.register(doc.context.obj(dict as never)))
  }
  page.node.set(PDFName.of('Annots'), doc.context.obj(refs))
  return doc.save({ useObjectStreams: false })
}

const ink = (F: number, y: number, x: [number, number] = [60, 300]): Mark => ({
  Subtype: 'Ink',
  Rect: [x[0] - 2, y - 2, x[1] + 2, y + 2],
  InkList: [[x[0], y, x[1], y]],
  C: [1, 0, 0],
  BS: { W: 2 },
  F,
})
const box = (F: number, y: number, text: string): Mark => ({
  Subtype: 'FreeText',
  Rect: [100, y, 220, y + 30],
  Contents: PDFString.of(text),
  DA: PDFString.of('/Helv 12 Tf 1 0 0 rg'),
  F,
})
/** A text markup over "Hello". */
const markup = (F: number, Subtype = 'Highlight'): Mark => ({
  Subtype,
  Rect: [40, 398, 120, 414],
  QuadPoints: [40, 414, 120, 414, 40, 398, 120, 398],
  C: [0, 0.5, 1],
  F,
})
const note = (F: number, y: number, text: string, to?: number): Mark => ({
  Subtype: 'Text',
  Rect: [200, y, 220, y + 18],
  Contents: PDFString.of(text),
  F,
  ...(to === undefined ? {} : { to }),
})

/** Subtype and /F of the first page's annotations. */
async function marksIn(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const annots = doc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  return Array.from({ length: annots?.size() ?? 0 }, (_, i) => {
    const a = annots!.lookup(i, PDFDict)
    const name = a.lookup(PDFName.of('Subtype'), PDFName).decodeText()
    return `${name} ${a.lookup(PDFName.of('F'), PDFNumber).asNumber()}`
  })
}

// ── the editor ──────────────────────────────────────────────────────────────

const session = (): MobileDocSession => ({
  sessionId: 's1',
  docKey: 'k1',
  name: 'sample.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
})

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []
const roots: { root: Root; host: HTMLElement }[] = []

function closeScreens() {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
}

async function start(bytes: Uint8Array) {
  const toasts: string[] = []
  const saved: Uint8Array[] = []
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: Buffer.from(bytes).toString('base64') }),
    saveFileBytes: async (_id: string, b64: string) => {
      saved.push(new Uint8Array(Buffer.from(b64, 'base64')))
      return {}
    },
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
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
  const doc = startPdfEditDocument(host, model, { session: session(), unlockProbe: pcUnlockProbe })
  docs.push(doc)
  const edit = doc.editSession
  /** Saves, and answers what the written file holds. */
  const save = async () => {
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    return marksIn(saved.at(-1)!)
  }
  /** 'S<object number>' of the file's annotations, in file order. */
  const keys = async () => {
    const page = await edit.getModel().proxy.getPage(1)
    return ((await page.getAnnotations()) as { id: string }[]).map((a) => `S${parseInt(a.id)}`)
  }
  return {
    doc,
    save,
    keys,
    toasts,
    edits: () => edit.store.getSnapshot(),
    told: () => toasts.filter((m) => m === LOCKED).length,
  }
}

/** Opens the file in the editor, in edit mode. */
async function openEditor(marks: readonly Mark[], margin?: number) {
  const started = await start(await pdfWith(marks, margin))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = started.doc.Workspace
  act(() => {
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">
          <Workspace
            frame={{
              docTitle: 'sample.pdf',
              docFormat: 'pdf',
              saveState: 'saved',
              mode: 'edit',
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
            mode="edit"
            canEdit
            lang="ko"
            theme="light"
          />
        </MobileLocaleProvider>
      </BackStackProvider>,
    )
  })
  return started
}

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const all = (testId: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
]
const click = (testId: string) => act(() => q(testId)!.click())
/** Presses a bar entry, unfolding the phone bar when it is in the folded row. */
function pressTool(testId: string) {
  if (!q(testId)) click('pdf-ink-expand')
  act(() => (q(testId)!.closest('button') ?? q(testId)!).click())
}

const tick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5))
  })

async function until<T>(get: () => T | null | false | undefined, what: string): Promise<T> {
  for (let i = 0; i < 600; i++) {
    const got = get()
    if (got) return got
    await tick()
  }
  throw new Error(`timed out waiting for ${what}`)
}

/** The background reads of the page's annotations are done. */
async function settle() {
  for (let i = 0; i < 12; i++) await tick()
}

let pointerId = 0
/** A pen press on `el` through these PDF points of page 0 (the layers sit at 0, 0 in jsdom). */
function penDrag(el: Element, points: readonly [number, number][]) {
  const page = document.querySelector<HTMLElement>('.m-pdf-page')!
  const s = parseFloat(page.style.getPropertyValue('--scale-factor'))
  const id = ++pointerId
  const send = (type: string, [x, y]: readonly [number, number]) =>
    act(() => {
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'pen',
          clientX: x * s,
          clientY: (500 - y) * s,
          pressure: 0.5,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      )
    })
  send('pointerdown', points[0]!)
  for (const p of points.slice(1)) send('pointermove', p)
  send('pointerup', points.at(-1)!)
}

const down = (x: number, from: number, to: number): [number, number][] =>
  Array.from({ length: 41 }, (_, i): [number, number] => [x, from + ((to - from) * i) / 40])

function typeInto(testId: string, value: string) {
  const el = q(testId) as HTMLTextAreaElement
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm')
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    if (asset === 'hb-subset.wasm')
      return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
    throw new Error(`asset not used by these tests: ${asset}`)
  })
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  setSharedPdfEngine(createInThreadPdfEngine())
  window.localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  closeScreens()
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

// ── the tools ───────────────────────────────────────────────────────────────

describe('the eraser', () => {
  /** One press down the page over two strokes, a highlight and an underline. */
  async function eraseAcross(F: number, mode: 'stroke' | 'part') {
    window.localStorage.setItem(INK_ERASER_KEY, JSON.stringify({ mode, filter: 'all' }))
    const started = await openEditor([ink(F, 300), ink(4, 250), markup(F), markup(4, 'Underline')])
    pressTool('pdf-tool-eraser')
    await settle()
    penDrag(q('pdf-ink-erase-layer-0')!, down(100, 430, 230))
    // a press sooner than the file was read goes on when the read arrives
    const taken = F === 4 ? 4 : 2
    await until(() => started.edits().annotDeletes.length >= taken, 'the erased marks')
    return started
  }

  for (const F of LOCKED_FLAGS)
    for (const mode of ['stroke', 'part'] as const)
      it(`passes over a locked mark and takes the rest (/F ${F}, ${mode})`, async () => {
        const { edits, toasts, told, save } = await eraseAcross(F, mode)
        const gone = edits().annotDeletes.map((d) => d.annot.type)
        expect(gone.sort()).toEqual(['ink', 'underline'])
        // said once for the whole press, and nothing was refused
        expect(told()).toBe(1)
        expect(toasts).not.toContain(ko('pdfDrawRefused'))
        const left = await save()
        expect(left.filter((m) => m.endsWith(` ${F}`))).toEqual([`Ink ${F}`, `Highlight ${F}`])
        expect(left).toHaveLength(mode === 'part' ? 3 : 2)
      }, 60_000)

  it('takes everything where nothing is locked', async () => {
    const { edits, told } = await eraseAcross(4, 'stroke')
    expect(edits().annotDeletes).toHaveLength(4)
    expect(told()).toBe(0)
  }, 60_000)

  it('says it for a press sooner than the file was read, and only when one was touched', async () => {
    const { edits, told } = await openEditor([ink(132, 300)])
    pressTool('pdf-tool-eraser')
    penDrag(q('pdf-ink-erase-layer-0')!, down(100, 320, 280))
    await settle()
    expect(told()).toBe(1)
    penDrag(q('pdf-ink-erase-layer-0')!, down(100, 200, 150))
    expect(told()).toBe(1)
    expect(edits().annotDeletes).toEqual([])
  }, 60_000)
})

describe('the lasso', () => {
  const AROUND: [number, number][] = [
    [2, 498],
    [398, 498],
    [398, 2],
    [2, 2],
    [2, 498],
  ]
  async function loop(marks: readonly Mark[]) {
    const started = await openEditor(marks)
    pressTool('pdf-tool-lasso')
    await settle()
    penDrag(q('pdf-ink-lasso-layer-0')!, AROUND)
    await settle()
    return started
  }

  for (const F of LOCKED_FLAGS) {
    it(`picks only what is not locked (/F ${F})`, async () => {
      const { edits, told } = await loop([ink(F, 300), ink(4, 250), box(F, 100, 'Kept')])
      expect(q('pdf-ink-lasso-frame-0')).not.toBeNull()
      expect(told()).toBe(0)
      click('pdf-ink-lasso-delete')
      const gone = edits().annotDeletes.map((d) => [d.annot.type, d.annot.rect[1]])
      expect(gone).toEqual([['ink', 248]])
    }, 60_000)

    it(`says so when the loop held only locked ones (/F ${F})`, async () => {
      for (const marks of [[ink(F, 300)], [box(F, 100, 'Kept')]]) {
        const { told } = await loop(marks)
        expect(q('pdf-ink-lasso-frame-0')).toBeNull()
        expect(told()).toBe(1)
        closeScreens()
      }
    }, 60_000)
  }

  it('picks all of the control, and says nothing for an empty loop', async () => {
    const { edits, told } = await loop([ink(4, 300), ink(4, 250), box(4, 100, 'Gone')])
    click('pdf-ink-lasso-delete')
    expect(edits().annotDeletes).toHaveLength(3)
    penDrag(q('pdf-ink-lasso-layer-0')!, AROUND)
    expect(told()).toBe(0)
  }, 60_000)
})

describe('the text box tool', () => {
  const boxOf = (text: string) => all('pdf-text-box').find((el) => el.dataset.text === text)
  /** A tap on `el`, or a drag of it by `dx` CSS px. */
  function press(el: Element, dx = 0) {
    const steps = [
      ['pointerdown', 0],
      ['pointermove', dx],
      ['pointerup', dx],
    ] as const
    act(() => {
      for (const [type, clientX] of steps)
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX }))
    })
  }

  for (const F of LOCKED_FLAGS)
    it(`opens, moves and adds nothing at a locked box (/F ${F})`, async () => {
      const { edits, told } = await openEditor([box(F, 300, 'Locked'), box(4, 200, 'Plain')])
      pressTool('pdf-tool-textbox')
      const locked = await until(() => boxOf('Locked'), 'the locked box')
      press(locked)
      await settle()
      expect(q('pdf-text-draft')).toBeNull()
      expect(told()).toBe(1)
      press(locked, 40)
      expect(told()).toBe(2)
      expect(edits().annotMoves ?? []).toEqual([])
      expect(edits().drawings).toEqual([])
      expect(edits().annotDeletes).toEqual([])
      // the plain one beside it moves and opens
      press(boxOf('Plain')!, 40)
      expect(edits().annotMoves).toHaveLength(1)
      press(boxOf('Plain')!)
      await until(() => q('pdf-text-draft'), 'the plain box opened')
      expect(told()).toBe(2)
    }, 60_000)
})

describe('text markups', () => {
  async function highlighter() {
    pressTool('pdf-tool-highlighter')
    return until(() => {
      const el = q('pdf-annot-surface-0')
      return el?.dataset.runs === 'ready' && el
    }, 'the highlighter')
  }
  /** Taps the marked text until its strip shows. */
  async function openStrip() {
    const surface = await highlighter()
    await until(() => {
      penDrag(surface, [[60, 405]])
      return q('pdf-annot-strip')
    }, 'the strip')
  }

  for (const F of LOCKED_FLAGS) {
    it(`offers a memo on a locked one, no color and no delete (/F ${F})`, async () => {
      const { edits } = await openEditor([markup(F)])
      await openStrip()
      expect(q('pdf-annot-strip-locked')!.textContent).toBe(LOCKED)
      expect(q('pdf-annot-strip-delete')).toBeNull()
      expect(q('pdf-annot-strip-color-0')).toBeNull()
      click('pdf-annot-strip-memo')
      await until(() => q('pdf-annot-note-text'), 'the memo window')
      typeInto('pdf-annot-note-text', 'About it')
      click('pdf-annot-note-add')
      expect(edits().drawings).toHaveLength(1)
      expect(edits().annotDeletes).toEqual([])
    }, 60_000)

    it(`paints another color over a locked one, which stays whole (/F ${F})`, async () => {
      const { edits, toasts, save } = await openEditor([markup(F)])
      const surface = await highlighter()
      await settle()
      const stroke: [number, number][] = [
        [42, 405],
        [70, 405],
        [108, 405],
      ]
      penDrag(surface, stroke)
      await until(() => edits().markups.length > 0, 'the new highlight')
      expect(edits().annotDeletes).toEqual([])
      expect(edits().markups[0]!.quads[0]![0]).toBeLessThan(45)
      expect(toasts).toEqual([])
      // over its own color again: no second layer
      penDrag(surface, stroke)
      await settle()
      expect(edits().markups).toHaveLength(1)
      const left = await save()
      expect(left).toHaveLength(2)
      expect(left).toContain(`Highlight ${F}`)
    }, 60_000)
  }

  it('keeps a memo with the highlight it was written on, painted over a locked one', async () => {
    const { edits } = await openEditor([markup(132)])
    const surface = await highlighter()
    await settle()
    penDrag(surface, [
      [42, 405],
      [50, 405],
      [58, 405],
    ])
    await until(() => edits().markups.length > 0, 'the new highlight')
    // it ends left of the locked one, so by its place the memo would be the locked one's
    expect(edits().markups[0]!.quads[0]![2]).toBeLessThan(118)
    const tapNew = () =>
      until(() => {
        penDrag(surface, [[50, 405]])
        return q('pdf-annot-strip-delete')
      }, 'the strip of the new one')
    await tapNew()
    click('pdf-annot-strip-memo')
    await until(() => q('pdf-annot-note-text'), 'the memo window')
    typeInto('pdf-annot-note-text', 'Mine')
    click('pdf-annot-note-add')
    expect(edits().drawings).toHaveLength(1)
    await tapNew()
    click('pdf-annot-strip-delete')
    expect(edits().markups).toEqual([])
    expect(edits().drawings).toEqual([])
    expect(edits().annotDeletes).toEqual([])
  }, 60_000)

  it('recolors the control as before', async () => {
    const { edits } = await openEditor([markup(4)])
    await openStrip()
    expect(q('pdf-annot-strip-locked')).toBeNull()
    click('pdf-annot-strip-color-1')
    await until(() => edits().markups.length === 1, 'the new color')
    expect(edits().annotDeletes).toHaveLength(1)
  }, 60_000)

  it('deletes a highlight beside a locked memo and leaves the memo', async () => {
    const memo = { ...note(132, 397, 'Keep me'), Rect: [130, 397, 150, 415] }
    const { edits, told } = await openEditor([markup(4), memo])
    await openStrip()
    click('pdf-annot-strip-delete')
    expect(edits().annotDeletes.map((d) => d.annot.type)).toEqual(['highlight'])
    expect(told()).toBe(0)
  }, 60_000)
})

describe('notes', () => {
  /** Opens the thread of the file's first note by its pin. */
  async function openThread(started: Awaited<ReturnType<typeof start>>) {
    const keys = await started.keys()
    const pin = await until(() => q(`pdf-annot-pin-${keys[0]}`), 'the pin')
    act(() => pin.click())
    await until(() => q(`pdf-annot-comment-${keys[0]}`), 'the thread')
    return keys
  }

  for (const F of LOCKED_FLAGS)
    it(`reads and answers a locked note, and does not change it (/F ${F})`, async () => {
      const started = await openEditor([note(F, 300, 'Read me')])
      const { edits, told } = started
      const [key] = await openThread(started)
      expect(q(`pdf-annot-comment-${key}`)!.textContent).toContain('Read me')
      click(`pdf-annot-edit-${key}`)
      expect(told()).toBe(1)
      // still answering, not editing
      expect((q('pdf-annot-thread-text') as HTMLTextAreaElement).value).toBe('')
      click(`pdf-annot-delete-${key}`)
      expect(told()).toBe(2)
      expect(edits().annotDeletes).toEqual([])
      typeInto('pdf-annot-thread-text', 'An answer')
      click('pdf-annot-thread-submit')
      expect(edits().noteEdits).toEqual([])
      expect(edits().drawings.map((d) => d.input)).toMatchObject([
        { kind: 'note', contents: 'An answer' },
      ])
    }, 60_000)

  it('deletes a thread only when nothing in it is locked', async () => {
    const started = await openEditor([
      note(4, 300, 'Root'),
      note(132, 300, 'Locked', 0),
      note(4, 300, 'Free', 0),
    ])
    const { edits, told } = started
    const [root, , free] = await openThread(started)
    click(`pdf-annot-delete-${root}`)
    expect(edits().annotDeletes).toEqual([])
    expect(told()).toBe(1)
    // the thread is still open, and a comment with nothing locked under it goes
    click(`pdf-annot-delete-${free}`)
    expect(edits().annotDeletes).toHaveLength(1)
    expect(told()).toBe(1)
  }, 60_000)
})

describe('the annotation list', () => {
  async function deleteEveryRow(F: number) {
    const started = await openEditor([
      markup(F),
      note(F, 300, 'Note'),
      box(F, 200, 'Box'),
      box(4, 100, 'Plain'),
    ])
    click('editor-more-btn')
    click('editor-more-pdfAnnotList')
    await until(() => all('pdf-annot-list-row').length === 4, 'the list')
    for (const el of all('pdf-annot-list-delete')) act(() => el.click())
    return started
  }

  for (const F of LOCKED_FLAGS)
    it(`refuses the locked rows and deletes the other (/F ${F})`, async () => {
      const { edits, told } = await deleteEveryRow(F)
      expect(edits().annotDeletes.map((d) => d.annot)).toMatchObject([{ contents: 'Plain' }])
      expect(told()).toBe(3)
      expect(all('pdf-annot-list-row')).toHaveLength(3)
    }, 60_000)

  it('deletes every row of the control', async () => {
    const { edits, told } = await deleteEveryRow(4)
    expect(edits().annotDeletes).toHaveLength(4)
    expect(told()).toBe(0)
  }, 60_000)
})

describe('removing a margin', () => {
  function openMarginSheet() {
    click('editor-more-btn')
    click('editor-more-pdfEdit-pages')
    click('pdf-pages-margin')
  }
  /** Asks for the removal of the page's saved 200 pt margin. */
  async function remove(marks: readonly Mark[]) {
    const started = await openEditor(marks, 200)
    openMarginSheet()
    await until(() => q('pdf-ink-margin-remove'), 'the removal')
    click('pdf-ink-margin-remove')
    return started
  }

  for (const F of LOCKED_FLAGS) {
    it(`is refused while locked marks lie in the margin (/F ${F})`, async () => {
      const { edits, toasts } = await remove([
        ink(F, 300, [450, 550]),
        { ...box(F, 200, 'Box'), Rect: [450, 200, 550, 230] },
        { ...note(F, 100, 'Note'), Rect: [450, 100, 470, 118] },
        { Subtype: 'Stamp', Rect: [450, 40, 550, 80], F },
        ink(4, 350, [450, 550]),
      ])
      await until(() => toasts.length > 0, 'the answer')
      const list = ko('pdfInkPagesCountLocked', { n: 4 })
      expect(toasts).toEqual([ko('pdfInkPagesRemoveBlocked', { list })])
      expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
      expect(edits().margins?.size ?? 0).toBe(0)
      expect(edits().annotDeletes).toEqual([])
    }, 60_000)

    it(`keeps a locked mark across the edge whole (/F ${F})`, async () => {
      const crossing = {
        ...ink(F, 300),
        Rect: [298, 248, 552, 302],
        // the second stroke lies in the margin alone
        InkList: [
          [300, 300, 500, 300],
          [450, 250, 550, 250],
        ],
      }
      const across = { ...box(F, 200, 'Box'), Rect: [350, 200, 470, 230] }
      const { edits, save } = await remove([crossing, across, ink(4, 350, [450, 550])])
      // only the plain stroke is asked about
      await until(() => q('pdf-ink-margin-remove-dialog'), 'the question')
      expect(q('pdf-ink-margin-remove-message')!.textContent).toBe(
        ko('pdfInkPagesRemoveAsk', { list: ko('pdfInkPagesCountPen', { n: 1 }) }),
      )
      click('pdf-ink-margin-remove-confirm')
      expect(edits().annotDeletes).toHaveLength(1)
      expect(edits().drawings).toEqual([])
      expect(await save()).toEqual([`Ink ${F}`, `FreeText ${F}`])
    }, 60_000)
  }

  it('an unsaved margin changed for another leaves locked marks alone', async () => {
    const { edits, toasts } = await openEditor([ink(132, 300)])
    openMarginSheet()
    await settle()
    click('pdf-ink-margin-apply')
    expect(edits().margins?.get(0)).toMatchObject({ side: 'right' })
    openMarginSheet()
    click('pdf-ink-margin-side-bottom')
    click('pdf-ink-margin-apply')
    expect(edits().margins?.get(0)).toMatchObject({ side: 'bottom' })
    expect(edits().annotDeletes).toEqual([])
    expect(toasts).toEqual([])
  }, 60_000)
})

describe('the AI tools', () => {
  const ctx: EditorAiContext = {
    getMode: () => 'edit',
    getCapabilities: () => ({
      writable: true,
      encrypted: false,
      distribution: false,
      isUntitled: false,
    }),
    switchToEdit: () => {},
    setUndo: () => {},
    getLang: () => 'ko',
  }

  for (const F of LOCKED_FLAGS)
    it(`leave locked marks and are told so (/F ${F})`, async () => {
      const started = await start(
        await pdfWith([
          markup(F),
          markup(4, 'Underline'),
          note(F, 300, 'Locked'),
          note(4, 200, 'Root'),
          note(F, 200, 'Reply', 3),
        ]),
      )
      const { doc, edits } = started
      const keys = await started.keys()
      const run = await doc.createAiRun!(ctx)
      let seq = 0
      const exec = (name: string, input: Record<string, unknown>) =>
        run!.skill.executeTool({ id: `c${++seq}`, name, input: { page: 1, ...input } })

      const some = await exec('delete_markup', {})
      expect(some.isError).toBeFalsy()
      expect(some.output).toContain(keys[0]!)
      expect(some.output).toContain('locked')
      expect(edits().annotDeletes.map((d) => d.annot.type)).toEqual(['underline'])
      for (const [name, input] of [
        ['delete_markup', { markup_ids: [keys[0]] }],
        ['edit_note', { note_id: keys[2], text: 'Changed' }],
        ['delete_note', { note_id: keys[2] }],
        ['delete_note', { note_id: keys[3] }],
      ] as const) {
        const result = await exec(name, input)
        expect(result.isError, name).toBe(true)
        expect(result.output, name).toContain('locked')
      }
      expect(edits().annotDeletes).toHaveLength(1)
      expect(edits().noteEdits).toEqual([])
      const answer = await exec('reply_note', { note_id: keys[2], text: 'Answer' })
      expect(answer.isError).toBeFalsy()
      expect(edits().drawings).toHaveLength(1)
    }, 60_000)
})
