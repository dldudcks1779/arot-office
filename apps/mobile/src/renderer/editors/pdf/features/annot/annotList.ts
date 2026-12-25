// The annotation list (spec 3.7, ink spec S15): highlights, underlines, squiggles,
// strikeouts, notes and text boxes (FreeText), saved or pending, anyone's. Pen drawings
// (hand highlighter strokes included), shapes, signatures and form fields are not
// listed; nothing on a page marked for deletion shows. Rows run in page order, top to
// bottom within a page; a linked highlight + note is one row.
import type { DrawingInput, MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import {
  loadSavedAnnots,
  type PageSavedAnnots,
} from '../../../../../../../pdf/src/renderer/annotation-catalog'
import { quadToRect } from '../../../../../../../pdf/src/renderer/annotations'
import type { NoteThreadItem } from '../../../../../../../pdf/src/renderer/note-threads'
import {
  savedAnnotKey,
  type SavedDrawnAnnot,
} from '../../../../../../../pdf/src/renderer/edit-state'
import type { Rgb } from '../../../../../../../pdf/src/renderer/selection-colors'
import { isLockedAnnot } from '../../../../../../../pdf/src/shared/saved-annots'
import type { EditSnapshot, Op } from '../../edit/types'
import type { PdfOpenedDocument } from '../../view'
import {
  deleteMarkupOps,
  liveSavedMarkups,
  markupColorOf,
  markupTypeOf,
  type MarkupMatch,
  type MarkupWorld,
} from './markupOps'
import { shownAuthor } from './authorName'
import { findNoteLinks } from './noteLink'
import { NOTE_DEFAULT_COLOR, noteDeleteOps, pageThreads } from './noteOps'
import { runPdfPoint, textRunsOf, type PdfTextStyleLike, type TextRun } from './textRuns'

/** What the list reads of one page (see `createAnnotListLoader`). */
export interface AnnotListPage {
  readonly saved: PageSavedAnnots
  /** The page's text runs; undefined while not read (rows then carry no text). */
  readonly runs: readonly TextRun[] | undefined
  /** /T of the saved annotations by object number (markups have none in PageSavedAnnots). */
  readonly authors: ReadonlyMap<number, string>
  /** The saved text boxes (FreeText) of the page; undefined reads as none. */
  readonly freeTexts?: readonly SavedFreeTextItem[]
}

/** A text box saved in the file, as the list reads it from PDF.js. */
export interface SavedFreeTextItem {
  /** What a delete needs to find it again at save time (contents = /Contents). */
  readonly annot: SavedDrawnAnnot & { readonly type: 'freetext'; readonly contents: string }
  /** The text color (/DA), when PDF.js reads one. */
  readonly color?: Rgb
}

/** A text box not saved yet (a pending `freetext` drawing). */
type PendingFreeText = Extract<DrawingInput, { kind: 'freetext' }>

export interface AnnotListRow {
  /**
   * Stable key: 'm:S<objNum>' / 'm:P<id>' for markups, 'n:<thread key>' for notes,
   * 'f:S<objNum>' / 'f:P<drawing id>' for text boxes.
   */
  readonly id: string
  readonly pageIndex: number
  readonly kind: MarkupType | 'note' | 'freetext'
  readonly color: Rgb
  /**
   * The marked text, or a text box's first line; null for notes, area highlights,
   * pages whose text is not read and empty text boxes.
   */
  readonly text: string | null
  /** A one-quad highlight over no text: shown as a picture area. */
  readonly area: boolean
  /** The note's text (a linked note, a markup's own comment, or a plain note). */
  readonly noteContents?: string
  readonly author?: string
  /** A highlight + note pair shown as one row. */
  readonly linked: boolean
  /** PDF-space bounds for scrolling to the item: [x1, y1, x2, y2]. */
  readonly rect: [number, number, number, number]
  /** The markup of the row, if any. */
  readonly markup?: MarkupMatch
  /** The note thread root of the row (a linked note or a plain note). */
  readonly note?: NoteThreadItem
  /** Replies to a commented saved markup (the comment itself lives on the markup). */
  readonly commentReplies?: readonly NoteThreadItem[]
  /** The text box of the row: saved in the file, or a pending drawing by its id. */
  readonly freeText?:
    | { readonly saved: SavedFreeTextItem['annot']; readonly moved: boolean }
    | { readonly pendingId: string }
}

export interface AnnotListInput {
  readonly edits: EditSnapshot
  /** Pages read so far, by original page index. */
  readonly pages: ReadonlyMap<number, AnnotListPage>
  /** Pages marked for deletion (default: the edits' deleted pages). */
  readonly deletedPages?: ReadonlySet<number>
  /** Display order of original pages (default: the edits' page order, else ascending). */
  readonly pageOrder?: readonly number[]
}

const boundsOf = (quads: readonly number[][]): [number, number, number, number] => {
  const rects = quads.map((q) => quadToRect([...q]))
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ]
}

const inside = (r: readonly number[], x: number, y: number): boolean =>
  x >= r[0]! && x <= r[2]! && y >= r[1]! && y <= r[3]!

/** The characters whose middles lie in one of the quads, in content order. */
export function markupText(quads: readonly number[][], runs: readonly TextRun[]): string {
  const rects = quads.map((q) => quadToRect([...q]))
  let text = ''
  for (const run of runs) {
    const n = run.str.length
    let piece = ''
    for (let i = 0; i < n; i++) {
      const [x, y] = runPdfPoint(run, ((i + 0.5) * run.width) / n, run.ascent - run.height / 2)
      if (rects.some((r) => inside(r, x, y))) piece += run.str[i]
    }
    if (piece) text += (text && run !== runs[0] ? ' ' : '') + piece
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** Whether any text run's box meets the rectangle. */
function touchesText(rect: readonly number[], runs: readonly TextRun[]): boolean {
  return runs.some((run) => {
    const corners = [
      runPdfPoint(run, 0, run.ascent),
      runPdfPoint(run, run.width, run.ascent),
      runPdfPoint(run, 0, run.ascent - run.height),
      runPdfPoint(run, run.width, run.ascent - run.height),
    ]
    const xs = corners.map((c) => c[0])
    const ys = corners.map((c) => c[1])
    return (
      Math.max(...xs) > rect[0]! &&
      Math.min(...xs) < rect[2]! &&
      Math.max(...ys) > rect[1]! &&
      Math.min(...ys) < rect[3]!
    )
  })
}

const markupKey = (m: MarkupMatch): string =>
  'pending' in m ? `m:P${m.pending.id}` : `m:S${m.saved.objNum}`

/** An author worth listing: not empty and not the PC default name (authorName.ts). */
const nonEmpty = (s: string | undefined): string | undefined => shownAuthor(s) ?? undefined

function pageRows(
  edits: EditSnapshot,
  pageIndex: number,
  page: AnnotListPage | undefined,
): AnnotListRow[] {
  const world: MarkupWorld = { edits, saved: () => page?.saved.markups ?? [] }
  const markups: MarkupMatch[] = [
    ...edits.markups.filter((m) => m.pageIndex === pageIndex).map((m) => ({ pending: m })),
    ...liveSavedMarkups(world, pageIndex).map((a) => ({ saved: a })),
  ]
  const roots = pageThreads(edits, pageIndex, page?.saved.notes ?? [])
  const comments = new Map<number, NoteThreadItem>()
  const plainNotes: NoteThreadItem[] = []
  for (const root of roots) {
    if (root.saved && root.saved.type !== 'note') comments.set(root.saved.objNum, root)
    else plainNotes.push(root)
  }
  const links = findNoteLinks(markups, plainNotes)
  const linkedNote = new Map(links.map((l) => [l.markup, l.note]))
  const linkedNotes = new Set(links.map((l) => l.note))
  const runs = page?.runs

  const rows: AnnotListRow[] = markups.map((m) => {
    const quads = 'pending' in m ? m.pending.quads : m.saved.quads
    const rect = boundsOf(quads)
    const kind = markupTypeOf(m)
    const area =
      kind === 'highlight' && quads.length === 1 && runs !== undefined && !touchesText(rect, runs)
    const note = linkedNote.get(m)
    const comment = 'saved' in m ? comments.get(m.saved.objNum) : undefined
    const author = 'saved' in m ? nonEmpty(page?.authors.get(m.saved.objNum)) : undefined
    const noteContents = note?.contents ?? comment?.contents
    return {
      id: markupKey(m),
      pageIndex,
      kind,
      color: [...markupColorOf(m)] as Rgb,
      text: area || runs === undefined ? null : markupText(quads, runs),
      area,
      ...(noteContents !== undefined ? { noteContents } : {}),
      ...((author ?? nonEmpty(note?.author ?? comment?.author))
        ? { author: author ?? nonEmpty(note?.author ?? comment?.author) }
        : {}),
      linked: note !== undefined,
      rect,
      markup: m,
      ...(note ? { note } : {}),
      ...(comment && comment.replies.length > 0 ? { commentReplies: comment.replies } : {}),
    }
  })
  for (const note of plainNotes) {
    if (linkedNotes.has(note)) continue
    const [x, y] = note.at
    const noteAuthor = nonEmpty(note.author)
    rows.push({
      id: `n:${note.key}`,
      pageIndex,
      kind: 'note',
      color: [...(note.color ?? NOTE_DEFAULT_COLOR)] as Rgb,
      text: null,
      area: false,
      noteContents: note.contents,
      ...(noteAuthor ? { author: noteAuthor } : {}),
      linked: false,
      rect: [x, y - 18, x + 20, y],
      note,
    })
  }
  rows.push(...freeTextRows(edits, pageIndex, page))
  return rows.sort((a, b) => b.rect[3] - a.rect[3] || a.rect[0] - b.rect[0])
}

/** The first line of a text box that has any text; null when it is blank. */
export function firstTextLine(text: string): string | null {
  for (const line of text.split(/\r\n|\r|\n/)) {
    const shown = line.replace(/\s+/g, ' ').trim()
    if (shown) return shown
  }
  return null
}

const normRect = (r: readonly number[]): [number, number, number, number] => [
  Math.min(r[0]!, r[2]!),
  Math.min(r[1]!, r[3]!),
  Math.max(r[0]!, r[2]!),
  Math.max(r[1]!, r[3]!),
]

/**
 * The text-box rows of a page: the saved ones no pending delete or rewrite holds (a
 * pending move shifts the place), then the pending ones (a rewrite's new box among
 * them).
 */
function freeTextRows(
  edits: EditSnapshot,
  pageIndex: number,
  page: AnnotListPage | undefined,
): AnnotListRow[] {
  const deleted = new Set(edits.annotDeletes.map((d) => savedAnnotKey(d.annot)))
  const moves = new Map((edits.annotMoves ?? []).map((m) => [savedAnnotKey(m.annot), m]))
  const rows: AnnotListRow[] = []
  for (const item of page?.freeTexts ?? []) {
    const key = savedAnnotKey(item.annot)
    if (deleted.has(key)) continue
    const move = moves.get(key)
    const [x1, y1, x2, y2] = normRect(item.annot.rect)
    const dx = move?.dx ?? 0
    const dy = move?.dy ?? 0
    const author = nonEmpty(page?.authors.get(item.annot.objNum))
    rows.push({
      id: `f:S${item.annot.objNum}`,
      pageIndex,
      kind: 'freetext',
      color: [...(item.color ?? [0, 0, 0])] as Rgb,
      text: firstTextLine(item.annot.contents),
      area: false,
      ...(author ? { author } : {}),
      linked: false,
      rect: [x1 + dx, y1 + dy, x2 + dx, y2 + dy],
      freeText: { saved: item.annot, moved: move !== undefined },
    })
  }
  for (const d of edits.drawings) {
    if (d.input.kind !== 'freetext' || d.input.pageIndex !== pageIndex) continue
    const box: PendingFreeText = d.input
    rows.push({
      id: `f:P${d.id}`,
      pageIndex,
      kind: 'freetext',
      color: [...box.color] as Rgb,
      text: firstTextLine(box.text),
      area: false,
      linked: false,
      rect: normRect(box.rect),
      freeText: { pendingId: d.id },
    })
  }
  return rows
}

/** The rows of the list, in page order and top to bottom within a page. */
export function collectAnnotList(input: AnnotListInput): AnnotListRow[] {
  const { edits } = input
  const deleted = input.deletedPages ?? edits.deleted
  const pageSet = new Set<number>(input.pages.keys())
  for (const m of edits.markups) pageSet.add(m.pageIndex)
  for (const d of edits.drawings) {
    if (d.input.kind === 'note' || d.input.kind === 'freetext') pageSet.add(d.input.pageIndex)
  }
  const order = input.pageOrder ?? edits.order
  const rank = new Map<number, number>()
  order?.forEach((p, i) => rank.set(p, i))
  const pages = [...pageSet]
    .filter((p) => !deleted.has(p))
    .sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || a - b)
  return pages.flatMap((p) => pageRows(edits, p, input.pages.get(p)))
}

/**
 * The ops deleting what a row stands for (a pair or a thread goes whole). A saved text
 * box with a pending move drops the move first (one pending change per saved
 * annotation); a pending one, a rewrite's new box included, is taken out of the edits
 * (the rewrite's delete then removes the old box alone).
 */
export function annotListDeleteOps(row: AnnotListRow): Op[] {
  if (row.freeText) {
    if ('pendingId' in row.freeText) return [{ op: 'removeDrawing', id: row.freeText.pendingId }]
    const annot = row.freeText.saved
    return [
      ...(row.freeText.moved ? [{ op: 'clearSavedAnnotMove', annot } as Op] : []),
      { op: 'deleteSavedAnnot', annot },
    ]
  }
  if (row.markup) {
    return [
      ...deleteMarkupOps(row.markup),
      ...(row.note ? noteDeleteOps(row.note) : []),
      ...(row.commentReplies ?? []).flatMap(noteDeleteOps),
    ]
  }
  return row.note ? noteDeleteOps(row.note) : []
}

/** The PDF.js annotation fields the author reader needs. */
interface PdfJsAuthorData {
  readonly id?: string
  readonly titleObj?: { readonly str?: string } | null
  readonly title?: string
}

/** The PDF.js annotation fields the text-box reader needs. */
interface PdfJsFreeTextData {
  readonly id?: string
  readonly subtype?: string
  readonly rect?: readonly number[]
  readonly hidden?: boolean
  /** /F */
  readonly annotationFlags?: number
  readonly contentsObj?: { readonly str?: string } | null
  readonly defaultAppearanceData?: { readonly fontColor?: ArrayLike<number> | null } | null
}

/**
 * The saved text boxes (FreeText) of a page, from PDF.js `getAnnotations`. Only ones
 * backed by an object are listed (a delete addresses them by object number); hidden
 * ones are left out.
 */
export function freeTextsOf(annots: readonly unknown[], pageIndex: number): SavedFreeTextItem[] {
  const out: SavedFreeTextItem[] = []
  for (const raw of annots) {
    const a = raw as PdfJsFreeTextData
    if (a.subtype !== 'FreeText' || a.hidden) continue
    const objNum = typeof a.id === 'string' ? /^(\d+)R$/.exec(a.id) : null
    const r = a.rect
    if (!objNum || !r || r.length !== 4 || !r.every((v) => Number.isFinite(v))) continue
    const c = a.defaultAppearanceData?.fontColor
    out.push({
      annot: {
        pageIndex,
        objNum: Number(objNum[1]),
        type: 'freetext',
        rect: [r[0]!, r[1]!, r[2]!, r[3]!],
        contents: a.contentsObj?.str ?? '',
        ...(isLockedAnnot(a.annotationFlags) ? { locked: true as const } : {}),
      },
      ...(c && c.length >= 3 ? { color: [c[0]! / 255, c[1]! / 255, c[2]! / 255] as Rgb } : {}),
    })
  }
  return out
}

/** /T of each saved annotation of a page by object number, from PDF.js `getAnnotations`. */
export function authorsOf(annots: readonly unknown[]): Map<number, string> {
  const out = new Map<number, string>()
  for (const raw of annots) {
    const a = raw as PdfJsAuthorData
    const objNum = typeof a.id === 'string' ? /^(\d+)R$/.exec(a.id) : null
    const author = a.titleObj?.str ?? a.title ?? ''
    if (objNum && author) out.set(Number(objNum[1]), author)
  }
  return out
}

export interface AnnotListLoader {
  /** A page already read, if any. */
  page(pageIndex: number): AnnotListPage | undefined
  /** Read one page (once; concurrent callers share the read). */
  load(pageIndex: number): Promise<AnnotListPage>
}

/**
 * Reads pages for the list lazily, one page at a time: the saved markups and notes
 * (PC `loadSavedAnnots`), the authors, the saved text boxes, and the text runs. Independent of the
 * highlighter tool's run cache, which drops its runs when the tool goes off.
 */
export function createAnnotListLoader(proxy: PdfOpenedDocument['proxy']): AnnotListLoader {
  const done = new Map<number, AnnotListPage>()
  const loads = new Map<number, Promise<AnnotListPage>>()
  return {
    page: (pageIndex) => done.get(pageIndex),
    load(pageIndex) {
      const have = done.get(pageIndex)
      if (have) return Promise.resolve(have)
      let load = loads.get(pageIndex)
      if (!load) {
        load = (async () => {
          const savedLoad = loadSavedAnnots(proxy, pageIndex)
          let runs: readonly TextRun[] = []
          let authors = new Map<number, string>()
          let freeTexts: SavedFreeTextItem[] = []
          try {
            const page = await proxy.getPage(pageIndex + 1)
            const [content, annots] = await Promise.all([
              page.getTextContent().catch(() => null),
              page.getAnnotations().catch(() => [] as unknown[]),
            ])
            if (content) {
              runs = textRunsOf(
                content.items,
                content.styles as Record<string, PdfTextStyleLike | undefined>,
              )
            }
            authors = authorsOf(annots as unknown[])
            freeTexts = freeTextsOf(annots as unknown[], pageIndex)
          } catch {
            // an unreadable page lists its annotations without text or authors
          }
          const result: AnnotListPage = { saved: await savedLoad, runs, authors, freeTexts }
          done.set(pageIndex, result)
          return result
        })()
        loads.set(pageIndex, load)
      }
      return load
    },
  }
}
