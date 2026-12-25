/**
 * Marks locked in the file (/F ReadOnly, Locked or LockedContents) stay as they are: the readers
 * tell them, the edit ops refuse them, and the tools leave them out and say so. Real files with
 * three of each kind: Print + Locked, Print + ReadOnly, and a plain one that is edited as usual.
 */
import { act } from 'react'
import { initInkEngine } from '@genoffice/ink-engine'
import { PDFDocument, PDFName, PDFString, type PDFRef } from 'pdf-lib'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyAnnotDeletesWithRewrites } from '../src/main/annot-delete'
import { readEditableAnnots } from '../src/main/read-editable-annots'
import type { PdfAiDeps } from '../src/renderer/ai/tools'
import { executePdfTool } from '../src/renderer/ai/tools'
import { scanPageAnnots } from '../src/renderer/annot-panel/scan'
import { loadSavedAnnots } from '../src/renderer/annotation-catalog'
import type * as annotations from '../src/renderer/annotations'
import { planEditOps, type OpContext } from '../src/renderer/edit-ops'
import { planErase, savedDrawnOf } from '../src/renderer/ink/ink-erase'
import { editTextBoxOps, moveTextBoxOps, textBoxesOnPage } from '../src/renderer/ink/ink-textbox'
import { buildNoteThreads, threadHasLocked } from '../src/renderer/note-threads'
import type { SavedEditableAnnot } from '../src/shared/saved-annots'
import { openPdfApp, type PdfApp } from './helpers/pdf-app'

const seen = vi.hoisted(() => ({
  ai: null as PdfAiDeps | null,
  selected: null as Map<number, number[][]> | null,
}))
vi.mock('../src/renderer/ai/AiPanel', () => ({
  AiPanel: (props: { api: PdfAiDeps }) => {
    seen.ai = props.api
    return null
  },
}))
// jsdom lays no text out: the quads of the selection are given by the test
vi.mock('../src/renderer/annotations', async (importOriginal) => ({
  ...(await importOriginal<typeof annotations>()),
  selectionQuadsByPage: () => seen.selected,
}))

vi.setConfig({ testTimeout: 60_000 })
beforeAll(async () => {
  await initInkEngine()
  await import('../src/renderer/App')
}, 120_000)

const FLAGS = [132, 68, 4] as const
/** Top of the row of the annotations with `flags` */
const top = (flags: number) => 700 - FLAGS.indexOf(flags as 132) * 60

/** Object numbers of a kind, by flags */
type Numbers = Record<number, number>
interface Sample {
  bytes: Uint8Array
  ink: Numbers
  square: Numbers
  box: Numbers
  highlight: Numbers
  /** Highlights with a comment */
  comment: Numbers
  note: Numbers
  /** A reply (locked) to an unlocked note */
  thread: { root: number; reply: number }
}

const quadOf = (x0: number, y1: number, x1: number, y0: number) => [x0, y1, x1, y1, x0, y0, x1, y0]

async function sample(): Promise<Sample> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const refs: PDFRef[] = []
  const add = (dict: Record<string, unknown>): number => {
    const ref = doc.context.register(doc.context.obj({ Type: 'Annot', ...dict } as never))
    refs.push(ref)
    return ref.objectNumber
  }
  const each = (make: (f: number, y: number) => Record<string, unknown>): Numbers =>
    Object.fromEntries(FLAGS.map((F) => [F, add({ F, ...make(F, top(F)) })]))
  const C = [1, 0, 0]
  const text = (s: string) => PDFString.of(s)
  const out = {
    ink: each((_f, y) => ({
      Subtype: 'Ink',
      Rect: [48, y - 2, 152, y + 2],
      InkList: [[50, y, 100, y, 150, y]],
      BS: { W: 2 },
      C,
    })),
    square: each((_f, y) => ({
      Subtype: 'Square',
      Rect: [180, y - 20, 220, y],
      BS: { W: 2 },
      C,
    })),
    box: each((f, y) => ({
      Subtype: 'FreeText',
      Rect: [240, y - 20, 300, y],
      Contents: text(`box ${f}`),
      DA: text('0 0 0 rg /Helv 12 Tf'),
    })),
    highlight: each((_f, y) => ({
      Subtype: 'Highlight',
      Rect: [320, y - 12, 380, y],
      QuadPoints: quadOf(320, y, 380, y - 12),
      C: [1, 1, 0],
    })),
    comment: each((f, y) => ({
      Subtype: 'Highlight',
      Rect: [400, y - 12, 460, y],
      QuadPoints: quadOf(400, y, 460, y - 12),
      Contents: text(`comment ${f}`),
      C: [1, 1, 0],
    })),
    note: each((f, y) => ({
      Subtype: 'Text',
      Rect: [480, y - 20, 500, y],
      Contents: text(`note ${f}`),
      C,
    })),
  }
  const root = add({ Subtype: 'Text', F: 4, Rect: [540, 400, 560, 420], Contents: text('root') })
  const reply = add({
    Subtype: 'Text',
    F: 132,
    Rect: [540, 400, 560, 420],
    Contents: text('locked reply'),
    IRT: refs.at(-1)!,
  })
  page.node.set(PDFName.of('Annots'), doc.context.obj(refs))
  return { bytes: await doc.save({ useObjectStreams: false }), ...out, thread: { root, reply } }
}

async function pdfjsDoc(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const g = globalThis as Record<string, unknown>
  g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return (await getDocument({ data: bytes.slice() }).promise) as unknown as PDFDocumentProxy
}

const lockedNumbers = (list: readonly { objNum: number; locked?: true }[]) =>
  list.filter((a) => a.locked).map((a) => a.objNum)
const locks = (n: Numbers) => [n[132]!, n[68]!]

const ctx: OpContext = {
  readOnly: false,
  pageCount: 1,
  deleted: new Set(),
  claimedImages: new Set(),
}
let ids = 0
const refusal = (op: string, annot: object, more: object = {}, context = ctx) =>
  planEditOps([{ op, annot, ...more }], context, () => `n${ids++}`).failures[0]?.error

const drawn = async (s: Sample) => (await readEditableAnnots(s.bytes, [0]))[0]!.annots
const numbered = <T extends { objNum: number }>(list: readonly T[], n: number) =>
  list.find((a) => a.objNum === n)!

describe('the readers', () => {
  it('tell a locked pen stroke, shape and text box', async () => {
    const s = await sample()
    const read = await drawn(s)
    expect(read).toHaveLength(9)
    expect(lockedNumbers(read)).toEqual([...locks(s.ink), ...locks(s.square), ...locks(s.box)])
  })

  it('tell a locked highlight, note and reply, and the panel’s records', async () => {
    const s = await sample()
    const doc = await pdfjsDoc(s.bytes)
    const { markups, notes } = await loadSavedAnnots(doc, 0)
    expect(lockedNumbers(markups)).toEqual([...locks(s.highlight), ...locks(s.comment)])
    expect(lockedNumbers(notes)).toEqual([...locks(s.comment), ...locks(s.note), s.thread.reply])
    const scan = await scanPageAnnots(doc, 0)
    expect(lockedNumbers(scan.markups)).toEqual([...locks(s.highlight), ...locks(s.comment)])
    expect(lockedNumbers(scan.others)).toEqual([
      ...locks(s.ink),
      ...locks(s.square),
      ...locks(s.box),
    ])
  })
})

describe('the edit ops', () => {
  it('refuse every change to a locked annotation, and take the plain one', async () => {
    const s = await sample()
    const read = await drawn(s)
    const { markups, notes } = await loadSavedAnnots(await pdfjsDoc(s.bytes), 0)
    for (const f of FLAGS) {
      const expected = f === 4 ? undefined : expect.stringContaining('locked')
      for (const n of [s.ink, s.square, s.box]) {
        const annot = savedDrawnOf(numbered(read, n[f]!))
        const moved = {
          ...ctx,
          savedAnnotsInUse: new Map([[`${annot.objNum}:${annot.type}`, 'move' as const]]),
        }
        expect(refusal('deleteSavedAnnot', annot)).toEqual(expected)
        expect(refusal('rewriteSavedAnnot', annot, { drawings: [] })).toEqual(expected)
        expect(refusal('moveSavedAnnot', annot, { dx: 5, dy: 5 })).toEqual(expected)
        expect(refusal('clearSavedAnnotMove', annot, {}, moved)).toEqual(expected)
      }
      expect(refusal('deleteSavedAnnot', numbered(markups, s.highlight[f]!))).toEqual(expected)
      expect(refusal('deleteSavedAnnot', numbered(notes, s.note[f]!))).toEqual(expected)
      expect(refusal('editSavedNote', numbered(notes, s.note[f]!), { contents: 'x' })).toEqual(
        expected,
      )
    }
  })
})

describe('the eraser’s plan', () => {
  const planOver = async (s: Sample, x: number, memo: string[] = []) => {
    const { markups } = await loadSavedAnnots(await pdfjsDoc(s.bytes), 0)
    return planErase(
      {
        pageIndex: 0,
        drawings: [],
        markups: [],
        savedAnnots: await drawn(s),
        savedMarkups: markups,
        inUse: new Set(),
        deletedObjNums: new Set(),
        memo: new Set(memo),
      },
      [x, 720, 4, x, 560, 4],
    )
  }
  const gone = (ops: readonly { op: string; [k: string]: unknown }[]) =>
    ops.map((o) => (o.annot as { objNum: number }).objNum)

  it('passes over locked strokes, shapes and highlights and takes the rest', async () => {
    const s = await sample()
    for (const [x, n] of [
      [100, s.ink],
      [180, s.square],
      [350, s.highlight],
    ] as const) {
      const plan = await planOver(s, x)
      expect(gone(plan.ops)).toEqual([n[4]])
      expect(plan.skippedLocked).toBe(true)
    }
  })

  it('says nothing about locks where there is none, and calls a locked memo highlight locked', async () => {
    const s = await sample()
    expect((await planOver(s, 20)).skippedLocked).toBe(false)
    const plan = await planOver(
      s,
      430,
      FLAGS.map((f) => `s:${s.comment[f]}`),
    )
    expect(plan).toMatchObject({ ops: [], skippedLocked: true, skippedMemo: true })
  })
})

describe('text boxes', () => {
  it('locked ones are neither edited, emptied nor moved', async () => {
    const s = await sample()
    const items = textBoxesOnPage({
      pageIndex: 0,
      drawings: [],
      savedAnnots: await drawn(s),
      annotDeletes: [],
      annotMoves: [],
    })
    for (const f of FLAGS) {
      const item = items.find((b) => b.key === `S${s.box[f]}`)!
      const edits = ['new', ''].map((text) => editTextBoxOps(item, { ...item, text }))
      if (f === 4) {
        expect(edits.map((e) => e.ops[0]!.op)).toEqual(['rewriteSavedAnnot', 'deleteSavedAnnot'])
        expect(moveTextBoxOps(item, 5, 5)).toHaveLength(1)
        continue
      }
      for (const e of edits) expect(e).toMatchObject({ ops: [], refused: 'locked' })
      expect(moveTextBoxOps(item, 5, 5)).toEqual([])
    }
  })
})

describe('a delete whose object number is out of date', () => {
  it('finds the highlight painted over a locked one, never the locked one', async () => {
    const s = await sample()
    const doc = await PDFDocument.load(s.bytes)
    const locked = doc.context.lookup(
      doc.context.enumerateIndirectObjects().find(([r]) => r.objectNumber === s.highlight[132])![0],
    ) as { clone(ctx: unknown): never }
    const twin = locked.clone(doc.context) as { set(k: PDFName, v: unknown): void }
    twin.set(PDFName.of('F'), doc.context.obj(4))
    const annots = doc.getPage(0).node.Annots()!
    annots.push(doc.context.register(twin as never))
    const before = await doc.save({ useObjectStreams: false })
    const y = top(132)
    const { bytes } = await applyAnnotDeletesWithRewrites(before, [
      { pageIndex: 0, objNum: 9999, subtype: 'highlight', rect: [320, y - 12, 380, y] },
    ])
    const { markups } = await loadSavedAnnots(await pdfjsDoc(bytes), 0)
    const there = markups.filter((m) => m.rect[0] === 320 && m.rect[3] === y)
    expect(there.map((m) => m.locked)).toEqual([true])
  })
})

describe('the AI’s tools', () => {
  const run = (deps: Partial<PdfAiDeps>, name: string, input: object) =>
    executePdfTool(
      {
        readOnly: () => false,
        isDeleted: () => false,
        pageCount: () => 1,
        gotoPage: () => true,
        searchIndex: () => null,
        ...deps,
      } as PdfAiDeps,
      { id: 'c', name, input } as never,
    )

  it('are told which marks are locked, and change only the others', async () => {
    const s = await sample()
    const { markups, notes } = await loadSavedAnnots(await pdfjsDoc(s.bytes), 0)
    const threads = buildNoteThreads(notes, [])
    const deps = {
      annotationsOn: async () => ({
        threads,
        markups: markups.map((m) => ({
          key: `S${m.objNum}`,
          type: m.type,
          quads: m.quads,
          saved: true,
          ...(m.locked ? { locked: true as const } : {}),
        })),
      }),
      findNoteRoot: async (_p: number, key: string) => threads.find((r) => r.key === key) ?? null,
      deleteMarkups: vi.fn(async () => {}),
      deleteNoteThread: vi.fn(),
      editNote: vi.fn(),
      replyToThread: vi.fn(),
    }
    const { highlight, note, comment, thread } = s
    const list = (await run(deps, 'read_annotations', {})).output
    expect(list).toContain(`Markup S${highlight[132]}: highlight (locked)`)
    expect(list).toContain(`Note S${note[68]} (locked)`)
    expect(list).toMatch(new RegExp(`Markup S${highlight[4]}: highlight$`, 'm'))

    const one = await run(deps, 'delete_markup', { page: 1, markup_ids: [`S${highlight[132]}`] })
    expect(one).toMatchObject({ isError: true })
    expect(one.output).toMatch(/locked/)
    expect(deps.deleteMarkups).not.toHaveBeenCalled()

    const all = await run(deps, 'delete_markup', { page: 1 })
    expect(deps.deleteMarkups).toHaveBeenCalledExactlyOnceWith(0, [
      `S${highlight[4]}`,
      `S${comment[4]}`,
    ])
    expect(all.output).toContain('Removed 2 highlight')
    expect(all.output).toContain(`S${highlight[132]}, S${highlight[68]}`)
    expect(all.output).toContain('locked')

    for (const [name, id] of [
      ['edit_note', note[132]],
      ['delete_note', note[68]],
      ['delete_note', thread.root],
    ] as const) {
      const r = await run(deps, name, { page: 1, note_id: `S${id}`, text: 'x' })
      expect(r).toMatchObject({ isError: true })
      expect(r.output).toContain('locked')
    }
    expect(deps.editNote).not.toHaveBeenCalled()
    expect(deps.deleteNoteThread).not.toHaveBeenCalled()

    const reply = await run(deps, 'reply_note', { page: 1, note_id: `S${note[132]}`, text: 'ok' })
    expect(reply.isError).toBeUndefined()
    await run(deps, 'edit_note', { page: 1, note_id: `S${note[4]}`, text: 'x' })
    await run(deps, 'delete_note', { page: 1, note_id: `S${note[4]}` })
    expect(deps.editNote).toHaveBeenCalledOnce()
    expect(deps.deleteNoteThread).toHaveBeenCalledOnce()
    expect(threads.filter(threadHasLocked)).toHaveLength(5)
  })
})

describe('in the editor', () => {
  let app: PdfApp
  let s: Sample
  const NOTICE = 'This mark is locked and cannot be changed.'
  afterEach(() => {
    app?.close()
    seen.selected = null
    localStorage.clear()
  })
  const open = async () => {
    s = await sample()
    app = await openPdfApp(s.bytes)
    await app.until(() => document.querySelectorAll('.pdf-ink-text-hit').length === 3, 'the boxes')
    await app.until(() => document.querySelectorAll('.pdf-note-pin').length >= 4, 'the notes')
  }
  const layer = () => document.querySelector('svg.pdf-ink-layer')!
  const zoom = () => Number(layer().getAttribute('width')) / 600
  const fire = (target: Element, type: string, x: number, y: number) => {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x * zoom(),
      clientY: (800 - y) * zoom(),
    })
    Object.defineProperty(e, 'pointerType', { value: 'mouse' })
    Object.defineProperty(e, 'pointerId', { value: 1 })
    act(() => void target.dispatchEvent(e))
  }
  const button = (label: string) =>
    [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label),
    )!
  const arm = (tool: string) => {
    act(() => button('Annotate').click())
    act(() => button(tool).click())
  }
  const notice = () => document.querySelector('.pdf-toast-notice span')?.textContent ?? null
  const dismiss = () =>
    act(() => document.querySelector<HTMLButtonElement>('.pdf-toast-notice button')?.click())
  const press = (k: string) =>
    act(
      () =>
        void document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
        ),
    )
  const popup = () => document.querySelector('.pdf-del-popup')
  const save = async () => {
    act(() => button('Save').click())
    await app.until(() => app.saves.length > 0, 'the save')
    await app.until(() => document.querySelector('.tb-save-ok'), 'the saved badge')
  }
  const left = async (kind: SavedEditableAnnot['type']) =>
    (await readEditableAnnots(app.bytes(), [0]))[0]!.annots
      .filter((a) => a.type === kind)
      .map((a) => a.objNum)

  it('the eraser takes only the plain stroke, tells it once, and the file keeps the locked ones', async () => {
    await open()
    arm('Eraser')
    fire(layer(), 'pointerdown', 100, top(132))
    expect(notice()).toBe(NOTICE)
    dismiss()
    fire(layer(), 'pointermove', 100, top(68))
    expect(notice()).toBeNull()
    fire(layer(), 'pointermove', 100, top(4))
    fire(layer(), 'pointerup', 100, top(4))
    await save()
    expect(app.saves[0]!.annotDeletes!.map((d) => d.objNum)).toEqual([s.ink[4]])
    expect(await left('ink')).toEqual(locks(s.ink))
  })

  it('the text box tool opens the plain box; a locked one gives the notice and no new box', async () => {
    await open()
    arm('Annotation text box')
    for (const f of [132, 68]) {
      fire(layer(), 'pointerdown', 270, top(f) - 10)
      expect(notice()).toBe(NOTICE)
      dismiss()
      expect(document.querySelector('.pdf-ink-textarea')).toBeNull()
    }
    fire(layer(), 'pointerdown', 270, top(4) - 10)
    await app.until(() => document.querySelector('.pdf-ink-textarea'), 'the plain box')
    expect(notice()).toBeNull()
  })

  it('a locked box and stroke can be picked, but not dragged, widened, edited or deleted', async () => {
    await open()
    const hit = (i: number) => document.querySelectorAll('.pdf-ink-text-hit')[i]!
    fire(hit(0), 'pointerdown', 270, top(132) - 10)
    fire(layer(), 'pointermove', 300, top(132) - 40)
    fire(layer(), 'pointerup', 300, top(132) - 40)
    expect(app.dirty()).toBe(false)
    expect(popup()!.textContent).toBe(NOTICE)
    expect(popup()!.querySelector('button')).toBeNull()
    expect(document.querySelector('.pdf-ink-text-handle')).toBeNull()
    press('Delete')
    expect(notice()).toBe(NOTICE)
    dismiss()
    // the strokes come before the shapes among the targets
    fire(document.querySelector('g.pdf-ink-hit')!, 'pointerdown', 100, top(132))
    expect(popup()!.textContent).toBe(NOTICE)
    press('Delete')
    expect(notice()).toBe(NOTICE)
    expect(app.dirty()).toBe(false)

    fire(hit(2), 'pointerdown', 270, top(4) - 10)
    fire(layer(), 'pointerup', 270, top(4) - 10)
    expect(document.querySelector('.pdf-ink-text-handle')).not.toBeNull()
    press('Delete')
    expect(app.dirty()).toBe(true)
  })

  it('a locked highlight offers no colour and no delete', async () => {
    await open()
    const page = await app.until(() => document.querySelector('.pdf-page-content'), 'the page')
    for (const f of FLAGS) {
      fire(page!, 'contextmenu', 350, top(f) - 6)
      const menu = document.querySelector('.pdf-markup-menu')!
      expect(menu.querySelectorAll('button').length > 0).toBe(f === 4)
      expect(menu.textContent!.includes(NOTICE)).toBe(f !== 4)
      press('Escape')
      fire(page!, 'click', 350, top(f) - 6)
      expect(popup()!.textContent === NOTICE).toBe(f !== 4)
      press('Delete')
      expect(app.dirty()).toBe(f === 4)
    }
  })

  it('painting over a locked highlight adds a new one and leaves it', async () => {
    await open()
    const canvas = document.querySelector('.pdf-page-content')!
    const real = window.getSelection
    window.getSelection = () =>
      ({
        isCollapsed: false,
        rangeCount: 1,
        toString: () => 'words',
        removeAllRanges() {},
        getRangeAt: () => ({
          commonAncestorContainer: canvas,
          getBoundingClientRect: () => new DOMRect(10, 10, 50, 10),
        }),
      }) as never
    try {
      seen.selected = new Map([[0, [quadOf(320, top(132), 380, top(132) - 12)]]])
      fire(canvas, 'mouseup', 380, top(132))
      const pens = await app.until(() => {
        const found = document.querySelectorAll<HTMLButtonElement>('.pdf-sel-pen')
        return found.length > 0 ? found : null
      }, 'the pens')
      expect(pens![0]!.getAttribute('aria-pressed')).toBe('false')
      act(() => pens![0]!.click())
    } finally {
      window.getSelection = real
    }
    await save()
    const [request] = app.saves
    expect(request!.annotDeletes ?? []).toEqual([])
    expect(request!.markups).toHaveLength(1)
    const { markups } = await loadSavedAnnots(await pdfjsDoc(app.bytes()), 0)
    const there = markups.filter((m) => m.rect[3] === top(132) && m.rect[0] === 320)
    expect(there.map((m) => m.locked)).toEqual([true, undefined])
  })

  it('a locked note opens and takes a reply; its edit and delete are refused', async () => {
    await open()
    const pins = document.querySelectorAll('.pdf-note-pin')
    const card = () => document.querySelector('.pdf-note-card-active')
    const openNote = async (text: string) => {
      for (const pin of pins) {
        if (card()?.textContent?.includes(text)) break
        act(() => void pin.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      }
      if (!card()?.textContent?.includes(text)) {
        const other = [...document.querySelectorAll<HTMLElement>('.pdf-note-card')].find((c) =>
          c.textContent?.includes(text),
        )
        act(() => other!.click())
      }
      await app.until(() => card()?.textContent?.includes(text), text)
    }
    const click = (selector: string) =>
      act(() => card()!.querySelector<HTMLButtonElement>(selector)!.click())
    await openNote('note 132')
    for (const selector of ['.pdf-note-comment-edit', '.pdf-note-comment-del']) {
      click(selector)
      expect(notice()).toBe(NOTICE)
      dismiss()
    }
    expect(document.querySelector('.pdf-note-edit-box')).toBeNull()
    // the locked reply goes nowhere, so neither does the thread around it
    await openNote('locked reply')
    click('.pdf-note-comment-del')
    expect(notice()).toBe(NOTICE)
    dismiss()
    expect(app.dirty()).toBe(false)

    await openNote('note 132')
    const reply = card()!.querySelector<HTMLTextAreaElement>('.pdf-note-reply-box textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        reply,
        'an answer',
      )
      reply.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click('.pdf-note-reply-send')
    expect(app.dirty()).toBe(true)
    await save()
    const { notes } = await loadSavedAnnots(await pdfjsDoc(app.bytes()), 0)
    const target = notes.find((n) => n.contents === 'note 132')!
    expect(target.locked).toBe(true)
    expect(notes.find((n) => n.contents === 'an answer')!.inReplyTo).toBe(target.objNum)
  })

  it('what the AI asks for leaves the locked marks out of the batch', async () => {
    await open()
    const all = (await seen.ai!.annotationsOn(0)).markups
    expect(all.filter((m) => m.locked)).toHaveLength(4)
    await act(() =>
      seen.ai!.deleteMarkups(
        0,
        all.map((m) => m.key),
      ),
    )
    await save()
    expect(app.saves[0]!.annotDeletes!.map((d) => d.objNum)).toEqual([s.highlight[4], s.comment[4]])
  })
})
