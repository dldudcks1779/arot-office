// Pages the viewer shows before the file has them (spec S11 "note pages"): a blank or note page
// added while editing is drawn in its place among the document's pages at once, so it can be
// written on before the save. Pages keep their original index (the edit ops' addressing: a
// pending page is numbered after the document's pages); only the column order differs.
import type { NotePaper } from '../../../../../../pdf/src/shared/ipc'
import type { PageGeom } from '../../../../../../pdf/src/shared/page-geom'

/** A page added while editing, not in the file yet (PC `BlankPageInput`). */
export interface PdfPendingPage {
  /** Its original index: the document's page count plus its rank among the added pages. */
  readonly pageIndex: number
  /** Size in PDF points as created (before any pending rotation). */
  readonly width: number
  readonly height: number
  readonly paper?: NotePaper
}

/** Which pages the viewer shows, top to bottom, when some are not in the file yet. */
export interface PdfPageSlots {
  /** Original page index of each shown page, top to bottom. */
  readonly order: readonly number[]
  /** The shown pages that are not in the file yet, by original index. */
  readonly pending: ReadonlyMap<number, PdfPendingPage>
}

/**
 * The geometry of a pending page: a fresh page box at the origin with no /Rotate of its own,
 * as the save appends it (apps/pdf/src/main/save-pdf.ts `appendBlankPages`).
 */
export function pendingPageGeom(page: PdfPendingPage, rotationDelta = 0): PageGeom {
  return { pw: page.width, ph: page.height, rot: rotationDelta, x0: 0, y0: 0, userUnit: 1 }
}

/** The shown position of each original page index. */
export function slotIndex(order: readonly number[]): ReadonlyMap<number, number> {
  const out = new Map<number, number>()
  order.forEach((page, slot) => out.set(page, slot))
  return out
}
