// Where the viewer shows the pages added while editing (spec S11 "note pages"): each live blank
// or note page sits in its place among the document's pages, right after the page it follows in
// the pending order. The document's own pages stay in file order (a moved page keeps its place
// and says where it goes; a page pending deletion keeps its place under a cover), so nothing
// already drawn moves when a page is added. A pending page marked for deletion is not shown:
// it was never in the file.
import type { PageGeometry } from '../../../../../../pdf/src/renderer/page-probe'
import type { PdfPageSlots, PdfPendingPage } from '../view/pendingPages'
import type { EditSnapshot } from './types'

type PageEdits = Pick<EditSnapshot, 'blankPages' | 'order' | 'deleted'>

/** The shown column with the pending pages in place; undefined when there are none to show. */
export function shownPageSlots(edits: PageEdits, documentPages: number): PdfPageSlots | undefined {
  const pending = new Map<number, PdfPendingPage>()
  for (const { input } of edits.blankPages) {
    if (edits.deleted.has(input.pageIndex)) continue
    pending.set(input.pageIndex, {
      pageIndex: input.pageIndex,
      width: input.width,
      height: input.height,
      ...(input.paper !== undefined ? { paper: input.paper } : {}),
    })
  }
  if (pending.size === 0) return undefined
  const all = documentPages + edits.blankPages.length
  const full = edits.order ?? Array.from({ length: all }, (_, i) => i)
  // each pending page follows the nearest document page before it in the pending order
  const after = new Map<number, number[]>()
  let anchor = -1
  for (const page of full) {
    if (page < documentPages) {
      anchor = page
    } else if (pending.has(page)) {
      const list = after.get(anchor)
      if (list) list.push(page)
      else after.set(anchor, [page])
    }
  }
  const order: number[] = [...(after.get(-1) ?? [])]
  for (let page = 0; page < documentPages; page++) order.push(page, ...(after.get(page) ?? []))
  return { order, pending }
}

/** The geometry `pdfPageGeom` gives a pending page: a fresh page box with no /Rotate. */
export function pendingPageGeometry(
  edits: Pick<EditSnapshot, 'blankPages'>,
  pageIndex: number,
): PageGeometry | undefined {
  const blank = edits.blankPages.find((b) => b.input.pageIndex === pageIndex)
  if (!blank) return undefined
  return {
    width: blank.input.width,
    height: blank.input.height,
    rotate: 0,
    origin: [0, 0],
    userUnit: 1,
  }
}
