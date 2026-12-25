// What the page previews of the PDF editor show: the page as it is on screen now, unsaved work
// included, drawn again only for the pages that changed (the recording canvases and renders of
// helpers/pdfPagePanel.tsx).
import { act } from 'react'
import { PDFName } from 'pdf-lib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { notePaperLines } from '../../pdf/src/shared/note-paper-lines'
import type { PdfEditSession } from '../src/renderer/editors/pdf/edit'
import {
  allDrawn,
  cell,
  cellPages,
  cells,
  click,
  currentCell,
  drawn,
  ko,
  mount,
  open,
  openPanel,
  ops,
  painted,
  panel,
  pdf,
  penOn,
  pointer,
  q,
  rest,
  ROW_H,
  scrollTo,
  setUp,
  setUpOnce,
  stroke,
  tearDown,
  tearDownOnce,
  thumbs,
  until,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(setUp)
afterEach(tearDown)

const run = (edit: PdfEditSession, list: unknown[]) =>
  act(() => {
    expect(edit.services.dispatch(list as never).failures).toEqual([])
  })
const ink = (pageIndex: number, over: object = {}) => ({
  op: 'addDrawing',
  drawing: {
    kind: 'ink',
    pageIndex,
    color: [1, 0, 0],
    width: 2,
    paths: [[50, 300, 200, 300]],
    ...over,
  },
})

describe('what the previews show', () => {
  it('shows a new stroke, and draws again only the page that changed', async () => {
    const { doc, edit } = await open(await pdf(4))
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    expect(
      thumbs()
        .map((r) => r.page)
        .sort(),
    ).toEqual([0, 1, 2, 3])

    drawn.renders = []
    stroke(penOn(0), [
      [40, 60],
      [90, 80],
      [140, 55],
    ])
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    await until(() => ops(0, 'drawImage').length > 0, 'the stroke is on the preview')
    // over the page's own bitmap, without PDF.js
    expect(ops(0, 'stroke').length + ops(0, 'fill').length).toBeGreaterThan(0)
    expect(thumbs()).toEqual([])
    expect(painted(1)).toEqual([])

    // the next one is painted alone, on what is there
    const strokes = () => ops(0, 'stroke').length + ops(0, 'fill').length
    const one = strokes()
    stroke(penOn(0), [
      [40, 160],
      [90, 180],
      [140, 155],
    ])
    await until(() => strokes() > one, 'the second stroke is on the preview')
    expect(strokes()).toBe(2 * one)
    expect(ops(0, 'drawImage')).toHaveLength(1)
    act(() => void edit.services.undo())
    await until(() => ops(0, 'drawImage').length > 1, 'one stroke less is painted anew')

    // undone: the plain bitmap again
    act(() => void edit.services.undo())
    await until(() => ops(0, 'drawImage').length === 0, 'the stroke is off the preview')
    expect(thumbs()).toEqual([])
  }, 60_000)

  it('paints every kind of unsaved work in its place', async () => {
    const { doc, edit } = await open(await pdf(2))
    vi.stubGlobal(
      'Image',
      class extends EventTarget {
        complete = true
        naturalWidth = 10
        src = ''
      },
    )
    mount(doc, { mode: 'edit' })
    await openPanel()
    run(edit, [
      {
        op: 'addMarkup',
        markup: {
          pageIndex: 1,
          type: 'highlight',
          color: [1, 1, 0],
          quads: [[40, 414, 120, 414, 40, 398, 120, 398]],
        },
      },
      ink(1, { tool: 'highlighter', color: [0, 1, 0], width: 12 }),
      {
        op: 'addDrawing',
        drawing: {
          kind: 'rect',
          pageIndex: 1,
          color: [0, 0, 1],
          width: 2,
          rect: [50, 200, 100, 250],
        },
      },
      {
        op: 'addDrawing',
        drawing: {
          kind: 'freetext',
          pageIndex: 1,
          rect: [60, 120, 260, 150],
          text: 'Typed box',
          fontSize: 14,
          color: [1, 0, 0],
          bold: false,
          font: 'arial',
        },
      },
      {
        op: 'addDrawing',
        drawing: {
          kind: 'note',
          pageIndex: 1,
          color: [1, 0.5, 0],
          at: [300, 450],
          contents: 'memo',
        },
      },
      {
        op: 'addDrawing',
        drawing: { kind: 'image', pageIndex: 1, image: 'c2ln', rect: [200, 40, 300, 80] },
      },
    ])
    await until(() => ops(1, 'fillText').length > 0, 'the work is on the preview')
    const fills = ops(1, 'fillRect')
    expect(fills.find((c) => c.fill === 'rgb(255, 255, 0)')!.blend).toBe('multiply')
    expect(fills.some((c) => c.fill === 'rgb(255, 128, 0)')).toBe(true)
    expect(ops(1, 'stroke').map((c) => c.stroke)).toEqual(['rgb(0, 255, 0)', 'rgb(0, 0, 255)'])
    expect(ops(1, 'fillText').map((c) => [c.args[0], c.fill])).toEqual([['Typed box', '#ff0000']])
    // the signature, where it lies on the 400 × 500 page
    const [, signature] = ops(1, 'drawImage')
    const [, x, y, w] = signature!.args as [unknown, number, number, number]
    const { width } = thumbs().find((r) => r.page === 1)!
    expect(x / width).toBeCloseTo(200 / 400, 5)
    expect(w / width).toBeCloseTo(100 / 400, 5)
    expect(y / width).toBeCloseTo((500 - 80) / 400, 5)
    // the other page has none of it
    expect(painted(0)).toEqual([])
  }, 60_000)

  it('shows what is being typed into an open text box, once the typing rests', async () => {
    const { doc, edit } = await open(await pdf(2))
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    click(q('pdf-tool-textbox')!.closest('button'))
    const at = { pointerType: 'touch', pointerId: 5, clientX: 80, clientY: 700 }
    pointer(q('pdf-text-catcher-0')!, 'pointerdown', at)
    pointer(q('pdf-text-catcher-0')!, 'pointerup', at)
    await until(() => q('pdf-text-draft') !== null, 'the box is open')
    const input = q('pdf-text-draft') as HTMLTextAreaElement
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
          input,
          value,
        )
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    drawn.renders = []
    const texts = () => ops(0, 'fillText').map((c) => c.args[0])
    for (const value of ['t', 'ty', 'typed']) {
      type(value)
      await rest(80)
      expect(texts()).toEqual([])
    }
    await until(() => texts().length > 0, 'the text is on the preview')
    expect(texts()).toEqual(['typed'])
    // nothing is in the document yet, and PDF.js was not asked again
    expect(edit.store.getSnapshot().drawings).toEqual([])
    expect(thumbs()).toEqual([])
    expect(painted(1)).toEqual([])
  }, 60_000)

  it('shows no page under the number of another after a save that takes one out', async () => {
    const { doc, edit } = await open(await pdf(5))
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    run(edit, [{ op: 'deletePage', pageIndex: 0 }])
    await rest()
    drawn.hold = true
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    await rest()
    expect(cells().length).toBe(4)
    expect(document.querySelectorAll('.m-pdf-thumb[data-drawn]')).toHaveLength(0)
    drawn.hold = false
    act(() => drawn.waiting.splice(0).forEach((done) => done()))
    await allDrawn()
  }, 60_000)

  it('shows turned and grown pages, note pages, and pages about to go or to move', async () => {
    const { doc, edit } = await open(await pdf(3))
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    drawn.renders = []
    run(edit, [{ op: 'rotatePages', pages: [0], dir: 90 }])
    await until(() => thumbs().length === 1, 'the turned page is drawn again')
    expect(thumbs()[0]).toMatchObject({ page: 0, rotation: 90 })

    // a margin left of the page moves the file's page inside the shown one
    run(edit, [
      { op: 'setPageMargin', margin: { pageIndex: 1, side: 'right', amount: 200, edge: 'x1' } },
    ])
    await until(() => thumbs().length === 2, 'the grown page is drawn again')
    expect(thumbs()[1]!.page).toBe(1)
    expect(thumbs()[1]!.offsetX).toBeGreaterThan(0)

    run(edit, [
      { op: 'insertBlankPage', after: 0, pageIndex: 3, width: 400, height: 500, paper: 'grid' },
    ])
    await until(() => ops(3, 'stroke').length > 0, 'the note page has its paper')
    // in the viewer's place, never asked of PDF.js
    expect(cellPages()).toEqual([0, 3, 1, 2])
    expect(ops(3, 'lineTo')).toHaveLength(notePaperLines('grid', [0, 0, 400, 500], 0)!.length)
    expect(thumbs().some((r) => r.page === 3)).toBe(false)

    run(edit, [{ op: 'deletePage', pageIndex: 2 }])
    expect(cell(3)!.dataset.hidden).toBe('true')
    expect(cell(3)!.getAttribute('aria-label')).toBe(`4쪽, ${ko('pdfPagesDeletedLabel')}`)
    act(() => void edit.services.undo())
    run(edit, [{ op: 'setPageOrder', order: [2, 0, 3, 1] }])
    expect(cellPages()).toEqual([0, 3, 1, 2])
    expect(cell(3)!.textContent).toContain(ko('pdfPagesMovedLabel', { n: 1 }))
    // the panel holds the cells and nothing that changes the document
    expect(panel()!.querySelectorAll('button')).toHaveLength(cells().length)
  }, 60_000)

  it('leaves out what is erased and shows a moved mark at its new place', async () => {
    const bytes = await pdf(2, (d) => {
      const saved = (y: number) =>
        d.context.register(
          d.context.obj({
            Type: 'Annot',
            Subtype: 'Ink',
            Rect: [60, y - 5, 300, y + 5],
            InkList: [[60, y, 300, y]],
            C: [1, 0, 0],
            BS: { W: 2 },
            F: 4,
          }),
        )
      d.getPage(0).node.set(PDFName.of('Annots'), d.context.obj([saved(300), saved(200)]))
    })
    const { doc, edit } = await open(bytes)
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    const page = await edit.getModel().proxy.getPage(1)
    const [first, second] = ((await page.getAnnotations()) as { id: string }[]).map((a) =>
      parseInt(a.id),
    )
    const annot = (objNum: number, y: number) => ({
      pageIndex: 0,
      objNum,
      type: 'ink',
      rect: [60, y - 5, 300, y + 5],
    })
    drawn.renders = []
    run(edit, [
      { op: 'deleteSavedAnnot', annot: annot(first!, 300) },
      { op: 'moveSavedAnnot', annot: annot(second!, 200), dx: 0, dy: 100 },
    ])
    await until(() => ops(0, 'stroke').length > 0, 'the moved stroke is painted')
    const last = thumbs().at(-1)!
    expect(last.page).toBe(0)
    expect(last.hidden).toEqual([`${first}R`, `${second}R`].sort())
    const [, y] = ops(0, 'moveTo').at(-1)!.args as [number, number]
    expect(y / last.width).toBeCloseTo((500 - 300) / 400, 2)
  }, 60_000)

  it('shows what was filled into a form', async () => {
    const { doc, edit } = await open(
      await pdf(1, (d) => {
        const name = d.getForm().createTextField('name')
        name.addToPage(d.getPage(0), { x: 40, y: 300, width: 200, height: 24 })
      }),
    )
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    run(edit, [{ op: 'setFormValue', value: { name: 'name', kind: 'text', value: 'Hana' } }])
    await until(() => ops(0, 'fillText').length > 0, 'the value is on the preview')
    expect(ops(0, 'fillText').at(-1)!.args[0]).toBe('Hana')
  }, 60_000)

  it('shows marks for redaction before they are made', async () => {
    const { doc } = await open(await pdf(1))
    mount(doc, { mode: 'edit' })
    await openPanel()
    click(q('editor-more-btn'))
    click(q('editor-more-pdfEdit-redact'))
    await rest()
    const layer = q('pdf-redact-layer-0')!
    const at = (clientX: number, clientY: number) => ({
      pointerType: 'mouse',
      pointerId: 3,
      clientX,
      clientY,
    })
    pointer(layer, 'pointerdown', at(100, 100))
    pointer(layer, 'pointermove', at(200, 160))
    pointer(layer, 'pointerup', at(200, 160))
    expect(document.querySelector('.m-pdf-redact-mark')).not.toBeNull()
    await until(() => ops(0, 'strokeRect').length > 0, 'the mark is on the preview')
  }, 60_000)

  it('keeps its place over a save and draws from the new file', async () => {
    const { doc, edit, saved } = await open(await pdf(30))
    mount(doc, { mode: 'edit' })
    await openPanel()
    click(cell(2))
    await rest()
    const list = q('pdf-page-panel')!
    scrollTo(list, ROW_H * 12)
    await rest()
    run(edit, [ink(12)])
    await until(() => ops(12, 'drawImage').length > 0, 'the stroke is on the preview')
    const old = edit.getModel()
    drawn.renders = []
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    expect(saved).toHaveLength(1)
    expect(edit.getModel()).not.toBe(old)
    await until(() => thumbs().some((r) => r.page === 12 && r.done), 'drawn from the new file')
    // the stroke is the file's own now
    await until(() => ops(12, 'drawImage').length === 0, 'nothing is painted over it')
    await rest(300)
    expect(q('pdf-page-panel')).toBe(list)
    expect(list.scrollTop).toBe(ROW_H * 12)
    expect(q('pdf-page-chip')!.textContent).toBe('3 / 30')
    expect(currentCell()).toEqual([])
  }, 60_000)
})
