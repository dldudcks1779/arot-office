// Ink tool module "lasso": [Lasso] (spec S8, S12; approved layout picture 08). A loop drawn with
// the pen picks the pen strokes, hand highlighter strokes, shapes and annotation text boxes mostly
// inside it (pending or saved; never text highlights, notes, signatures, links or form fields).
// The picked things get a frame to move, resize and turn them, and a small menu: color, width,
// copy, cut, delete, and paste when something was copied. Every action is one undo step. What the
// actions do to the edits is lasso/lassoModel.ts; the page surface is lasso/LassoLayer.tsx.
//
// Paste puts the copy on the page in view at the same place (pulled inside the page when it would
// stick out); a tap on another page with nothing picked offers [Paste] there. The clipboard stays
// in app memory while the app runs, across documents.
//
// A loop drawn before the file's saved strokes were read picks the pending ones at once and is
// tried again when the read arrives, unless something else was done meanwhile.
import '../lasso/lasso.css'
import { isInkEngineReady } from '@genoffice/ink-engine'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { HIGHLIGHTER_WIDTHS } from '../../../../../../../../pdf/src/renderer/ink/ink-prefs'
import type { SavedFreeTextRead } from '../../../../../../../../pdf/src/shared/saved-annots'
import { useBackLayer } from '../../../../../shell/backStack'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import type { PdfOpenedDocument } from '../../../view'
import type { Rgb } from '../../draw/drawGeometry'
import { freeTextBoxesOn } from '../../text/freeTextModel'
import { fingerDrawsWith } from '../../../../shared/penInput'
import { LassoLayer } from '../lasso/LassoLayer'
import { LassoMenu } from '../lasso/LassoMenu'
import {
  canRotateSelection,
  copySelection,
  holdsOnlyLocked,
  isEmptySelection,
  lassoClipboard,
  lassoSelection,
  pickLasso,
  planCut,
  planDelete,
  planPaste,
  planRestyle,
  planTransform,
  selectedAfter,
  selectionBounds,
  type Affine,
  type LassoPage,
  type LassoPlan,
  type LassoSelection,
} from '../lasso/lassoModel'
import { useInkEngine, useInkLayer } from '../layer'
import { INK_WIDTHS } from '../prefs'
import type { InkToolChrome, InkToolModule } from '../types'

interface Picked {
  readonly pageIndex: number
  readonly keys: ReadonlySet<string>
}

interface PasteSpot {
  readonly pageIndex: number
  readonly at: [number, number]
}

/** A loop drawn before its page's saved strokes were read. */
interface EarlyLoop {
  readonly model: PdfOpenedDocument
  readonly pageIndex: number
  readonly loop: readonly number[]
}

/** A width step of the menu for a pen, or the hand highlighter's width at the same place. */
export function lassoWidthFor(step: number, highlighter: boolean): number {
  if (!highlighter) return INK_WIDTHS[step] ?? INK_WIDTHS[0]!
  const last = HIGHLIGHTER_WIDTHS.length - 1
  return HIGHLIGHTER_WIDTHS[Math.round((step * last) / Math.max(1, INK_WIDTHS.length - 1))]!
}

/** The color every picked thing shares, or null. */
function sharedColor(sel: LassoSelection): Rgb | null {
  const colors = [...sel.strokes.map((s) => s.color), ...sel.boxes.map((b) => b.style.color as Rgb)]
  const first = colors[0]
  if (!first) return null
  return colors.every((c) => c.every((v, i) => Math.abs(v - first[i]!) < 1e-6)) ? first : null
}

function useLasso(ctx: PdfFeatureContext): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === 'lasso'
  useInkEngine(on)
  const layer = useInkLayer(ctx)
  const { services, t, edits, ink } = ctx
  const [picked, setPicked] = useState<Picked | null>(null)
  const [pasteSpot, setPasteSpot] = useState<PasteSpot | null>(null)
  const [early, setEarly] = useState<EarlyLoop | null>(null)
  const clip = useSyncExternalStore(
    lassoClipboard.subscribe,
    lassoClipboard.get,
    lassoClipboard.get,
  )

  const pageOf = (pageIndex: number): LassoPage => {
    const saved = layer.savedOn(pageIndex) ?? []
    const savedBoxes = saved.filter((a): a is SavedFreeTextRead => a.type === 'freetext')
    return {
      pageIndex,
      geom: ctx.pageGeom(pageIndex),
      strokes: layer.strokesOn(pageIndex),
      boxes: freeTextBoxesOn(pageIndex, edits, savedBoxes),
      drawings: edits.drawings,
      annotMoves: edits.annotMoves ?? [],
    }
  }

  const selectionOn = (pageIndex: number): LassoSelection | null => {
    if (!on || !picked || picked.pageIndex !== pageIndex) return null
    const sel = lassoSelection(pageOf(pageIndex), picked.keys)
    return isEmptySelection(sel) ? null : sel
  }

  // what was picked is gone (an undo, a save's reload): the frame goes too
  const current = picked ? selectionOn(picked.pageIndex) : null
  const stale = picked !== null && current === null
  useEffect(() => {
    if (stale) setPicked(null)
  }, [stale])
  useEffect(() => {
    if (on) return
    setPicked(null)
    setPasteSpot(null)
    setEarly(null)
  }, [on])
  useBackLayer(on && (picked !== null || pasteSpot !== null), () => {
    setPicked(null)
    setPasteSpot(null)
    setEarly(null)
  })

  /** Runs one action's batch (one undo step) and picks what it left; whether it changed anything. */
  const run = (plan: LassoPlan, pageIndex: number): boolean => {
    setEarly(null)
    if (plan.refused > 0) services.showToast({ message: t('pdfInkLassoHasReplies'), tone: 'info' })
    if (plan.ops.length === 0) return false
    const result = services.dispatch(plan.ops)
    if (result.failures.length > 0) {
      services.showToast(t('pdfDrawRefused'))
      return false
    }
    if (plan.redrawsOthers) layer.noticeRedrawOthers()
    const keys = selectedAfter(plan, result)
    setPicked(keys.length > 0 ? { pageIndex, keys: new Set(keys) } : null)
    return true
  }

  const withSelection = (act: (page: LassoPage, sel: LassoSelection) => void) => () => {
    if (!picked) return
    const page = pageOf(picked.pageIndex)
    const sel = lassoSelection(page, picked.keys)
    if (!isEmptySelection(sel)) act(page, sel)
  }

  const pick = (pageIndex: number, loop: readonly number[]) => {
    const page = pageOf(pageIndex)
    const keys = pickLasso(page, loop)
    setPicked(keys.length > 0 ? { pageIndex, keys: new Set(keys) } : null)
    if (keys.length === 0 && holdsOnlyLocked(page, loop)) services.showToast(t('pdfAnnotLocked'))
  }

  const onLoop = (pageIndex: number, loop: number[]) => {
    setPasteSpot(null)
    if (!isInkEngineReady()) return
    pick(pageIndex, loop)
    const read = layer.savedOn(pageIndex) !== undefined
    if (!read) layer.readSaved([pageIndex])
    setEarly(read ? null : { model: ctx.model, pageIndex, loop })
  }

  // a save's reload is another document: a loop of the old one is not for it
  const loopReady =
    early !== null && (early.model !== ctx.model || layer.savedOn(early.pageIndex) !== undefined)
  const pickEarlyRef = useRef(() => {})
  pickEarlyRef.current = () => {
    if (early && early.model === ctx.model) pick(early.pageIndex, early.loop)
    setEarly(null)
  }
  useEffect(() => {
    if (loopReady) pickEarlyRef.current()
  }, [loopReady])

  const onTap = (pageIndex: number, at: [number, number]) => {
    setEarly(null)
    setPicked(null)
    setPasteSpot(lassoClipboard.get() ? { pageIndex, at } : null)
  }

  const onTransform = (pageIndex: number, m: Affine) => {
    if (picked?.pageIndex !== pageIndex) return
    const page = pageOf(pageIndex)
    run(planTransform(page, lassoSelection(page, picked.keys), m), pageIndex)
  }

  const onPaste = () => {
    const copied = lassoClipboard.get()
    if (!copied) return
    // [Paste] alone goes where it was offered; with a selection, to the page in view
    const target = pasteSpot?.pageIndex ?? ctx.viewer?.getCurrentPage() ?? picked?.pageIndex ?? 0
    setPasteSpot(null)
    if (edits.deleted.has(target)) {
      services.showToast(t('pdfDrawRefused'))
      return
    }
    run(planPaste(copied, target, ctx.pageGeom(target)), target)
  }

  const fingerDraws = fingerDrawsWith(ink.penPrefs)
  if (!on) return {}
  return {
    blocksTextSelection: true,
    // what the lasso does, said by the bar until something is picked (spec S3, 2026-12-22)
    toolHint: current === null && pasteSpot === null ? t('pdfInkLassoHint') : undefined,
    renderPageOverlay: (page: PdfFeaturePage) => {
      if (edits.deleted.has(page.pageIndex)) return null
      const sel = selectionOn(page.pageIndex)
      const spot = !sel && pasteSpot?.pageIndex === page.pageIndex ? pasteSpot.at : null
      const showMenu = sel !== null || (spot !== null && clip !== null)
      return (
        <LassoLayer
          page={page}
          fingerDraws={fingerDraws}
          router={ink.router}
          selection={sel}
          bounds={sel ? selectionBounds(sel, page.geom) : null}
          canRotate={sel ? canRotateSelection(sel) : false}
          pasteAt={spot}
          labels={{
            frame: t('pdfInkLassoFrame'),
            resize: t('pdfInkLassoResize'),
            rotate: t('pdfInkLassoRotate'),
          }}
          onLoop={onLoop}
          onTap={onTap}
          onTransform={onTransform}
          renderMenu={
            showMenu
              ? (anchor) => (
                  <LassoMenu
                    t={t}
                    anchor={anchor}
                    pageWidth={page.width}
                    pageHeight={page.height}
                    picked={sel !== null}
                    widths={sel !== null && sel.strokes.length > 0}
                    color={sel ? sharedColor(sel) : null}
                    canPaste={clip !== null}
                    onColor={(color) =>
                      withSelection((p, s) => run(planRestyle(p, s, { color }), p.pageIndex))()
                    }
                    onWidth={(step) =>
                      withSelection((p, s) =>
                        run(
                          planRestyle(p, s, { width: (hl) => lassoWidthFor(step, hl) }),
                          p.pageIndex,
                        ),
                      )()
                    }
                    onCopy={withSelection((p, s) => {
                      lassoClipboard.set(copySelection(p, s))
                      services.showToast({ message: t('pdfInkLassoCopied'), tone: 'info' })
                    })}
                    onCut={withSelection((p, s) => {
                      // the copy is kept only when the things really left the page
                      const cut = planCut(p, s)
                      if (run(cut.plan, p.pageIndex)) lassoClipboard.set(cut.clip)
                    })}
                    onPaste={onPaste}
                    onDelete={withSelection((p, s) => run(planDelete(p, s), p.pageIndex))}
                  />
                )
              : null
          }
        />
      )
    },
  }
}

export const lassoModule: InkToolModule = { id: 'lasso', tool: 'lasso', useTool: useLasso }
