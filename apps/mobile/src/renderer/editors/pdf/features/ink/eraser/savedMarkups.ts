// The saved text markups and notes of the pages the eraser works on (spec S7: saved text
// highlights are erased too, and a memo keeps one), read through PDF.js like the annotation
// feature reads them (PC annotation-catalog.ts `loadSavedAnnots`). One cache per opened
// document object, so a save's reload reads the written file again.
import {
  loadSavedAnnots,
  type PageSavedAnnots,
} from '../../../../../../../../pdf/src/renderer/annotation-catalog'
import type { PdfOpenedDocument } from '../../../view'

interface MarkupCache {
  readonly pages: Map<number, PageSavedAnnots>
  readonly loads: Map<number, Promise<void>>
}

const caches = new WeakMap<PdfOpenedDocument, MarkupCache>()

function cacheOf(model: PdfOpenedDocument): MarkupCache {
  let cache = caches.get(model)
  if (!cache) caches.set(model, (cache = { pages: new Map(), loads: new Map() }))
  return cache
}

/** The page's saved markups and notes; undefined until `loadSavedMarkups` brought them. */
export function savedMarkupsOf(
  model: PdfOpenedDocument,
  pageIndex: number,
): PageSavedAnnots | undefined {
  return caches.get(model)?.pages.get(pageIndex)
}

/** Reads the page's saved markups and notes once (an unreadable page has none). */
export function loadSavedMarkups(model: PdfOpenedDocument, pageIndex: number): Promise<void> {
  const cache = cacheOf(model)
  let load = cache.loads.get(pageIndex)
  if (!load) {
    load = loadSavedAnnots(model.proxy, pageIndex)
      .catch((): PageSavedAnnots => ({ markups: [], notes: [] }))
      .then((saved) => void cache.pages.set(pageIndex, saved))
    cache.loads.set(pageIndex, load)
  }
  return load
}
