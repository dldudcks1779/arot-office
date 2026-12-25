/**
 * Markup + memo pairs, shared by the PC and mobile editors (decision 0229 6, spec S14).
 *
 * A note on selected text is kept in the file as two annotations: a text markup and a
 * Text note. The pair is found again by geometry: a note whose middle lies within the
 * height of a markup's last line (any markup type), to the right of that line. The
 * eraser of both editors leaves a markup that carries a memo: such a pair, or a saved
 * markup that is itself the root of a comment thread.
 */
import { quadToRect, type LocalMarkup } from './annotations'
import type { SavedMarkupAnnot } from './edit-state'
import { findThreadRoot, savedNoteKey, threadHasLocked, type NoteThreadItem } from './note-threads'

/** A text markup: pending in this session or saved in the file. */
export type MarkupMatch = { readonly pending: LocalMarkup } | { readonly saved: SavedMarkupAnnot }

/** A saved note's size (the note rect is 20 × 18 below-right of its top-left). */
export const NOTE_WIDTH = 20
export const NOTE_HEIGHT = 18

/** How far outside the last line a note may sit and still be linked (PDF units). Tunable. */
export const NOTE_LINK_SLACK_PT = 6

export interface NoteLink {
  readonly markup: MarkupMatch
  /** The note thread's root (its replies belong to the pair too). */
  readonly note: NoteThreadItem
}

/** The last line of a markup: the lowest quad, the rightmost one on a tie. */
export function lastLineQuad(quads: readonly number[][]): number[] | null {
  let best: number[] | null = null
  let bestMid = Infinity
  let bestRight = -Infinity
  for (const q of quads) {
    const [, y1, x2, y2] = quadToRect([...q])
    const mid = (y1 + y2) / 2
    if (mid < bestMid - 0.5 || (Math.abs(mid - bestMid) <= 0.5 && x2 > bestRight)) {
      best = q
      bestMid = mid
      bestRight = x2
    }
  }
  return best
}

export const quadsOfMatch = (m: MarkupMatch): number[][] =>
  'pending' in m ? m.pending.quads : m.saved.quads

const isLocked = (m: MarkupMatch): boolean => 'saved' in m && m.saved.locked === true

/** Whether two markups share a stretch of the same last line (one painted over the other) */
function shareLastLine(a: MarkupMatch, b: MarkupMatch): boolean {
  const [qa, qb] = [lastLineQuad(quadsOfMatch(a)), lastLineQuad(quadsOfMatch(b))]
  if (!qa || !qb) return false
  const [ax1, ay1, ax2, ay2] = quadToRect([...qa])
  const [bx1, by1, bx2, by2] = quadToRect([...qb])
  const wide = Math.min(ax2, bx2) - Math.max(ax1, bx1)
  const high = Math.min(ay2, by2) - Math.max(ay1, by1)
  // boxes of neighbouring lines and words may touch
  return wide > 0.5 && high >= Math.min(ay2 - ay1, by2 - by1) / 2
}

/** How well a note sits beside a markup's last line; null when it does not. */
function linkFit(markup: MarkupMatch, note: NoteThreadItem, slack: number): number | null {
  const last = lastLineQuad(quadsOfMatch(markup))
  if (!last) return null
  const [x1, y1, x2, y2] = quadToRect([...last])
  const [left, top] = note.at
  const mid = top - NOTE_HEIGHT / 2
  if (mid < y1 - slack || mid > y2 + slack) return null
  if (left + NOTE_WIDTH < x2 - slack || left < x1) return null
  return Math.abs(left - x2) + Math.abs(mid - (y1 + y2) / 2)
}

/** The key of a text markup where a set or a note names it: `p:<id>` pending, `s:<objNum>` saved. */
export const markupKey = (m: MarkupMatch): string =>
  'pending' in m ? `p:${m.pending.id}` : `s:${m.saved.objNum}`

/**
 * Markup + note pairs of one page: each note root (a plain note, not a commented
 * markup) is paired with at most one markup of any type (highlight, underline,
 * squiggly, strikeout) and the other way round, closest first. A pair is deleted as one, so a
 * locked note is no memo of a markup that is not locked, and a markup painted over a locked one
 * does not take that one's memo. A note made in this session knows its markup (`memoOf`).
 */
export function findNoteLinks(
  markups: readonly MarkupMatch[],
  roots: readonly NoteThreadItem[],
  slack = NOTE_LINK_SLACK_PT,
): NoteLink[] {
  const marks = [...markups]
  const notes = roots.filter((r) => !r.saved || r.saved.type === 'note')
  const usedM = new Set<number>()
  const usedN = new Set<number>()
  const links: NoteLink[] = []
  notes.forEach((note, n) => {
    const m = note.memoOf ? marks.findIndex((x) => markupKey(x) === note.memoOf) : -1
    if (m < 0 || usedM.has(m)) return
    usedM.add(m)
    usedN.add(n)
    links.push({ markup: marks[m]!, note })
  })
  const candidates: { m: number; n: number; fit: number }[] = []
  marks.forEach((markup, m) =>
    notes.forEach((note, n) => {
      const fit = linkFit(markup, note, slack)
      if (fit === null) return
      if (!isLocked(markup)) {
        if (threadHasLocked(note)) return
        const under = marks.some(
          (o) => isLocked(o) && shareLastLine(o, markup) && linkFit(o, note, slack) !== null,
        )
        if (under) return
      }
      candidates.push({ m, n, fit })
    }),
  )
  candidates.sort((a, b) => a.fit - b.fit)
  for (const c of candidates) {
    if (usedM.has(c.m) || usedN.has(c.n)) continue
    usedM.add(c.m)
    usedN.add(c.n)
    links.push({ markup: marks[c.m]!, note: notes[c.n]! })
  }
  return links
}

/**
 * The keys (`markupKey`) of one page's text markups that carry a memo: the markup + note
 * pairs (`findNoteLinks`), and a saved markup that is itself the root of a comment thread.
 * `pendingMarkups` may hold other pages (they are left out); `savedMarkups` are the page's
 * saved markups not pending deletion; `roots` are the page's note threads as shown now.
 */
export function markupsWithMemo(
  pendingMarkups: readonly LocalMarkup[],
  pageIndex: number,
  savedMarkups: readonly SavedMarkupAnnot[],
  roots: readonly NoteThreadItem[],
): Set<string> {
  const out = new Set<string>()
  const markups: MarkupMatch[] = [
    ...pendingMarkups.filter((m) => m.pageIndex === pageIndex).map((m) => ({ pending: m })),
    ...savedMarkups.map((m) => ({ saved: m })),
  ]
  if (markups.length === 0) return out
  for (const link of findNoteLinks(markups, roots)) out.add(markupKey(link.markup))
  for (const m of savedMarkups) {
    if (findThreadRoot([...roots], savedNoteKey(m.objNum)) !== null) out.add(`s:${m.objNum}`)
  }
  return out
}
