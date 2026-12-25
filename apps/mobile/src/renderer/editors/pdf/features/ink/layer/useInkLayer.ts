// The ink layer's handle for the tool modules (spec S12): the stroke list of a page (pending and
// saved), reading the saved annotations of pages, and rewriting a saved annotation with the
// once-per-document "other apps' handwriting is redrawn" notice. The eraser (T13) and the lasso
// (T14) pick from `strokesOn` and change things through the ops it names.
import { useMemo, useSyncExternalStore } from 'react'
import { savedDrawnOf } from '../../../../../../../../pdf/src/renderer/ink/ink-erase'
import type { DrawingInput } from '../../../../../../../../pdf/src/shared/ipc'
import type { SavedEditableAnnot } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { PdfDispatchOptions, PdfFeatureContext, PlanResult } from '../../../edit/types'
import { pageInkStrokes, type InkStrokeItem } from './inkItems'
import { savedInkStoreFor, takeRedrawNotice } from './savedInk'

export interface InkLayerApi {
  /**
   * Every stroke of the page: saved ones (once read; deleted and rewritten ones left out, moved
   * ones moved), then pending ones in edit order. The same stroke is the same object until it
   * changes.
   */
  strokesOn(pageIndex: number): readonly InkStrokeItem[]
  /** The page's saved annotations as read; undefined until `readSaved` brought them. */
  savedOn(pageIndex: number): readonly SavedEditableAnnot[] | undefined
  /** These pages' saved annotations are needed (the whole file is read once). */
  readSaved(pages: readonly number[]): void
  /** Says "other apps' handwriting looks slightly different" the first time in this document. */
  noticeRedrawOthers(): boolean
  /**
   * Rewrites a saved annotation (op `rewriteSavedAnnot`: one delete + the drawings that replace
   * it, one undo step). Rewriting what is not this app's handwriting says the notice once.
   */
  rewriteSaved(
    annot: SavedEditableAnnot,
    drawings: DrawingInput[],
    options?: PdfDispatchOptions,
  ): PlanResult
}

/** This app's handwriting (spec S12 verdict): a matching /GenOfficeInk, or our text box style. */
export const isOurSavedAnnot = (a: SavedEditableAnnot): boolean =>
  a.type === 'ink' ? a.ours : a.type === 'freetext' ? a.ours !== null : false

export function useInkLayer(ctx: PdfFeatureContext): InkLayerApi {
  const { model, services, edits, t } = ctx
  const store = savedInkStoreFor(model, services.engine)
  const version = useSyncExternalStore(store.subscribe, store.version, store.version)
  return useMemo(() => {
    const cache = new Map<number, readonly InkStrokeItem[]>()
    const notice = () => {
      const say = takeRedrawNotice(services)
      if (say) services.showToast(t('pdfInkRedrawOthers'))
      return say
    }
    return {
      strokesOn(pageIndex) {
        let items = cache.get(pageIndex)
        if (!items) {
          items = pageInkStrokes({
            pageIndex,
            drawings: edits.drawings,
            saved: store.get(pageIndex),
            annotDeletes: edits.annotDeletes,
            annotMoves: edits.annotMoves,
          })
          cache.set(pageIndex, items)
        }
        return items
      },
      savedOn: (pageIndex) => store.get(pageIndex),
      readSaved: (pages) => store.request(pages),
      noticeRedrawOthers: notice,
      rewriteSaved(annot, drawings, options) {
        const plan = services.dispatch(
          [{ op: 'rewriteSavedAnnot', annot: savedDrawnOf(annot), drawings }],
          options,
        )
        if (plan.failures.length === 0 && drawings.length > 0 && !isOurSavedAnnot(annot)) notice()
        return plan
      },
    }
    // `version` names the saved pages read so far
  }, [store, version, edits, services, t])
}
