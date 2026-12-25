// Ink tool module "zoomWriting": the handwriting bar's [Zoom writing] (spec S10, approved layout
// pictures 09 and 10). The bar's button sets `ctx.ink.zoomWriting`; while it is on in edit mode a
// box sits on a page and a writing strip under the pages shows that box `zoom` times larger (2.5 at
// first; the box's corner handle changes it, and the device keeps it). What is written in the strip
// goes into the box at the page's own size, as a stroke of that page (one undo step each, joined
// with its neighbours on save like any pen stroke).
//
// - Writing past the advance line (80% of the strip) moves the box on when the pen lifts: to the
//   right by that share, then at the end of the line down one box to where the line started, then
//   to the next page in the order shown (an unsaved note page too; a page marked for deletion is
//   passed). [Next] does the same at once.
// - A finger drags the box (onto another page too) and its corner handle resizes it.
// - The strip's bar has the pen slots (three on a phone), the eraser and undo. The eraser and the
//   pen's side button are the [Eraser] tool's eraser (features/ink/eraser) with its remembered
//   choices, saved handwriting included. Undo and redo are the app's one history (the same steps
//   as the app bar's undo and the finger taps).
// - On a phone the strip takes the bottom bar's place (one bottom bar); a tablet keeps its row.
// - Leaving edit mode closes it; opening it again puts the box on the page in view.
//
// The coordinate work is ../zoom/zoomModel.ts; the strip and the box are ../zoom/*.tsx.
import '../zoom/zoom.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LocalDrawing } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import { viewToPdf } from '../../../../../../../../pdf/src/renderer/annotations'
import { hiddenAnnotIdsByPage } from '../../../../../../../../pdf/src/renderer/hidden-annots'
import { useBackLayer } from '../../../../../shell/backStack'
import { MOBILE_WINDOW_MEDIUM_PX, useViewportLayout } from '../../../../../shell/useViewportLayout'
import { fingerDrawsWith } from '../../../../shared/penInput'
import { shownPageSlots } from '../../../edit/shownPages'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import { isStrokeDrawing } from '../../draw/drawGeometry'
import { freeTextBoxesOn } from '../../text/freeTextModel'
import type { EraserOptions } from '../eraser/erasePlan'
import { loadEraserOptions } from '../eraser/eraserPrefs'
import { useInkEraser } from '../eraser/useInkEraser'
import {
  canvasInkItems,
  commitWrittenStroke,
  useInkEngine,
  useInkLayer,
  type WrittenStroke,
} from '../layer'
import type { InkToolChrome, InkToolModule } from '../types'
import { ZoomBoxOverlay } from '../zoom/ZoomBoxOverlay'
import { ZoomStrip, type ZoomStripTool, type ZoomStripView } from '../zoom/ZoomStrip'
import {
  advancePlace,
  clampZoom,
  dragPlace,
  firstPlace,
  loadZoom,
  pageViewSize,
  reachesAdvance,
  resizeZoom,
  saveZoom,
  zoomBox,
  zoomLabel,
  zoomSubGeom,
  ZOOM_ADVANCE_RATIO,
  zoomNextPage,
  zoomStartPage,
  type ZoomBox,
  type ZoomPlace,
  type ZoomSize,
} from '../zoom/zoomModel'

const NO_DRAWINGS: readonly LocalDrawing[] = []

/** The top of what is shown of a page, view units (0 when the page is not laid out). */
function visibleTopOf(pageIndex: number, pageHeight: number): number {
  if (typeof document === 'undefined') return 0
  const pageEl = document.querySelector<HTMLElement>(`.m-pdf-page[data-page="${pageIndex}"]`)
  const scroller = pageEl?.closest<HTMLElement>('.m-pdf-scroll')
  if (!pageEl || !scroller) return 0
  const page = pageEl.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  if (page.height <= 0 || pageHeight <= 0) return 0
  return Math.max(0, (view.top - page.top) / (page.height / pageHeight))
}

/** The page box under a screen point, with its index, or null. */
function pageAt(clientX: number, clientY: number): { index: number; rect: DOMRect } | null {
  if (typeof document === 'undefined') return null
  for (const el of document.querySelectorAll<HTMLElement>('.m-pdf-page[data-page]')) {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom)
      continue
    const index = Number(el.dataset.page)
    if (Number.isInteger(index)) return { index, rect }
  }
  return null
}

function useZoomWriting(ctx: PdfFeatureContext): InkToolChrome {
  const { ink, editing, model, edits, t } = ctx
  const open = editing && ink.zoomWriting
  const { width: windowWidth } = useViewportLayout()
  // the same line the handwriting bar draws between its phone bar and its tablet row
  const phone = windowWidth < MOBILE_WINDOW_MEDIUM_PX
  const inkLayer = useInkLayer(ctx)
  const eraser = useInkEraser(ctx)
  useInkEngine(open)

  const [zoom, setZoom] = useState(loadZoom)
  const [strip, setStrip] = useState<ZoomSize | null>(null)
  const [place, setPlace] = useState<ZoomPlace | null>(null)
  const [slot, setSlot] = useState(ink.presetIndex)
  const [tool, setTool] = useState<ZoomStripTool>('pen')
  const [eraserOptions, setEraserOptions] = useState<EraserOptions>(loadEraserOptions)

  // leaving edit mode closes the strip
  const { zoomWriting, setZoomWriting } = ink
  useEffect(() => {
    if (!editing && zoomWriting) setZoomWriting(false)
  }, [editing, zoomWriting, setZoomWriting])

  // each opening starts with the bar's pen, on the page in view
  const presetIndex = ink.presetIndex
  useEffect(() => {
    if (!open) return
    setSlot(presetIndex)
    setTool('pen')
    setEraserOptions(loadEraserOptions())
    setPlace(null)
    // only when it opens: a later change of the bar's slot leaves the strip's choice alone
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useBackLayer(open, () => setZoomWriting(false))

  // the pages as shown: unsaved note pages in their place (their geometry comes from pageGeom too)
  const pageCount = model.pages.length
  const { blankPages, order, deleted } = edits
  const slots = useMemo(
    () => shownPageSlots({ blankPages, order, deleted }, pageCount),
    [blankPages, order, deleted, pageCount],
  )
  const shown = useMemo(
    () => slots?.order ?? Array.from({ length: pageCount }, (_, i) => i),
    [slots, pageCount],
  )
  const at =
    place && shown.includes(place.pageIndex) && !deleted.has(place.pageIndex) ? place : null
  const geom = at ? ctx.pageGeom(at.pageIndex) : null
  const pageSize = geom ? pageViewSize(geom) : null
  const z = strip && pageSize ? clampZoom(zoom, strip, pageSize) : zoom
  const box = at && strip && pageSize ? zoomBox(at, z, strip, pageSize) : null

  // the box's first place, once the strip is measured
  const pageGeomOf = ctx.pageGeom
  const viewer = ctx.viewer
  useEffect(() => {
    if (!open || !strip || at) return
    const current = zoomStartPage(shown, deleted, viewer?.getCurrentPage() ?? 0)
    if (current === null) return
    const size = pageViewSize(pageGeomOf(current))
    const zz = clampZoom(zoom, strip, size)
    setPlace(
      firstPlace(
        current,
        size,
        { width: strip.width / zz, height: strip.height / zz },
        visibleTopOf(current, size.height),
      ),
    )
  }, [open, strip, at, shown, deleted, viewer, pageGeomOf, zoom])

  // The latest state for strokes and drags that outlive a render. Nothing moves or resizes the
  // box while a pen is down (`router.penDown`): the stroke is placed by the box when it ends.
  const latest = useRef({ ctx, box, place: at, strip, zoom: z, pageSize, shown, deleted })
  useLayoutEffect(() => {
    latest.current = { ctx, box, place: at, strip, zoom: z, pageSize, shown, deleted }
  })

  /** The box moves on (spec S10); a new page is brought into view. */
  const advance = useCallback(() => {
    const { ctx: c, box: b, place: p, pageSize: size } = latest.current
    if (!b || !p || !size || c.ink.router.penDown()) return
    const nextIndex = zoomNextPage(latest.current.shown, latest.current.deleted, b.pageIndex)
    const nextPage = nextIndex !== null ? pageViewSize(c.pageGeom(nextIndex)) : null
    const step = advancePlace(b, p.lineStartX, size, {
      page: nextPage,
      ...(nextIndex !== null ? { pageIndex: nextIndex } : {}),
    })
    if (step.kind === 'none') return
    setPlace(step.place)
    if (step.kind === 'page' && c.viewer) {
      const g = c.pageGeom(step.place.pageIndex)
      const [x1, y1] = viewToPdf(g, step.place.x, step.place.y)
      const [x2, y2] = viewToPdf(g, step.place.x + b.w, step.place.y + b.h)
      c.viewer.scrollToPageRect(step.place.pageIndex, [
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.max(x1, x2),
        Math.max(y1, y2),
      ])
    }
  }, [])

  const onStroke = useCallback(
    (pageIndex: number, stroke: WrittenStroke) => {
      const { ctx: c, box: b } = latest.current
      if (!c.editing || !c.ink.zoomWriting) return
      const id = commitWrittenStroke(c, pageIndex, stroke)
      if (!id || !b || b.pageIndex !== pageIndex) return
      if (reachesAdvance(c.pageGeom(pageIndex), b, stroke.ink.paths)) advance()
    },
    [advance],
  )

  const onEngineFailed = useCallback(() => {
    const { services, t: say } = latest.current.ctx
    services.showToast({ message: say('pdfInkEngineFailed'), tone: 'error' })
  }, [])

  // the tool re-renders with every edit step, so this follows the history
  const canUndo = ctx.services.canUndo()
  const undo = () => {
    latest.current.ctx.services.undo()
  }

  const boxPage = box ? box.pageIndex : -1
  const drawings = useMemo(
    () =>
      boxPage < 0
        ? NO_DRAWINGS
        : edits.drawings.filter((d) => d.input.pageIndex === boxPage && isStrokeDrawing(d)),
    [edits.drawings, boxPage],
  )
  // what else the page shows of the unsaved edits: the strip shows it too, or it would be written
  // over, or erased, unseen
  const savedOnBox = boxPage < 0 ? undefined : inkLayer.savedOn(boxPage)
  const others = useMemo(
    () => ({
      markups: edits.markups.filter((m) => m.pageIndex === boxPage),
      textInserts: edits.textInserts.filter((i) => i.input.pageIndex === boxPage),
      textEdits: edits.textEdits.filter((e) => e.input.pageIndex === boxPage),
      textBoxes: freeTextBoxesOn(
        boxPage,
        edits,
        (savedOnBox ?? []).filter((a) => a.type === 'freetext'),
      ),
      signatures: edits.drawings.flatMap(({ id, input: d }) =>
        d.kind === 'image' && d.pageIndex === boxPage
          ? [{ id, image: d.image, rect: d.rect, pageIndex: d.pageIndex }]
          : [],
      ),
    }),
    [edits, boxPage, savedOnBox],
  )
  // saved annotations a pending delete, rewrite or move holds leave the picture, as on the page
  const hidden = useMemo(
    () =>
      boxPage < 0
        ? undefined
        : hiddenAnnotIdsByPage({
            annotDeletes: edits.annotDeletes,
            annotMoves: edits.annotMoves,
          }).get(boxPage),
    [edits.annotDeletes, edits.annotMoves, boxPage],
  )

  if (!open) return {}

  const preset = ink.presets[slot] ?? ink.preset
  let view: ZoomStripView | null = null
  if (box && geom && strip) {
    const page: PdfFeaturePage = {
      pageIndex: box.pageIndex,
      geom: zoomSubGeom(geom, box),
      scale: z,
      width: strip.width,
      height: strip.height,
      rendered: true,
    }
    view = {
      doc: model.proxy,
      page,
      pageGeom: geom,
      box,
      zoom: z,
      advanceRatio: ZOOM_ADVANCE_RATIO,
      hiddenAnnotIds: hidden,
      pendingPage: slots?.pending.get(box.pageIndex) ?? null,
      ...others,
      painted: canvasInkItems(inkLayer.strokesOn(box.pageIndex)),
      drawings,
      pen: { tool: preset.kind, color: preset.color, width: preset.width },
      smoothing: ink.settings.smoothing,
      shapeSnap: ink.settings.shapeSnap,
      fingerDraws: fingerDrawsWith(ink.penPrefs),
      router: ink.router,
      onStroke,
      onEngineFailed,
      eraser,
      eraserOptions,
    }
  }

  // where the box goes next, shown dashed while it stays on this page
  let nextBox: ZoomBox | null = null
  if (box && at && pageSize && strip) {
    const step = advancePlace(box, at.lineStartX, pageSize, { page: null })
    if (step.kind === 'right' || step.kind === 'line')
      nextBox = zoomBox(step.place, z, strip, pageSize)
  }

  const onDrag = (start: ZoomBox, dx: number, dy: number) => {
    const size = latest.current.pageSize
    if (size && !latest.current.ctx.ink.router.penDown()) setPlace(dragPlace(start, dx, dy, size))
  }
  const onDrop = (clientX: number, clientY: number, gx: number, gy: number) => {
    const { ctx: c, box: b, strip: s, shown: list, deleted: gone } = latest.current
    const hit = pageAt(clientX, clientY)
    if (c.ink.router.penDown()) return
    if (!hit || !b || !s || hit.index === b.pageIndex) return
    // a note page takes the box too; a page marked for deletion takes no writing
    if (!list.includes(hit.index) || gone.has(hit.index)) return
    const size = pageViewSize(c.pageGeom(hit.index))
    const scale = hit.rect.width / Math.max(size.width, 1e-6)
    const moved = zoomBox(
      {
        pageIndex: hit.index,
        x: (clientX - hit.rect.left) / scale - gx,
        y: (clientY - hit.rect.top) / scale - gy,
        lineStartX: 0,
      },
      clampZoom(zoom, s, size),
      s,
      size,
    )
    setPlace({ pageIndex: hit.index, x: moved.x, y: moved.y, lineStartX: moved.x })
  }
  const onResize = (start: ZoomBox, dx: number, dy: number, done: boolean) => {
    const { ctx: c, strip: s, pageSize: size } = latest.current
    if (!s || !size || c.ink.router.penDown()) return
    const next = resizeZoom(start, dx, dy, s, size)
    setZoom(next)
    if (done) saveZoom(next)
  }

  return {
    blocksTextSelection: true,
    hideDefaultEditToolbar: true,
    renderPageOverlay: (page) =>
      box && page.pageIndex === box.pageIndex ? (
        <ZoomBoxOverlay
          page={page}
          box={box}
          advanceRatio={ZOOM_ADVANCE_RATIO}
          next={nextBox}
          label={t('pdfInkZoomBox')}
          resizeLabel={t('pdfInkZoomResize')}
          onDrag={onDrag}
          onDrop={onDrop}
          onResize={onResize}
        />
      ) : null,
    stageExtras: (
      <ZoomStrip
        t={t}
        phone={phone}
        zoomText={t('pdfInkZoomTitle', { zoom: zoomLabel(z) })}
        presets={ink.presets}
        slot={slot}
        tool={tool}
        onSlot={(index) => {
          setSlot(index)
          setTool('pen')
        }}
        onEraser={() => {
          // the eraser's choices as last set in its window
          setEraserOptions(loadEraserOptions())
          setTool('eraser')
        }}
        canUndo={canUndo}
        onUndo={undo}
        onNext={advance}
        onClose={() => setZoomWriting(false)}
        onSize={setStrip}
        view={view}
      />
    ),
  }
}

export const zoomWritingModule: InkToolModule = {
  id: 'zoomWriting',
  tool: null,
  useTool: useZoomWriting,
}
