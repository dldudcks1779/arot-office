// The "draw" feature (spec 3.5, S3): the host of the ink tool modules (features/ink/tools) behind
// the handwriting bar's [Pen] slots, [Hand highlighter], [Eraser] and [Lasso]. Pages get a
// drawing layer; strokes become PC `addDrawing` ops and the eraser `removeDrawing` ops, written
// only through the frame's dispatch in edit mode. The bar itself lives in the edit frame.
//
// Pen strokes live on the ink layer (features/ink/layer): every page in the render window gets a
// canvas of its settled strokes (pending ones, and saved ones moved in place), and [Pen] and
// [Hand highlighter] put their writing surface over it. The shape layer (DrawPageLayer.tsx) shows
// pending shapes. A module that still uses that layer says so with `legacyDraw`: [Pen] draws the
// shape of the bar's [Shapes] there (once, then back to strokes); [Eraser] has its own surface
// (features/ink/eraser). The saved annotations of the file are read (once, all pages)
// while the eraser or the lasso is on, or when a saved one was moved and this layer draws it.
import './draw.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { LocalDrawing } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type { DrawingInput } from '../../../../../../../pdf/src/shared/ipc'
import type { PdfFeatureChrome, PdfFeatureContext, PdfFeaturePage } from '../../edit/types'
import { useInkToolModules } from '../ink/tools'
import { canvasInkItems, InkPageCanvas, useInkLayer } from '../ink/layer'
import { DrawPageLayer } from './DrawPageLayer'
import { isStrokeDrawing } from './drawGeometry'
import { fingerDrawsWith } from '../../../shared/penInput'

export { PEN_FIRST_HINT_KEY } from '../ink/tools/penWriting'

const NO_DRAWINGS: readonly LocalDrawing[] = []

/** Asks for the saved annotations of its page once it is in the render window. */
function SavedInkReader({
  pageIndex,
  read,
}: {
  pageIndex: number
  read: (pages: readonly number[]) => void
}) {
  useEffect(() => read([pageIndex]), [pageIndex, read])
  return null
}

export function useDrawFeature(ctx: PdfFeatureContext): PdfFeatureChrome {
  const { editing, edits, ink } = ctx
  const router = ink.router
  const tools = useInkToolModules(ctx)
  const inkLayer = useInkLayer(ctx)
  const legacy = editing ? tools.legacyDraw : null
  const active = legacy !== null

  // a pointer released or cancelled off every page layer must not stay "down"
  useEffect(() => {
    const release = (e: PointerEvent) => router.up(e.pointerId)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    return () => {
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
    }
  }, [router])

  // the latest context and layer state for pointer handlers that outlive a render
  const ctxRef = useRef(ctx)
  const activeRef = useRef(active)
  useLayoutEffect(() => {
    ctxRef.current = ctx
    activeRef.current = active
  })

  const onCommit = useCallback((pageIndex: number, input: DrawingInput) => {
    const current = ctxRef.current
    if (!current.editing || !activeRef.current) return
    // PC App `commitDrawing`: the layer's drawing with its page
    const plan = current.services.dispatch([{ op: 'addDrawing', drawing: { ...input, pageIndex } }])
    if (plan.failures.length > 0) current.services.showToast(current.t('pdfDrawRefused'))
    // a shape from [Shapes] is drawn once, then the pen writes strokes again
    else if (input.kind !== 'ink' && current.ink.shape !== null) current.ink.setShape(null)
  }, [])

  const onErase = useCallback((ids: string[], gestureKey: string) => {
    const current = ctxRef.current
    if (!current.editing || !activeRef.current) return
    const pending = new Set(current.services.getEdits().drawings.map((d) => d.id))
    const ops = ids.filter((id) => pending.has(id)).map((id) => ({ op: 'removeDrawing', id }))
    if (ops.length === 0) return
    const plan = current.services.dispatch(ops, { coalesceKey: gestureKey })
    if (plan.failures.length > 0) current.services.showToast(current.t('pdfDrawRefused'))
  }, [])

  const byPage = useMemo(() => {
    const map = new Map<number, LocalDrawing[]>()
    for (const d of edits.drawings) {
      if (!isStrokeDrawing(d)) continue
      const list = map.get(d.input.pageIndex)
      if (list) list.push(d)
      else map.set(d.input.pageIndex, [d])
    }
    return map
  }, [edits.drawings])

  // pages whose saved annotations this layer must know: a saved one moved in place is drawn here
  const movedPages = useMemo(
    () => new Set((edits.annotMoves ?? []).map((m) => m.annot.pageIndex)),
    [edits.annotMoves],
  )
  const picksSaved = editing && (ctx.activeTool === 'eraser' || ctx.activeTool === 'lasso')

  const fingerDraws = fingerDrawsWith(ink.penPrefs)
  const color = legacy?.color ?? ink.preset.color
  const width = legacy?.width ?? ink.preset.width
  const style = useMemo(() => ({ color, width }), [color, width])
  const tool = legacy?.tool ?? 'ink'

  return {
    onToolPress: tools.onToolPress,
    toolPanel: tools.toolPanel,
    toolHint: tools.toolHint,
    moreItems: tools.moreItems,
    blocksTextSelection: tools.blocksTextSelection || undefined,
    hideDefaultEditToolbar: tools.hideDefaultEditToolbar || undefined,
    stageExtras: tools.stageExtras,
    renderPageOverlay: (page: PdfFeaturePage) => {
      const drawings = byPage.get(page.pageIndex) ?? NO_DRAWINGS
      // a page marked for deletion takes no new drawings (the PC op would refuse them)
      const pageActive = active && !edits.deleted.has(page.pageIndex)
      const extra = tools.renderPageOverlay?.(page)
      const painted = page.rendered ? canvasInkItems(inkLayer.strokesOn(page.pageIndex)) : []
      return (
        <>
          {page.rendered && (picksSaved || movedPages.has(page.pageIndex)) && (
            <SavedInkReader pageIndex={page.pageIndex} read={inkLayer.readSaved} />
          )}
          {painted.length > 0 && <InkPageCanvas page={page} items={painted} />}
          {(pageActive || drawings.some((d) => d.input.kind !== 'ink')) && (
            <DrawPageLayer
              page={page}
              drawings={drawings}
              active={pageActive}
              tool={tool}
              style={style}
              fingerDraws={fingerDraws}
              router={router}
              onCommit={onCommit}
              onErase={onErase}
            />
          )}
          {extra}
        </>
      )
    },
  }
}
