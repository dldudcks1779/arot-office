// The eraser's working part (spec S4 "S Pen button", S7, S12), shared by the [Eraser] tool's page
// surface and by the pens' side-button eraser: a press on a page is one gesture, each pointer
// move erases the stretch from the last point, and every stretch of the press folds into one undo
// step (`coalesceKey`). What a stretch removes is erasePlan.ts; this part reads the page's
// strokes and text markups as they are right now (not as of the last render: a fast pen moves
// many times between renders), dispatches, and says the notices once per press (a memo kept a
// highlight, something is locked in the file, a drawing with replies went whole, an op was
// refused) or once per document (another app's handwriting is redrawn).
//
// What the file holds is read when the eraser is turned on, which takes a moment in a large file.
// A press that comes sooner erases the pending strokes at once and remembers its trail; the saved
// ones it went over are erased when their read arrives, as part of the same press.
import { isInkEngineReady } from '@genoffice/ink-engine'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { copyInkTiming } from '../../../../../../../../pdf/src/renderer/ink/ink-group'
import type { PdfFeatureContext } from '../../../edit/types'
import type { PdfOpenedDocument } from '../../../view'
import { pageInkStrokes } from '../layer/inkItems'
import { useInkLayer } from '../layer/useInkLayer'
import { markupsWithMemo, planInkErase, type EraserOptions } from './erasePlan'
import { loadSavedMarkups, savedMarkupsOf } from './savedMarkups'

/** One press of the eraser on a page. */
export interface InkEraseGesture {
  readonly key: string
  readonly model: PdfOpenedDocument
  readonly pageIndex: number
  readonly options: EraserOptions
  /** The last trail point, PDF user space. */
  last: [number, number] | null
  /** The trail over saved strokes, and over saved text markups, that were not read yet. */
  lateInk: number[]
  lateMarkups: number[]
  /** The undo history the remembered trail belongs to (`historyMoves`). */
  history: number
  /** Said that a memo or a lock kept a mark */
  toldSkipped: boolean
  toldReplied: boolean
  toldRefused: boolean
}

/** What a stretch of the trail is held against. */
interface EraseReach {
  readonly pending: boolean
  readonly savedInk: boolean
  readonly savedMarkups: boolean
}

export interface InkEraser {
  /** Starts a press on a page; reads what the page holds when that is not known yet. */
  begin(pageIndex: number, options: EraserOptions): InkEraseGesture
  /**
   * Erases from the last point of the press through the points `xy` ([x, y, …], PDF user space;
   * a pen move brings several); `radius` in PDF units.
   */
  eraseTo(gesture: InkEraseGesture, xy: readonly number[], radius: number): void
  /** The press was not meant (a second finger landed): what it erased comes back. */
  takeBack(gesture: InkEraseGesture): void
  /** Reads the saved strokes and text markups of pages the eraser may touch. */
  prepare(pages: readonly number[]): void
}

let gestureSeq = 0

export function useInkEraser(ctx: PdfFeatureContext): InkEraser {
  const layer = useInkLayer(ctx)
  // the latest context and layer for pointer handlers that outlive a render
  const ctxRef = useRef(ctx)
  const layerRef = useRef(layer)
  useLayoutEffect(() => {
    ctxRef.current = ctx
    layerRef.current = layer
  })

  const prepare = useCallback((pages: readonly number[]) => {
    const { model } = ctxRef.current
    layerRef.current.readSaved(pages)
    for (const page of pages) void loadSavedMarkups(model, page)
  }, [])

  /** Erases what one stretch of the press takes. */
  const erase = useCallback((g: InkEraseGesture, trail: readonly number[], reach: EraseReach) => {
    const current = ctxRef.current
    const { services, model } = current
    const edits = services.getEdits()
    const items = pageInkStrokes({
      pageIndex: g.pageIndex,
      drawings: reach.pending ? edits.drawings : [],
      saved: reach.savedInk ? layerRef.current.savedOn(g.pageIndex) : undefined,
      annotDeletes: edits.annotDeletes,
      annotMoves: edits.annotMoves,
    })
    const read = reach.savedMarkups ? savedMarkupsOf(model, g.pageIndex) : undefined
    const deleted = new Set(edits.annotDeletes.map((d) => d.annot.objNum))
    const savedMarkups = (read?.markups ?? []).filter((m) => !deleted.has(m.objNum))
    const plan = planInkErase(
      {
        pageIndex: g.pageIndex,
        items,
        drawings: edits.drawings,
        markups: reach.pending ? edits.markups : [],
        savedMarkups,
        annotMoves: edits.annotMoves ?? [],
        memo: markupsWithMemo(edits, g.pageIndex, savedMarkups, read?.notes ?? []),
      },
      trail,
      g.options,
    )
    // one toast a press: what was left alone goes unsaid in a press that said another
    const tellSkipped = () => {
      if (!(plan.skippedMemo || plan.skippedLocked) || g.toldSkipped) return
      g.toldSkipped = true
      services.showToast(
        current.t(plan.skippedLocked ? 'pdfAnnotLocked' : 'pdfInkEraserMemoSkipped'),
      )
    }
    if (plan.ops.length === 0) return tellSkipped()
    const result = services.dispatch(plan.ops, { coalesceKey: g.key })
    if (result.failures.length > 0) {
      if (!g.toldRefused) {
        g.toldRefused = true
        services.showToast(current.t('pdfDrawRefused'))
      }
      return
    }
    for (const { from, to } of plan.replacedDrawings) copyInkTiming(from, to)
    const replied = plan.deletedWhole && !g.toldReplied
    if (replied) {
      g.toldReplied = true
      services.showToast({ message: current.t('pdfInkEraserRepliedWhole'), tone: 'info' })
    }
    const redrawn = plan.redrawsOthers && layerRef.current.noticeRedrawOthers()
    if (replied || redrawn) g.toldSkipped = true
    else tellSkipped()
  }, [])

  /** Presses that went over a page before all of it was read. */
  const late = useRef(new Set<InkEraseGesture>())

  /** Erases the saved things late presses went over, as far as they are read now. */
  const catchUp = useCallback(() => {
    for (const g of [...late.current]) {
      const { editing, model, services } = ctxRef.current
      // The person undid or redid something since: an erase now would come out of nowhere and
      // clear what can be redone. Or the press's page or document is gone. The rest of it is void.
      if (
        !editing ||
        g.model !== model ||
        services.getEdits().deleted.has(g.pageIndex) ||
        g.history !== services.historyMoves()
      ) {
        late.current.delete(g)
        continue
      }
      const ink = layerRef.current.savedOn(g.pageIndex) !== undefined
      const markups = savedMarkupsOf(model, g.pageIndex) !== undefined
      if (ink && g.lateInk.length > 0) {
        const trail = g.lateInk
        g.lateInk = []
        erase(g, trail, { pending: false, savedInk: true, savedMarkups: false })
      }
      if (markups && g.lateMarkups.length > 0) {
        const trail = g.lateMarkups
        g.lateMarkups = []
        erase(g, trail, { pending: false, savedInk: false, savedMarkups: true })
      }
      if (ink && markups) late.current.delete(g)
    }
  }, [erase])

  // the layer is a new one whenever saved strokes arrive
  useEffect(catchUp, [catchUp, layer])
  useEffect(() => {
    const presses = late.current
    return () => presses.clear()
  }, [])

  const begin = useCallback(
    (pageIndex: number, options: EraserOptions): InkEraseGesture => {
      prepare([pageIndex])
      gestureSeq += 1
      return {
        key: `pdf-ink-erase-${gestureSeq}`,
        model: ctxRef.current.model,
        pageIndex,
        options,
        last: null,
        lateInk: [],
        lateMarkups: [],
        history: ctxRef.current.services.historyMoves(),
        toldSkipped: false,
        toldReplied: false,
        toldRefused: false,
      }
    },
    [prepare],
  )

  const eraseTo = useCallback(
    (g: InkEraseGesture, xy: readonly number[], radius: number) => {
      const { editing, model, services } = ctxRef.current
      if (!editing || !isInkEngineReady() || xy.length < 2) return
      if (g.history !== services.historyMoves()) {
        // undone with the pen still down: what it went over so far is void, the rest counts
        g.history = services.historyMoves()
        g.lateInk = []
        g.lateMarkups = []
      }
      const trail = g.last ? [g.last[0], g.last[1], radius] : []
      for (let i = 0; i + 1 < xy.length; i += 2) trail.push(xy[i]!, xy[i + 1]!, radius)
      g.last = [xy[xy.length - 2]!, xy[xy.length - 1]!]
      const savedInk = layerRef.current.savedOn(g.pageIndex) !== undefined
      const savedMarkups = savedMarkupsOf(model, g.pageIndex) !== undefined
      if (!savedInk) g.lateInk.push(...trail)
      if (!savedMarkups) g.lateMarkups.push(...trail)
      if (!(savedInk && savedMarkups) && !late.current.has(g)) {
        late.current.add(g)
        if (!savedMarkups) void loadSavedMarkups(model, g.pageIndex).then(catchUp)
      }
      erase(g, trail, { pending: true, savedInk, savedMarkups })
    },
    [catchUp, erase],
  )

  const takeBack = useCallback((g: InkEraseGesture) => {
    late.current.delete(g)
    ctxRef.current.services.takeBack(g.key)
  }, [])

  return useMemo(() => ({ begin, eraseTo, takeBack, prepare }), [begin, eraseTo, takeBack, prepare])
}
