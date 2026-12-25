// Draws the page previews: the page's PDF.js bitmap at preview size with the unsaved work over
// it, for the cells that are mounted, one at a time, the ones nearest the middle of the list
// first. Everything waits while a pen or a finger writes (or fingers zoom), until they have rested
// for a moment, and while the viewer draws a page of its own. A PDF.js render under way pauses then
// (`onContinue`) and goes on afterwards.
//
// A page without unsaved work is one canvas. One with some keeps its bitmap apart, so a stroke
// more or less is painted without PDF.js.
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import {
  hiddenAnnotIdsKey,
  planHiddenAnnotRender,
  withHiddenAnnots,
} from '../../../../../../../pdf/src/renderer/hidden-annots'
import type { NotePaper } from '../../../../../../../pdf/src/shared/ipc'
import {
  NOTE_PAPER_COLOR,
  NOTE_PAPER_LINE_WIDTH,
  notePaperLines,
} from '../../../../../../../pdf/src/shared/note-paper-lines'
import {
  geomDispSize,
  pdfToView,
  type PageGeom,
} from '../../../../../../../pdf/src/shared/page-geom'
import { filePageOrigin } from '../pageGrowth'
import { fingersOnPages, subscribePagePresses, writingOnPages } from '../pagePresses'
import { pagesRendering, subscribePagesRendered } from '../pageRenders'
import type { PdfPageMarks } from './pageMarks'

/** How long the pages must rest after a press before a preview is drawn. */
export const THUMB_REST_MS = 400
/** How soon to look again while something writes: its lift says so too, if it is on the pages. */
const WRITING_POLL_MS = 200
/** Preview width (CSS px) when the cell cannot be measured, and the widest one drawn. */
const GUESS_WIDTH_PX = 140
const MAX_WIDTH_PX = 240
/** Previews are drawn for a frame of an A4 page's shape (`--ds-thumb-aspect`). */
const FRAME_RATIO = 297 / 210
/** Thinnest note paper line (device px): thinner ones would vanish at this size. */
const MIN_PAPER_LINE_PX = 0.2

export interface ThumbSource {
  readonly doc: PDFDocumentProxy
  /** Pages in the file. */
  readonly pageCount: number
  /** The page as it shows now, by original index. */
  geomOf(pageIndex: number): PageGeom
  /** The paper of a page that is not in the file yet; null for a page of the file. */
  paperOf(pageIndex: number): { readonly paper: NotePaper | undefined } | null
  /** PDF.js cannot draw the page. */
  broken(pageIndex: number): boolean
  readonly annotationMode: number
  readonly hiddenAnnotIds?: ReadonlyMap<number, readonly string[]>
  /** The next save gives the pages other indices (some added, taken out or moved). */
  readonly renumbers: boolean
  readonly marks?: PdfPageMarks
  readonly penDown?: () => boolean
  /** The viewer holds this page's bitmap: PDF.js keeps what it read of it. */
  onScreen(pageIndex: number): boolean
}

export interface ThumbDrawer {
  setSource(source: ThumbSource): void
  /** Draws this page's preview into `holder` for as long as it is mounted. */
  mount(pageIndex: number, holder: HTMLElement): () => void
  /** Begins drawing; the returned function stops and frees every bitmap. */
  start(): () => void
}

interface Cell {
  readonly pageIndex: number
  readonly holder: HTMLElement
  /** The page's own bitmap, the document it is of and what it was drawn with. */
  base: HTMLCanvasElement | null
  doc: PDFDocumentProxy | null
  baseKey: string
  /** What is on screen: `base` itself, or a canvas with the marks over it. */
  shown: HTMLCanvasElement | null
  /** The marks on `shown`; null: draw them again. */
  marks: readonly unknown[] | null
  /** Size of the drawn preview, CSS px. */
  width: number
  height: number
}

/** The one PDF.js render under way. */
interface Job {
  readonly cell: Cell
  task: RenderTask | null
}

const NO_MARKS: readonly unknown[] = []
const dprOf = () => Math.min(window.devicePixelRatio || 1, 2)

const sameList = (a: readonly unknown[] | null, b: readonly unknown[]): boolean =>
  a !== null && a.length === b.length && a.every((item, i) => item === b[i])

const startsWith = (list: readonly unknown[], begin: readonly unknown[]): boolean =>
  begin.length < list.length && begin.every((item, i) => item === list[i])

function release(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return
  // iOS WebKit frees canvas memory only on GC otherwise
  canvas.width = 0
  canvas.height = 0
}

/** Everything the page's bitmap depends on, besides the document. */
function baseKeyOf(source: ThumbSource, pageIndex: number): string {
  const g = source.geomOf(pageIndex)
  const added = source.paperOf(pageIndex)
  return [
    `${g.pw}x${g.ph}@${g.rot}/${g.x0 ?? 0},${g.y0 ?? 0}`,
    added ? (added.paper ?? 'blank') : source.annotationMode,
    hiddenAnnotIdsKey(source.hiddenAnnotIds?.get(pageIndex)),
  ].join('|')
}

export function createThumbDrawer(): ThumbDrawer {
  const cells = new Set<Cell>()
  let source: ThumbSource | null = null
  let running = false
  let drawing: Job | null = null
  /** The PDF.js render that waits for the pages to rest. */
  let paused: (() => void) | null = null
  let restUntil = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  /** How long to wait before drawing: 0 now, null until something says so. */
  const holdFor = (): number | null => {
    if (pagesRendering()) return null
    if (fingersOnPages() || writingOnPages(source?.penDown)) return WRITING_POLL_MS
    return Math.max(0, restUntil - performance.now())
  }

  /** Goes on as soon as nothing holds the previews back. */
  const wake = () => {
    if (!running || timer !== null) return
    timer = setTimeout(() => {
      timer = null
      if (!running) return
      const wait = holdFor()
      if (wait === null) return
      if (wait > 0) {
        timer = setTimeout(() => {
          timer = null
          wake()
        }, wait)
        return
      }
      const go = paused
      paused = null
      if (go) go()
      else next()
    }, 0)
  }

  const stop = (cell: Cell) => {
    if (drawing?.cell !== cell) return
    drawing.task?.cancel()
    drawing = null
    paused = null
    wake()
  }

  const clear = (cell: Cell) => {
    if (cell.shown !== cell.base) release(cell.shown)
    release(cell.base)
    cell.base = null
    cell.shown = null
    cell.doc = null
    cell.marks = null
    cell.holder.replaceChildren()
    delete cell.holder.dataset.drawn
  }

  const marksOf = (cell: Cell) => source?.marks?.on(cell.pageIndex) ?? NO_MARKS
  const baseStale = (cell: Cell) =>
    cell.doc !== source!.doc || cell.baseKey !== baseKeyOf(source!, cell.pageIndex)

  /** The stale cell nearest the middle of what the list shows. */
  const pick = (): Cell | null => {
    let best: Cell | null = null
    let bestAway = Infinity
    for (const cell of cells) {
      if (!baseStale(cell) && sameList(cell.marks, marksOf(cell))) continue
      const at = cell.holder.getBoundingClientRect()
      const list = cell.holder.closest('.m-pdf-page-panel, .mobile-sheet-body')
      const view = list?.getBoundingClientRect() ?? at
      const away = Math.abs(at.top + at.height / 2 - (view.top + view.height / 2))
      if (away >= bestAway) continue
      best = cell
      bestAway = away
    }
    return best
  }

  /** Puts what `cell` has together on screen: its bitmap, and the unsaved marks over it. */
  const compose = (cell: Cell) => {
    const { base, pageIndex, width, height } = cell
    const marks = marksOf(cell)
    if (!base) return
    const before = cell.marks
    cell.marks = marks
    const old = cell.shown
    let shown = base
    if (marks.length > 0 && width > 0) {
      const geom = source!.geomOf(pageIndex)
      const page = { pageIndex, geom, scale: width / geomDispSize(geom).width, width, height }
      const toPage = (on: CanvasRenderingContext2D) =>
        on.setTransform(base.width / width, 0, 0, base.height / height, 0, 0)
      if (old && old !== base && before !== null && startsWith(marks, before)) {
        // one more stroke on a full page: only that one is painted
        const on = old.getContext('2d')
        if (on) toPage(on)
        if (on && source!.marks!.paintAdded(on, page, marks.slice(before.length))) return
      }
      shown = old && old !== base ? old : document.createElement('canvas')
      if (shown.width !== base.width) shown.width = base.width
      if (shown.height !== base.height) shown.height = base.height
      const ctx = shown.getContext('2d')
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.drawImage(base, 0, 0)
        toPage(ctx)
        try {
          source!.marks!.paint(ctx, page, () => {
            cell.marks = null
            wake()
          })
        } catch (err) {
          // one record that cannot be painted does not keep the other previews from being drawn
          console.error('[pdf] page preview:', err)
        }
      }
    }
    if (old !== shown) {
      if (old && old !== base) release(old)
      cell.holder.replaceChildren(shown)
    }
    cell.shown = shown
    cell.holder.dataset.drawn = 'true'
  }

  /** The bitmap of a page: PDF.js for a page of the file, its paper for an added one. */
  const drawBase = async (from: ThumbSource, job: Job, size: Size) => {
    const { pageIndex } = job.cell
    const canvas = document.createElement('canvas')
    const { width, height, scale, geom } = size
    const dpr = dprOf()
    canvas.width = Math.max(1, Math.floor(width * dpr))
    canvas.height = Math.max(1, Math.floor(height * dpr))
    const added = from.paperOf(pageIndex)
    if (added || from.broken(pageIndex)) {
      drawPaper(canvas, added?.paper, geom, scale * dpr)
      return canvas
    }
    try {
      const page = await from.doc.getPage(pageIndex + 1)
      if (drawing !== job) return canvas
      // the file's page does not start at the corner when an unsaved margin is left of or above it
      const [left, top] = filePageOrigin(geom, page.view ?? [0, 0, geom.pw, geom.ph])
      const viewport = page.getViewport({
        scale,
        rotation: ((geom.rot % 360) + 360) % 360,
        offsetX: left * scale,
        offsetY: top * scale,
      })
      const plan = await planHiddenAnnotRender(
        from.doc,
        page,
        from.hiddenAnnotIds?.get(pageIndex) ?? [],
        from.annotationMode,
      )
      if (drawing !== job) return canvas
      const task = withHiddenAnnots(from.doc.annotationStorage, plan.storageIds, () =>
        page.render({
          canvas,
          viewport,
          annotationMode: plan.annotationMode,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        }),
      )
      job.task = task
      task.onContinue = (goOn: () => void) => {
        if (holdFor() === 0) goOn()
        else {
          paused = goOn
          wake()
        }
      }
      await task.promise
      // a long document would keep what PDF.js read of every page that was ever previewed
      if (!from.onScreen(pageIndex)) page.cleanup?.()
    } catch {
      // cancelled, or a page PDF.js cannot draw: plain paper
      if (drawing === job) drawPaper(canvas, undefined, geom, scale * dpr)
    }
    return canvas
  }

  const next = () => {
    if (!running || !source || drawing) return
    const cell = pick()
    if (!cell) return
    if (!baseStale(cell)) {
      compose(cell)
      wake()
      return
    }
    const from = source
    const job: Job = { cell, task: null }
    drawing = job
    const key = baseKeyOf(from, cell.pageIndex)
    const size = sizeOf(cell.holder, from.geomOf(cell.pageIndex))
    void drawBase(from, job, size).then((canvas) => {
      if (drawing !== job) {
        release(canvas)
        return
      }
      drawing = null
      if (cell.base && cell.base !== cell.shown) release(cell.base)
      const old = cell.shown
      cell.base = canvas
      cell.doc = from.doc
      cell.baseKey = key
      cell.width = size.width
      cell.height = size.height
      cell.shown = null
      compose(cell)
      if (old !== cell.shown) release(old)
      wake()
    })
  }

  return {
    setSource(nextSource) {
      const before = source
      source = nextSource
      // the old document is about to be freed: its render under way comes to nothing
      if (drawing && before?.doc !== nextSource.doc) stop(drawing.cell)
      if (before && before.doc !== nextSource.doc) {
        // the same number is another page now: rather no picture than the wrong one
        if (before.renumbers || before.pageCount !== nextSource.pageCount)
          for (const cell of cells) clear(cell)
      } else if (before && before.marks !== nextSource.marks) {
        // typing changes a page many times in a row: drawn once it rests
        restUntil = Math.max(restUntil, performance.now() + THUMB_REST_MS)
      }
      wake()
    },
    mount(pageIndex, holder) {
      const cell: Cell = {
        pageIndex,
        holder,
        base: null,
        doc: null,
        baseKey: '',
        shown: null,
        marks: null,
        width: 0,
        height: 0,
      }
      cells.add(cell)
      wake()
      return () => {
        cells.delete(cell)
        stop(cell)
        clear(cell)
      }
    },
    start() {
      running = true
      const unsubscribe = [
        subscribePagePresses(() => {
          restUntil = performance.now() + THUMB_REST_MS
          wake()
        }),
        subscribePagesRendered(wake),
      ]
      wake()
      return () => {
        running = false
        for (const end of unsubscribe) end()
        if (timer !== null) clearTimeout(timer)
        timer = null
        if (drawing) stop(drawing.cell)
        for (const cell of cells) clear(cell)
      }
    },
  }
}

interface Size {
  readonly geom: PageGeom
  readonly scale: number
  readonly width: number
  readonly height: number
}

/** The page fitted into its cell. */
function sizeOf(holder: HTMLElement, geom: PageGeom): Size {
  const w = Math.min(holder.clientWidth || GUESS_WIDTH_PX, MAX_WIDTH_PX)
  const disp = geomDispSize(geom)
  const scale = Math.min(w / disp.width, (w * FRAME_RATIO) / disp.height)
  return { geom, scale, width: disp.width * scale, height: disp.height * scale }
}

/** White paper with the lines the save draws (PdfNotePaper.tsx); `scale` in device px. */
function drawPaper(
  canvas: HTMLCanvasElement,
  paper: NotePaper | undefined,
  geom: PageGeom,
  scale: number,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const lines = notePaperLines(paper, [0, 0, geom.pw, geom.ph], 0) ?? []
  if (lines.length === 0) return
  ctx.beginPath()
  for (const line of lines) {
    const [ax, ay] = pdfToView(geom, line.x1, line.y1)
    const [bx, by] = pdfToView(geom, line.x2, line.y2)
    ctx.moveTo(ax * scale, ay * scale)
    ctx.lineTo(bx * scale, by * scale)
  }
  ctx.strokeStyle = `rgb(${NOTE_PAPER_COLOR.map((c) => Math.round(c * 255)).join(', ')})`
  ctx.lineWidth = Math.max(NOTE_PAPER_LINE_WIDTH * scale, MIN_PAPER_LINE_PX)
  ctx.stroke()
}
