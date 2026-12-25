// A page as it shows now: its pending rotation and margin made, a page not in the file yet
// included. The viewer and the page previews read the same geometry.
import type { PageGeom } from '../../../../../../pdf/src/shared/page-geom'
import { pdfPageGeom, type PdfOpenedDocument } from './model'
import { grownPageGeom, type PageGrowth } from './pageGrowth'
import { pendingPageGeom, type PdfPageSlots } from './pendingPages'

export interface ShownPageChanges {
  readonly rotationDeltas?: ReadonlyMap<number, number>
  readonly pageGrowth?: ReadonlyMap<number, PageGrowth>
  readonly pending?: PdfPageSlots['pending']
}

/** The geometry of the page with this original index. */
export function shownPageGeom(
  model: Pick<PdfOpenedDocument, 'pages'>,
  pageIndex: number,
  { rotationDeltas, pageGrowth, pending }: ShownPageChanges,
): PageGeom {
  const rotation = rotationDeltas?.get(pageIndex) ?? 0
  const added = pending?.get(pageIndex)
  const base = added ? pendingPageGeom(added, rotation) : pdfPageGeom(model, pageIndex, rotation)
  return grownPageGeom(base, pageGrowth?.get(pageIndex))
}
