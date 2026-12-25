/**
 * Where the print dialog's preview should start: the page the caret is on.
 *
 * The preview's sheets cannot say it. Outside very large documents every sheet holds a
 * clone of the whole document and shows one window of it, so looking a block up in the
 * sheets finds it on the first one, whatever page it is on. The preview therefore measures
 * the caret itself, in the same pass that cuts the document into pages and in the same
 * coordinates: a long paragraph or a table running over several pages resolves to the page
 * the caret is on, not to the one the block starts on.
 */
import type { EditorView } from '@tiptap/pm/view'
import { pageAt } from './pagination-slices'
import type { PageSlice } from './pagination-types'

/** The caret's line in flow coordinates (its middle), or null when it has no place on screen. */
export function caretFlowY(
  view: Pick<EditorView, 'state' | 'coordsAtPos'>,
  origin: number,
  factor: number,
): number | null {
  try {
    const { top, bottom } = view.coordsAtPos(view.state.selection.from)
    const y = ((top + bottom) / 2 - origin) / factor
    return Number.isFinite(y) ? y : null
  } catch {
    // A selection at a boundary can have no DOM range yet.
    return null
  }
}

/** 0-based page holding the caret; the first page when it cannot be told. */
export function caretPageIndex(slices: PageSlice[], y: number | null): number {
  return y === null || slices.length === 0 ? 0 : pageAt(slices, y) - 1
}

/** What the open pagination preview says the caret's page is (0-based). */
export function previewCaretPage(root: ParentNode = document): number {
  const page = Number(root.querySelector<HTMLElement>('.pagination-preview')?.dataset.caretPage)
  return Number.isInteger(page) && page > 0 ? page : 0
}
