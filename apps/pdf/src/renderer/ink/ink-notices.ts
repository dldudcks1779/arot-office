/**
 * Notices of the PC ink tools: the save's skipped ink-tool changes (named by page,
 * like the skipped text edits), and the "other app's handwriting is redrawn" notice
 * that is shown once per document (spec S12).
 */
import type { SavePdfResult } from '../../shared/ipc'

type SavedOk = Extract<SavePdfResult, { ok: true }>

export type InkNoticeKey =
  'inkRewriteSkipped' | 'inkTextBoxSkipped' | 'inkMarginSkipped' | 'inkMoveSkipped'

const pagesOf = (skipped: readonly { pageIndex: number }[]): string =>
  [...new Set(skipped.map((s) => s.pageIndex + 1))].sort((a, b) => a - b).join(', ')

/**
 * One message per kind of skipped ink-tool change in a successful save. The save's skip
 * reasons are internal English words (not-found, embed-failed, …): they stay out of the
 * translated message.
 */
export function inkSaveNotices(
  result: SavedOk,
  t: (key: InkNoticeKey, params: { pages: string }) => string,
): string[] {
  const out: string[] = []
  const add = (key: InkNoticeKey, skipped: readonly { pageIndex: number }[]) => {
    if (skipped.length > 0) out.push(t(key, { pages: pagesOf(skipped) }))
  }
  add('inkRewriteSkipped', result.skippedRewrites ?? [])
  add('inkTextBoxSkipped', result.skippedFreeTexts ?? [])
  add('inkMarginSkipped', result.skippedPageMargins ?? [])
  add('inkMoveSkipped', result.skippedAnnotMoves ?? [])
  return out
}

/** Remembers which documents were already told something, for the open session */
export class OncePerDocument {
  private readonly told = new Set<string>()
  private current: string | null = null

  /** True the first time for `doc` since another document was open */
  take(doc: string): boolean {
    if (doc !== this.current) {
      this.current = doc
      this.told.clear()
    }
    if (this.told.has(doc)) return false
    this.told.add(doc)
    return true
  }
}
