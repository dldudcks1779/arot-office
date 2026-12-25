/**
 * Find and replace over the page text: search hits → pending text edits.
 *
 * A PDF has no paragraphs to retype into. The engine rewrites whole text objects, and
 * producers cut those differently: one object per line, per word, or per glyph. So a
 * hit is planned in three steps:
 *
 * 1. A replacement as wide as the words it replaces touches only those words. One of
 *    another width takes the rest of its line along, which the engine moves over
 *    glyph by glyph where it can (text-edit.ts `buildKeepPlan`).
 * 2. The engine's dry-run says which objects each piece really rewrites. Pieces inside
 *    one object become one edit of it: the save applies a single edit per object.
 * 3. Pieces that turn out to share an object are joined and tried again.
 *
 * Nothing here writes state; the caller queues the returned edits as one undo step.
 */
import type { TextEditInput, TextEditValidation } from '../shared/ipc'
import type { IndexedItem, PageEntry, SearchIndex, SearchMatch } from './search'
import { patchPendingEdits, resolveTextEdit } from './text-edit-preview'
import type { FragmentRun, LocalTextEdit, ReplacedSpan } from './text-edit-preview'

type Rect = [number, number, number, number]

export interface ReplacePlan {
  /** The pending edits with the replacements in (the same array when nothing changed) */
  edits: LocalTextEdit[]
  /** Ids of the edits that are new or rewritten */
  changed: string[]
  /** Hits that now have a pending replacement */
  replaced: number
  /** Hits left alone: text of a page picture, a paragraph with its own unsaved edit,
      or text the engine cannot find again */
  skipped: number
  /** Pages where a replacement made a line reach the text beside it or past the page's text */
  tightPages: number[]
}

export interface ReplaceDeps {
  validate(edits: TextEditInput[]): Promise<TextEditValidation[]>
  /** Width of a text in any one fixed font; only ratios are used */
  measure(text: string): number
  newId(): string
  /** Left and right edge of a page in PDF space, when known */
  pageSpan?(pageIndex: number): readonly [number, number] | undefined
}

/** Gap (in line heights) that ends a line segment: a column gutter or a table cell */
const SEGMENT_GAP = 1.2
/** Width change (in line heights) small enough to leave the rest of the line where it is */
const SAME_WIDTH = 0.08
/** Pieces only ever grow (joined or widened), so this ends early; a guard, not a limit */
const MAX_ROUNDS = 12

const key = (pageIndex: number, start: number) => `${pageIndex}:${start}`

/** The hits that have no pending replacement yet */
export function withoutReplaced<M extends SearchMatch>(
  edits: readonly LocalTextEdit[],
  matches: M[],
): M[] {
  const done = new Map<number, ReplacedSpan[]>()
  for (const e of edits) {
    if (!e.replaced) continue
    done.set(e.input.pageIndex, [...(done.get(e.input.pageIndex) ?? []), ...e.replaced.spans])
  }
  if (done.size === 0) return matches
  return matches.filter(
    (m) => !done.get(m.pageIndex)?.some((s) => s.start < m.end && m.start < s.end),
  )
}

/** A stretch of the page text. A line is a list of them: a producer may draw the Latin
    words of a Korean line elsewhere in the stream, so neighbours on the page are not
    always neighbours in the text. */
type Chunk = [start: number, end: number]

interface Line {
  /** The line from the hit on, left to right */
  tail: Chunk[]
  /** The same line from its beginning */
  whole: Chunk[]
  right: number
  /** Left edge of the next text on the same row, when there is one */
  nextLeft?: number
}

const sameRow = (a: IndexedItem, b: IndexedItem) =>
  Math.abs(a.y - b.y) <= Math.max(a.h, b.h) * 0.4 && Math.min(a.h, b.h) > 0

/** The visual line around a hit, by position: it ends at a wide gap (a column, a cell) */
function lineAround(entry: PageEntry, start: number, end: number): Line | null {
  const blank = (it: IndexedItem) => entry.text.slice(it.start, it.end).trim() === ''
  const own = entry.items.filter((it) => it.end > start && it.start < end && !blank(it))
  const head = own[0]
  if (!head || own.some((it) => it.rot || !sameRow(head, it))) return null
  const row = entry.items
    .filter((it) => !it.rot && !blank(it) && !own.includes(it) && sameRow(head, it))
    .sort((a, b) => a.x - b.x)
  const last = own[own.length - 1]!
  const fits = (gap: number) => gap <= head.h * SEGMENT_GAP && gap >= -head.h * 0.5
  const after: IndexedItem[] = []
  let right = last.x + last.w
  let nextLeft: number | undefined
  for (const it of row) {
    if (it.x < last.x + last.w / 2) continue
    if (!fits(it.x - right)) {
      if (it.x > right) nextLeft = it.x
      break
    }
    after.push(it)
    right = Math.max(right, it.x + it.w)
  }
  const before: IndexedItem[] = []
  let left = head.x
  for (const it of row.reverse()) {
    if (it.x + it.w > head.x + head.w / 2) continue
    if (!fits(left - (it.x + it.w))) break
    before.unshift(it)
    left = Math.min(left, it.x)
  }
  const chunks = (items: IndexedItem[]): Chunk[] => items.map((it) => [it.start, it.end])
  const rest: Chunk = [Math.max(start, head.start), Math.max(end, last.end)]
  return {
    tail: joinChunks(entry, [rest, ...chunks(after)]),
    whole: joinChunks(entry, [
      ...chunks(before),
      [Math.min(start, head.start), rest[1]],
      ...chunks(after),
    ]),
    right,
    ...(nextLeft === undefined ? {} : { nextLeft }),
  }
}

/** Chunks in page order, those with only spaces between them in the text made one */
function joinChunks(entry: PageEntry, chunks: Chunk[]): Chunk[] {
  const out: Chunk[] = []
  for (const [a, b] of chunks) {
    const prev = out[out.length - 1]
    if (prev && a >= prev[1] && /^[^\S\n]*$/.test(entry.text.slice(prev[1], a))) prev[1] = b
    else out.push([a, b])
  }
  return out
}

const within = (chunks: Chunk[], s: { start: number; end: number }) =>
  chunks.some(([a, b]) => s.start >= a && s.end <= b)

/** Bounds and text height of a span of the page text (linear inside an item) */
function spanBox(entry: PageEntry, start: number, end: number): { rect: Rect; h: number } | null {
  const rect: Rect = [Infinity, Infinity, -Infinity, -Infinity]
  let h = 0
  for (const it of entry.items) {
    if (it.end <= start || it.start >= end) continue
    if (entry.text.slice(Math.max(start, it.start), Math.min(end, it.end)).trim() === '') continue
    const len = it.end - it.start
    rect[0] = Math.min(rect[0], it.x + (it.w * (Math.max(start, it.start) - it.start)) / len)
    rect[2] = Math.max(rect[2], it.x + (it.w * (Math.min(end, it.end) - it.start)) / len)
    rect[1] = Math.min(rect[1], it.y)
    rect[3] = Math.max(rect[3], it.y + it.h)
    h = Math.max(h, it.h)
  }
  return h > 0 && rect[2] - rect[0] >= 0.01 ? { rect, h } : null
}

interface Piece {
  pageIndex: number
  /** The text it rewrites, left to right */
  chunks: Chunk[]
  /** Replacements inside the chunks, in text order */
  spans: ReplacedSpan[]
  tight: boolean
}

const chunkLength = (chunks: Chunk[]) => chunks.reduce((n, [a, b]) => n + b - a, 0)

/** The next larger stretch to try when the engine cannot find a piece: to the end of the
    line, then the whole line. pdf.js positions are estimated inside a text item, so a
    short piece of a long item can land beside the object that draws it. */
function wider(index: SearchIndex, p: Piece): Piece | null {
  const hit = p.spans[0]!
  const line = lineAround(index[p.pageIndex]!, hit.start, hit.end)
  if (!line) return null
  for (const chunks of [line.tail, line.whole]) {
    if (chunkLength(chunks) <= chunkLength(p.chunks)) continue
    if (p.spans.every((s) => within(chunks, s))) return { ...p, chunks }
  }
  return null
}

const pieceInput = (entry: PageEntry, p: Piece): TextEditInput | null => {
  let rect: Rect | null = null
  let fontSize = 0
  let oldText = ''
  let newText = ''
  for (const [start, end] of p.chunks) {
    const box = spanBox(entry, start, end)
    if (!box) continue
    // words drawn apart in the stream have no space of their own between them
    const gap = rect && box.rect[0] - rect[2] > box.h * 0.15 ? ' ' : ''
    oldText += gap + entry.text.slice(start, end)
    newText += gap
    let at = start
    for (const s of p.spans) {
      if (s.start < start || s.end > end) continue
      newText += entry.text.slice(at, s.start) + s.text
      at = s.end
    }
    newText += entry.text.slice(at, end)
    rect = rect ? unionRect(rect, box.rect) : box.rect
    fontSize = Math.max(fontSize, box.h)
  }
  return rect ? { pageIndex: p.pageIndex, rect, oldText, newText, fontSize } : null
}

/** Estimated change of a hit's width, in page units */
const growth = (entry: PageEntry, s: ReplacedSpan, measure: ReplaceDeps['measure']): number => {
  const box = spanBox(entry, s.start, s.end)
  if (!box) return 0
  const before = measure(entry.text.slice(s.start, s.end))
  if (!(before > 0)) return 0
  return (box.rect[2] - box.rect[0]) * (measure(s.text) / before - 1)
}

/** How far right a line may reach: the page's widest line, or a right margin as wide as
    the left one when every line is shorter than that */
function rightLimit(entry: PageEntry, page: readonly [number, number] | undefined): number {
  let left = Infinity
  let right = -Infinity
  for (const it of entry.items) {
    if (it.rot || entry.text.slice(it.start, it.end).trim() === '') continue
    left = Math.min(left, it.x)
    right = Math.max(right, it.x + it.w)
  }
  return page ? Math.min(page[1], Math.max(right, page[1] - (left - page[0]))) : right
}

/** One page's hits as pieces of lines (step 1) */
function piecesOf(
  entry: PageEntry,
  pageIndex: number,
  spans: ReplacedSpan[],
  deps: ReplaceDeps,
): Piece[] {
  const out: Piece[] = []
  const limit = rightLimit(entry, deps.pageSpan?.(pageIndex))
  const taken = new Set<ReplacedSpan>()
  for (const s of spans) {
    if (taken.has(s)) continue
    const own: Piece = { pageIndex, chunks: [[s.start, s.end]], spans: [s], tight: false }
    out.push(own)
    const h = spanBox(entry, s.start, s.end)?.h ?? 0
    const line = lineAround(entry, s.start, s.end)
    if (!line || Math.abs(growth(entry, s, deps.measure)) <= h * SAME_WIDTH) continue
    // the rest of the line moves, and takes the later hits of that line along
    own.chunks = line.tail
    own.spans = spans.filter((x) => !taken.has(x) && within(line.tail, x))
    for (const x of own.spans) taken.add(x)
    const right = line.right + own.spans.reduce((sum, x) => sum + growth(entry, x, deps.measure), 0)
    own.tight =
      right > line.right &&
      ((line.nextLeft !== undefined && right > line.nextLeft - h * 0.1) || right > limit + h * 0.5)
  }
  return out
}

interface Claim {
  pieces: Piece[]
  /** Objects the edit rewrites, as their joint bounds */
  bounds: Rect
  run?: FragmentRun
  input: TextEditInput
  baseColor?: [number, number, number]
  fragments: FragmentRun[]
}

/** Two claims rewrite a common object: same row, and more than touching sideways */
const collide = (a: Rect, b: Rect): boolean => {
  const dx = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
  const dy = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
  return dx > 0.5 && dy > Math.min(a[3] - a[1], b[3] - b[1]) * 0.5
}

const unionRect = (a: readonly number[], b: readonly number[]): Rect => [
  Math.min(a[0]!, b[0]!),
  Math.min(a[1]!, b[1]!),
  Math.max(a[2]!, b[2]!),
  Math.max(a[3]!, b[3]!),
]

/** The edit of one whole object (or joined objects) with every fragment of it replaced */
const runInput = (fragments: FragmentRun[], first: TextEditInput): TextEditInput => {
  const sorted = [...fragments].sort((a, b) => a.start - b.start)
  const run = sorted[0]!
  let newText = ''
  let at = 0
  for (const f of sorted) {
    newText += run.oldText.slice(at, f.start) + f.newText.slice(f.start, f.newEnd)
    at = f.oldEnd
  }
  newText += run.oldText.slice(at)
  return {
    pageIndex: first.pageIndex,
    // x: the whole run; y: the layout box (the preview draws a line box)
    rect: [
      Math.min(first.rect[0], run.bounds[0]),
      first.rect[1],
      Math.max(first.rect[2], run.bounds[2]),
      first.rect[3],
    ],
    oldText: run.oldText,
    newText,
    fontSize: first.fontSize,
  }
}

const squash = (text: string) => text.normalize('NFKC').replace(/\s+/g, '')

/**
 * Whether the stretch the engine picked inside a text object is this very hit. The
 * engine estimates positions inside an object, and a word can stand in it several times;
 * rewriting another one of them would put the new text in the wrong place. What stands
 * around the hit on the page must agree with what stands around it in the object.
 */
function pickedHere(entry: PageEntry, piece: Piece, run: FragmentRun): boolean {
  const first = piece.chunks[0]!
  const last = piece.chunks[piece.chunks.length - 1]!
  const line = lineAround(entry, piece.spans[0]!.start, piece.spans[0]!.end)
  const read = (chunks: Chunk[], from: number, to: number) =>
    squash(
      chunks
        .map(([a, b]) => entry.text.slice(Math.max(a, from), Math.max(a, Math.min(b, to))))
        .join(''),
    )
  // without a line (tilted text) only the text right beside the hit can be compared
  const row: Chunk[] = line?.whole ?? [
    [entry.text.lastIndexOf('\n', first[0] - 1) + 1, (entry.text + '\n').indexOf('\n', last[1])],
  ]
  const i = row.findIndex(([a, b]) => first[0] >= a && first[0] < b)
  const j = row.findIndex(([a, b]) => last[1] > a && last[1] <= b)
  if (i < 0 || j < 0) return false
  const before = read(row.slice(0, i), 0, Infinity) + read([row[i]!], 0, first[0])
  const after = read([row[j]!], last[1], Infinity) + read(row.slice(j + 1), 0, Infinity)
  const head = squash(run.oldText.slice(0, run.start))
  const tail = squash(run.oldText.slice(run.oldEnd))
  // an object can reach past the line as pdf.js cuts it, and the other way round
  const agrees = (a: string, b: string) => a.startsWith(b) || b.startsWith(a)
  const flip = (t: string) => [...t].reverse().join('')
  return agrees(flip(before), flip(head)) && agrees(after, tail)
}

const sameRun = (a: FragmentRun, b: FragmentRun): boolean =>
  a.oldText === b.oldText && a.bounds.every((v, i) => Math.abs(v - b.bounds[i]!) < 0.01)

/** Steps 2 and 3 for a set of pieces: the edits they become, and the pieces that failed */
async function claimsOf(
  index: SearchIndex,
  start: Piece[],
  deps: ReplaceDeps,
): Promise<{ claims: Claim[]; failed: Piece[] }> {
  const claims: Claim[] = []
  const failed: Piece[] = []
  let todo = start
  const retry = (piece: Piece) => {
    const next = wider(index, piece)
    if (next) todo.push(next)
    else failed.push(piece)
  }
  for (let round = 0; todo.length > 0; round++) {
    if (round >= MAX_ROUNDS) {
      failed.push(...todo)
      break
    }
    const asked: { piece: Piece; input: TextEditInput }[] = []
    for (const piece of todo) {
      const input = pieceInput(index[piece.pageIndex]!, piece)
      if (input) asked.push({ piece, input })
      else failed.push(piece)
    }
    todo = []
    const answers = asked.length > 0 ? await deps.validate(asked.map((a) => a.input)) : []
    for (const [i, { piece, input }] of asked.entries()) {
      const v = answers[i]
      if (!v || v.invisible) {
        failed.push(piece)
        continue
      }
      if (v.reason !== null || (v.run && !pickedHere(index[piece.pageIndex]!, piece, v.run))) {
        retry(piece)
        continue
      }
      const bounds = (v.run?.bounds ?? v.bounds ?? input.rect) as Rect
      const twin = v.run && claims.find((c) => c.run && sameRun(c.run, v.run!) && onPage(c, piece))
      if (twin) {
        // never two replacements for one place
        if (twin.fragments.some((f) => f.start < v.run!.oldEnd && v.run!.start < f.oldEnd)) {
          retry(piece)
          continue
        }
        twin.pieces.push(piece)
        twin.fragments.push(v.run!)
        continue
      }
      const clash = claims.find((c) => onPage(c, piece) && collide(c.bounds, bounds))
      if (clash) {
        claims.splice(claims.indexOf(clash), 1)
        todo.push(joinPieces(index, [...clash.pieces, piece]))
        continue
      }
      claims.push({
        pieces: [piece],
        bounds,
        input,
        ...(v.run ? { run: v.run } : {}),
        ...(v.baseColor ? { baseColor: v.baseColor } : {}),
        fragments: v.run ? [v.run] : [],
      })
    }
    // several joins of one round can overlap each other
    todo = mergeOverlapping(index, todo)
  }
  return { claims, failed }
}

const onPage = (c: Claim, p: Piece) => c.pieces[0]!.pageIndex === p.pageIndex

/** One piece over everything several pieces cover */
function joinPieces(index: SearchIndex, pieces: Piece[]): Piece {
  const { pageIndex } = pieces[0]!
  const entry = index[pageIndex]!
  const merged: Chunk[] = []
  for (const [a, b] of pieces.flatMap((p) => p.chunks).sort((x, y) => x[0] - y[0])) {
    const prev = merged[merged.length - 1]
    if (prev && a <= prev[1]) prev[1] = Math.max(prev[1], b)
    else merged.push([a, b])
  }
  const left = (c: Chunk) => spanBox(entry, c[0], c[1])?.rect[0] ?? 0
  return {
    pageIndex,
    chunks: merged.sort((a, b) => left(a) - left(b)),
    spans: spansOf(pieces),
    tight: pieces.some((p) => p.tight),
  }
}

const spansOf = (pieces: Piece[]): ReplacedSpan[] =>
  [...new Map(pieces.flatMap((p) => p.spans).map((s) => [s.start, s])).values()].sort(
    (a, b) => a.start - b.start,
  )

function mergeOverlapping(index: SearchIndex, pieces: Piece[]): Piece[] {
  const out: Piece[] = []
  for (const p of pieces) {
    const i = out.findIndex(
      (q) =>
        q.pageIndex === p.pageIndex &&
        q.chunks.some(([a, b]) => p.chunks.some(([c, d]) => a < d && c < b)),
    )
    if (i < 0) out.push(p)
    else out[i] = joinPieces(index, [out[i]!, p])
  }
  return out
}

/** Fragment claims widened to the whole object they rewrite, so the preview and the live
    page render show what the save writes; the dry-run must find that object whole. */
async function widen(claims: Claim[], deps: ReplaceDeps): Promise<Set<Claim>> {
  const bad = new Set<Claim>()
  let open = claims.filter((c) => c.run)
  const plain = new Map(open.map((c) => [c, runInput(c.fragments, c.input)]))
  for (const ink of [false, true]) {
    if (open.length === 0) break
    const tries = open.map((c) => {
      const input = plain.get(c)!
      return ink ? { ...input, rect: unionRect(input.rect, c.bounds) } : input
    })
    const answers = await deps.validate(tries)
    const left: Claim[] = []
    for (const [i, c] of open.entries()) {
      const v = answers[i]
      if (!v || v.reason !== null || v.run) {
        left.push(c)
        continue
      }
      c.input = tries[i]!
      if (v.bounds) c.bounds = v.bounds
      if (v.baseColor) c.baseColor = v.baseColor
    }
    open = left
  }
  // a single fragment still saves correctly as it is (only its preview is approximate)
  for (const c of open) if (c.fragments.length > 1) bad.add(c)
  return bad
}

/**
 * Plan `matches` → `replacement` over the pending edits. `pending` is read once at the
 * start; the caller checks that it did not change while the dry-runs ran.
 */
export async function planReplacements(
  index: SearchIndex,
  matches: readonly SearchMatch[],
  replacement: string,
  pending: LocalTextEdit[],
  deps: ReplaceDeps,
): Promise<ReplacePlan & { colors: Map<string, [number, number, number]> }> {
  const colors = new Map<string, [number, number, number]>()
  const wanted = new Set<string>()
  const pages = new Map<number, ReplacedSpan[]>()
  let skipped = 0
  for (const m of withoutReplaced(pending, [...matches])) {
    const entry = index[m.pageIndex]
    if (!entry) continue
    if (entry.text.slice(m.start, m.end) === replacement) continue
    const rect = m.rects.reduce<Rect>(
      (u, r) => unionRect(u, r),
      [Infinity, Infinity, -Infinity, -Infinity],
    )
    // a paragraph with its own unsaved rewrite or move still owns these objects
    const probe = { pageIndex: m.pageIndex, rect, oldText: '', newText: '', fontSize: 1 }
    if ('reason' in resolveTextEdit(pending, probe)) {
      skipped++
      continue
    }
    const span = { start: m.start, end: m.end, text: replacement }
    pages.set(m.pageIndex, [...(pages.get(m.pageIndex) ?? []), span])
    wanted.add(key(m.pageIndex, m.start))
  }
  if (wanted.size === 0) {
    return { edits: pending, changed: [], replaced: 0, skipped, tightPages: [], colors }
  }

  // An earlier replacement of the same page is planned again together with the new ones:
  // both may fall into one text object, which the save can rewrite only once.
  const redone = new Set<LocalTextEdit>()
  for (const e of pending) {
    const spans = pages.get(e.input.pageIndex)
    if (!spans || !e.replaced || e.replaced.newText !== e.input.newText) continue
    redone.add(e)
    spans.push(...e.replaced.spans)
  }
  const pieces: Piece[] = []
  for (const [pageIndex, spans] of pages) {
    spans.sort((a, b) => a.start - b.start)
    pieces.push(...piecesOf(index[pageIndex]!, pageIndex, spans, deps))
  }
  const first = await claimsOf(index, pieces, deps)
  let claims = first.claims
  const bad = await widen(claims, deps)
  claims = claims.filter((c) => !bad.has(c))
  const covered = new Set(
    claims.flatMap((c) => c.pieces.flatMap((p) => p.spans.map((s) => key(p.pageIndex, s.start)))),
  )

  // Hands off what cannot be redone: that edit stays, and what would touch it is left out
  const kept = pending.filter((e) => !redone.has(e))
  for (const e of redone) {
    if (!e.replaced!.spans.every((s) => covered.has(key(e.input.pageIndex, s.start)))) kept.push(e)
  }
  const blockers = kept.filter((e) => !e.scanLayer)
  const edits = pending.filter((e) => kept.includes(e))
  const changed: string[] = []
  let replaced = 0
  const tightPages = new Set<number>()
  let out = edits
  const fresh = (c: Claim) =>
    c.pieces.flatMap((p) => p.spans.filter((s) => wanted.has(key(p.pageIndex, s.start))))
  for (const c of claims) {
    const hits = fresh(c).length
    const { pageIndex } = c.input
    if (
      blockers.some(
        (e) =>
          e.input.pageIndex === pageIndex &&
          collide(unionRect(e.input.rect, e.cover ?? e.input.rect), c.bounds),
      )
    ) {
      continue
    }
    const spans = spansOf(c.pieces)
    const before = [...redone].find((e) =>
      e.replaced!.spans.some(
        (s) => e.input.pageIndex === pageIndex && spans.some((x) => x.start === s.start),
      ),
    )
    // an earlier replacement that came out the same keeps its identity and its preview
    if (hits === 0 && before && before.input.newText === c.input.newText) {
      out = patchPendingEdits(out, before)
      continue
    }
    const id = before && !out.some((e) => e.id === before.id) ? before.id : deps.newId()
    out = patchPendingEdits(out, {
      ...(before?.id === id ? before : {}),
      id,
      input: c.input,
      cover: c.bounds,
      replaced: { spans, newText: c.input.newText },
    })
    if (c.baseColor) colors.set(id, c.baseColor)
    changed.push(id)
    replaced += hits
    if (hits > 0 && c.pieces.some((p) => p.tight)) tightPages.add(pageIndex)
  }
  return {
    edits: out,
    changed,
    replaced,
    skipped: skipped + wanted.size - replaced,
    tightPages: [...tightPages].sort((a, b) => a - b),
    colors,
  }
}
