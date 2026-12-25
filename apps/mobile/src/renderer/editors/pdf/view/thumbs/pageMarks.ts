// What the page previews need from edit mode: the unsaved work over a page's bitmap.
import type { PageGeom } from '../../../../../../../pdf/src/shared/page-geom'

/** A preview being drawn: CSS px, the canvas already scaled for the device. */
export interface PdfThumbPage {
  readonly pageIndex: number
  /** The page as it shows, turned and grown. */
  readonly geom: PageGeom
  readonly scale: number
  readonly width: number
  readonly height: number
}

export interface PdfPageMarks {
  /**
   * What lies over the bitmap of a page. Two lists holding the same objects in the same order
   * look the same, so a page is drawn again only when its own list changed.
   */
  on(pageIndex: number): readonly unknown[]
  /** Draws them; `again` is called later when a part (a picture) was not ready yet. */
  paint(ctx: CanvasRenderingContext2D, page: PdfThumbPage, again: () => void): void
  /**
   * Paints only `added`, what the page's list has gained at its end, over what was painted
   * before. False, with nothing painted, when it does not simply lie on top.
   */
  paintAdded(ctx: CanvasRenderingContext2D, page: PdfThumbPage, added: readonly unknown[]): boolean
}

/** What a page pending a page operation says over its preview. */
export interface PdfPageNote {
  readonly text: string
  /** The page goes with the next save. */
  readonly deleted: boolean
}
