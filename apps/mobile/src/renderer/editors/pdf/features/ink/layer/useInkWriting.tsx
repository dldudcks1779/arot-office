// What [Pen] and [Hand highlighter] share (spec S5, S6): a writing surface on each page while
// the tool is on, and writing a finished stroke into the edits.
//
// Undo (spec S5 "shape snap"): the stroke as written is one step, and the shape it snapped to is a
// second step that takes its place. One undo after a snap brings the hand-drawn stroke back; a
// second removes it.
//
// Grouping (spec S13): each stroke is its own drawing in the editor (the eraser and the lasso work
// stroke by stroke); its writing time is remembered so the save request joins strokes written in
// a row into one Ink annotation (edit/saveRequest.ts, `groupInkForSave`).
import { initInkEngine } from '@genoffice/ink-engine'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { recordInkTiming } from '../../../../../../../../pdf/src/renderer/ink/ink-group'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import { fingerDrawsWith } from '../../../../shared/penInput'
import { useInkEraser } from '../eraser/useInkEraser'
import type { InkToolChrome } from '../types'
import type { InkPenStyle } from './inkStroke'
import { InkWriteLayer, type WrittenStroke } from './InkWriteLayer'

export interface InkWritingSpec {
  /** The bar tool that writes. */
  readonly tool: 'pen' | 'handHighlighter'
  /** The pen it writes with, or null while the tool hands the page to another layer. */
  readonly pen: InkPenStyle | null
  readonly shapeSnap: boolean
  readonly straight: 'off' | 'hold' | 'always'
}

/** Loads the handwriting engine while a writing tool is on (it is ready long before a stroke ends). */
export function useInkEngine(on: boolean): void {
  useEffect(() => {
    if (on) void initInkEngine().catch((err: unknown) => console.error('[pdf] ink engine:', err))
  }, [on])
}

/**
 * Writes one finished stroke (and its snapped shape as a second step) on `pageIndex`. Returns the
 * id of the pending drawing that stands for it now (the shape when it snapped), or null when the
 * edit was refused.
 */
export function commitWrittenStroke(
  ctx: PdfFeatureContext,
  pageIndex: number,
  stroke: WrittenStroke,
): string | null {
  const { services } = ctx
  const ink = { ...stroke.ink, pageIndex }
  recordInkTiming(ink, stroke.startMs, stroke.endMs)
  const plan = services.dispatch([{ op: 'addDrawing', drawing: ink }])
  if (plan.failures.length > 0) {
    services.showToast(ctx.t('pdfDrawRefused'))
    return null
  }
  const id = plan.records[0]?.created?.[0] ?? null
  if (!stroke.shape || !id) return id
  const snapped = services.dispatch([
    { op: 'removeDrawing', id },
    { op: 'addDrawing', drawing: { ...stroke.shape, pageIndex } },
  ])
  if (snapped.failures.length > 0) {
    services.showToast(ctx.t('pdfDrawRefused'))
    return id
  }
  return snapped.records[1]?.created?.[0] ?? null
}

export function useInkWriting(ctx: PdfFeatureContext, spec: InkWritingSpec): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === spec.tool
  useInkEngine(on)

  // the latest context for pointer handlers that outlive a render
  const ctxRef = useRef(ctx)
  const onRef = useRef(on)
  useLayoutEffect(() => {
    ctxRef.current = ctx
    onRef.current = on
  })

  const onStroke = useCallback((pageIndex: number, stroke: WrittenStroke) => {
    const current = ctxRef.current
    if (!current.editing || !onRef.current) return
    commitWrittenStroke(current, pageIndex, stroke)
  }, [])

  const onEngineFailed = useCallback(() => {
    const { services, t } = ctxRef.current
    services.showToast({ message: t('pdfInkEngineFailed'), tone: 'error' })
  }, [])

  // the pen's side button erases with the eraser tool's eraser (spec S4)
  const eraser = useInkEraser(ctx)

  const { edits, ink } = ctx

  const { pen } = spec
  if (!on || !pen) return {}
  const fingerDraws = fingerDrawsWith(ink.penPrefs)
  return {
    blocksTextSelection: true,
    renderPageOverlay: (page: PdfFeaturePage) =>
      // a page marked for deletion takes no new drawings (the PC op would refuse them)
      edits.deleted.has(page.pageIndex) ? null : (
        <InkWriteLayer
          page={page}
          pen={pen}
          smoothing={ink.settings.smoothing}
          shapeSnap={spec.shapeSnap}
          straight={spec.straight}
          fingerDraws={fingerDraws}
          router={ink.router}
          onStroke={onStroke}
          onEngineFailed={onEngineFailed}
          eraser={eraser}
        />
      ),
  }
}
