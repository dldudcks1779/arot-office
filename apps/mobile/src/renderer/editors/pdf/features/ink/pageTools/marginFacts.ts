// What the open file says about page margins (spec S11): the margin record of every page and
// the annotations lying in a margin, read once per opened document through the engine's
// `readSavedAnnots` (T9), plus the pdf.js read of saved markups and notes, which their
// deletes need. A save reloads the document (a new model), which starts a new read.
import { initInkEngine } from '@genoffice/ink-engine'
import { loadSavedAnnots } from '../../../../../../../../pdf/src/renderer/annotation-catalog'
import type { SavedPageAnnots } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { PdfEditServices } from '../../../edit/types'
import type { PdfOpenedDocument } from '../../../view'
import { readSavedPages } from '../layer/savedInk'
import type { PageMarginFacts } from './marginPlan'

/** Subtypes whose deletes are addressed through the pdf.js read (markups and notes). */
const PDFJS_SUBTYPES = new Set(['Text', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly'])

const reads = new WeakMap<PdfOpenedDocument, Promise<ReadonlyMap<number, SavedPageAnnots>>>()
const known = new WeakMap<PdfOpenedDocument, ReadonlyMap<number, SavedPageAnnots>>()

/** The margin read of every page of `model`, started once (failures are not cached). */
export function loadSavedMargins(
  services: Pick<PdfEditServices, 'engine'>,
  model: PdfOpenedDocument,
): Promise<ReadonlyMap<number, SavedPageAnnots>> {
  let read = reads.get(model)
  if (!read) {
    // the same read the eraser and the lasso use
    read = readSavedPages(model, (...args) => services.engine().readSavedAnnots(...args)).then(
      (list) => {
        const byPage = new Map(list.map((p) => [p.pageIndex, p]))
        known.set(model, byPage)
        return byPage
      },
    )
    read.catch(() => reads.delete(model))
    reads.set(model, read)
  }
  return read
}

/** The margin read of `model` when it already finished; undefined before that. */
export function knownSavedMargins(
  model: PdfOpenedDocument,
): ReadonlyMap<number, SavedPageAnnots> | undefined {
  return known.get(model)
}

/**
 * The facts the removal of `pages`' margins needs. Where saved fountain pen strokes may have to be
 * written again, the ink engine that draws their outlines is loaded too.
 */
export async function loadMarginFacts(
  services: Pick<PdfEditServices, 'engine'>,
  model: PdfOpenedDocument,
  pages: readonly number[],
): Promise<ReadonlyMap<number, PageMarginFacts>> {
  const saved = await loadSavedMargins(services, model)
  const pressure = pages.some((p) => saved.get(p)?.annots.some((a) => a.type === 'ink' && a.widths))
  if (pressure) await initInkEngine()
  const out = new Map<number, PageMarginFacts>()
  for (const page of pages) {
    const read = saved.get(page) ?? null
    const needsPdfJs = read?.marginAnnots.some((a) => PDFJS_SUBTYPES.has(a.subtype)) ?? false
    const viaPdfJs = needsPdfJs
      ? await loadSavedAnnots(model.proxy, page)
      : { markups: [], notes: [] }
    out.set(page, { saved: read, markups: viaPdfJs.markups, notes: viaPdfJs.notes })
  }
  return out
}
