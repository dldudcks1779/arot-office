// Pure model for V7 PDF permanent redaction: geometry conversions across page
// rotations/origin/userUnit, corner resizing, selection/search mark builders,
// 500-region cap handling, and sequential page-by-page search with cancellation.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { foldCase, isWordChar } from '@genoffice/ui'
import {
  geomDispSize,
  pdfRectToCss,
  quadToRect,
  viewToPdf,
  type PageGeom,
} from '../../../../../../../pdf/src/renderer/annotations'
import type { SearchOptions } from '../../../../../../../pdf/src/renderer/search'
import type { RedactionInput } from '../../edit/types'

export type RedactToolMode = 'text' | 'rect' | 'find'
export type RedactCorner = 'nw' | 'ne' | 'sw' | 'se'
export type PdfRect = [number, number, number, number]

export interface PendingRedactionMark {
  readonly id: string
  readonly pageIndex: number
  /** Normalized PDF user-space rectangle [x1, y1, x2, y2] with x1 < x2 and y1 < y2. */
  readonly rect: PdfRect
  /** Original matched or selected text when available, for residual pre-scan warnings. */
  readonly sourceText?: string
}

export interface RedactFindHit {
  readonly id: string
  readonly pageIndex: number
  readonly rects: readonly PdfRect[]
  readonly excerpt: string
  readonly matchText: string
}

export interface SequentialSearchProgress {
  readonly scanned: number
  readonly total: number
  readonly hitsCount: number
}

export interface SequentialSearchResult {
  readonly hits: readonly RedactFindHit[]
  /** Number of text matches that could not be safely covered by a bounding rectangle. */
  readonly skippedCount: number
  readonly hasTextLayer: boolean
  readonly cancelled: boolean
}

export interface PostApplyResidualHit {
  readonly pageIndex: number
  readonly term: string
}

/** Matches PC RedactionLayer.tsx minimum size in PDF points. */
export const REDACTION_MIN_PTS = 3
/** Minimum touch drag size in CSS px to avoid accidental taps. */
export const REDACTION_MIN_PX = 8
/** Screen left/right edge margin reserved for OS back gestures (design system 5.3). */
export const REDACTION_EDGE_GUARD_PX = 24
/** Matches PC apps/pdf/src/main/redaction.ts MAX_REDACTION_REGIONS. */
export const MAX_REDACTION_REGIONS = 500

export function normalizePdfRect(
  a: readonly [number, number],
  b: readonly [number, number],
): PdfRect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
}

export function clampRectToPage(
  rect: readonly [number, number, number, number],
  geom: PageGeom,
): PdfRect {
  const minX = geom.x0 ?? 0
  const minY = geom.y0 ?? 0
  const maxX = minX + geom.pw
  const maxY = minY + geom.ph
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const x1 = clamp(Math.min(rect[0], rect[2]), minX, maxX)
  const y1 = clamp(Math.min(rect[1], rect[3]), minY, maxY)
  const x2 = clamp(Math.max(rect[0], rect[2]), minX, maxX)
  const y2 = clamp(Math.max(rect[1], rect[3]), minY, maxY)
  return [x1, y1, x2, y2]
}

/** Whether a pointerdown X coordinate sits inside the OS edge-back exclusion strip. */
export function isEdgeGestureStart(clientX: number, viewportWidth: number): boolean {
  if (viewportWidth <= REDACTION_EDGE_GUARD_PX * 2) return false
  return clientX < REDACTION_EDGE_GUARD_PX || clientX > viewportWidth - REDACTION_EDGE_GUARD_PX
}

/** Converts two page-local CSS points into a clamped PDF rect, rejecting tiny drags. */
export function dragPointsToPdfRect(
  geom: PageGeom,
  scale: number,
  fromCss: readonly [number, number],
  toCss: readonly [number, number],
):
  | { readonly ok: true; readonly rect: PdfRect }
  | { readonly ok: false; readonly reason: 'too-small' } {
  const dx = Math.abs(toCss[0] - fromCss[0])
  const dy = Math.abs(toCss[1] - fromCss[1])
  if (dx < REDACTION_MIN_PX || dy < REDACTION_MIN_PX) {
    return { ok: false, reason: 'too-small' }
  }
  const safeScale = scale > 0 ? scale : 1
  const a = viewToPdf(geom, fromCss[0] / safeScale, fromCss[1] / safeScale)
  const b = viewToPdf(geom, toCss[0] / safeScale, toCss[1] / safeScale)
  const rect = clampRectToPage(normalizePdfRect(a, b), geom)
  if (rect[2] - rect[0] < REDACTION_MIN_PTS || rect[3] - rect[1] < REDACTION_MIN_PTS) {
    return { ok: false, reason: 'too-small' }
  }
  return { ok: true, rect }
}

/** Resizes a mark by dragging one visual CSS corner while enforcing minimum dimensions. */
export function resizeMarkCorner(
  geom: PageGeom,
  scale: number,
  rect: readonly [number, number, number, number],
  corner: RedactCorner,
  nextCss: readonly [number, number],
): PdfRect {
  const safeScale = scale > 0 ? scale : 1
  const disp = geomDispSize(geom)
  const maxW = disp.width * safeScale
  const maxH = disp.height * safeScale
  const box = pdfRectToCss(geom, rect, safeScale)
  const minCss = Math.max(REDACTION_MIN_PX, REDACTION_MIN_PTS * safeScale)

  let left = box.left
  let top = box.top
  let right = box.left + box.width
  let bottom = box.top + box.height

  const cx = Math.min(maxW, Math.max(0, nextCss[0]))
  const cy = Math.min(maxH, Math.max(0, nextCss[1]))

  if (corner === 'nw' || corner === 'sw') {
    left = Math.min(cx, right - minCss)
  } else {
    right = Math.max(cx, left + minCss)
  }
  if (corner === 'nw' || corner === 'ne') {
    top = Math.min(cy, bottom - minCss)
  } else {
    bottom = Math.max(cy, top + minCss)
  }

  const a = viewToPdf(geom, left / safeScale, top / safeScale)
  const b = viewToPdf(geom, right / safeScale, bottom / safeScale)
  return clampRectToPage(normalizePdfRect(a, b), geom)
}

/** Converts text-selection quads into pending redaction marks. */
export function selectionQuadsToMarks(
  pageIndex: number,
  quads: readonly (readonly number[])[],
  text: string,
  newId: () => string,
): PendingRedactionMark[] {
  const sourceText = text.trim() || undefined
  const out: PendingRedactionMark[] = []
  for (const quad of quads) {
    const rect = quadToRect([...quad]) as PdfRect
    if (rect[2] - rect[0] < 0.01 || rect[3] - rect[1] < 0.01) continue
    out.push({
      id: newId(),
      pageIndex,
      rect: [
        Math.min(rect[0], rect[2]),
        Math.min(rect[1], rect[3]),
        Math.max(rect[0], rect[2]),
        Math.max(rect[1], rect[3]),
      ],
      ...(sourceText ? { sourceText } : {}),
    })
  }
  return out
}

/** Converts checked find-to-redact hits into pending redaction marks. */
export function findHitsToMarks(
  hits: readonly RedactFindHit[],
  newId: () => string,
): PendingRedactionMark[] {
  const out: PendingRedactionMark[] = []
  for (const hit of hits) {
    const sourceText = hit.matchText.trim() || undefined
    for (const rect of hit.rects) {
      if (rect[2] - rect[0] < 0.01 || rect[3] - rect[1] < 0.01) continue
      out.push({
        id: newId(),
        pageIndex: hit.pageIndex,
        rect: [rect[0], rect[1], rect[2], rect[3]],
        ...(sourceText ? { sourceText } : {}),
      })
    }
  }
  return out
}

/** Appends marks up to the PC MAX_REDACTION_REGIONS cap, reporting any truncated tail. */
export function appendMarksWithCap(
  existing: readonly PendingRedactionMark[],
  incoming: readonly PendingRedactionMark[],
  cap = MAX_REDACTION_REGIONS,
): { readonly marks: PendingRedactionMark[]; readonly added: number; readonly truncated: number } {
  const room = Math.max(0, cap - existing.length)
  const taken = incoming.slice(0, room)
  return {
    marks: [...existing, ...taken],
    added: taken.length,
    truncated: Math.max(0, incoming.length - taken.length),
  }
}

export function countDistinctPages(marks: readonly PendingRedactionMark[]): number {
  return new Set(marks.map((m) => m.pageIndex)).size
}

export function uniqueSourceTerms(marks: readonly PendingRedactionMark[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const mark of marks) {
    const term = mark.sourceText?.trim()
    if (!term) continue
    const key = foldCase(term)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(term)
  }
  return out
}

export function marksToRedactionInputs(marks: readonly PendingRedactionMark[]): RedactionInput[] {
  return marks.map((m) => ({
    pageIndex: m.pageIndex,
    rect: [m.rect[0], m.rect[1], m.rect[2], m.rect[3]],
  }))
}

// ── Sequential page-by-page search (matches PC apps/pdf/src/renderer/search.ts) ──

const CJK_RE =
  /[\u1100-\u11FF\u2E80-\u318F\u31A0-\u31BF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF\u{20000}-\u{2FA1F}]/u

function wordBoundaryOk(text: string, start: number, len: number): boolean {
  const wordChar = (ch: string | undefined): boolean => !!ch && !CJK_RE.test(ch) && isWordChar(ch)
  const left = !wordChar(text[start - 1]) || !wordChar(text[start])
  const right = !wordChar(text[start + len]) || !wordChar(text[start + len - 1])
  return left && right
}

interface RawTextItem {
  str?: string
  transform?: number[]
  width?: number
  height?: number
  hasEOL?: boolean
  fontName?: string
  dir?: string
}

interface TextStyleLike {
  ascent?: number
  descent?: number
  vertical?: boolean
}

interface SpanGeom {
  /** Baseline origin in PDF user space. */
  readonly e: number
  readonly f: number
  /** Unit baseline direction (a/bx, b/bx). */
  readonly ux: number
  readonly uy: number
  /** Unit ascender direction (c/by, d/by). */
  readonly vx: number
  readonly vy: number
  /** Advance width along baseline in PDF user space. */
  readonly w: number
  /** Descender / ascender offsets along (vx, vy). */
  readonly vBot: number
  readonly vTop: number
  /** Matches PC search.ts rotation detection (tilted or flipped baseline). */
  readonly rot: boolean
}

interface IndexedSpan {
  readonly start: number
  readonly end: number
  readonly str: string
  /** Null when transform/size is missing, singular, or vertical writing cannot be covered. */
  readonly geom: SpanGeom | null
}

function computeSpanGeom(
  it: RawTextItem,
  styles: Readonly<Record<string, TextStyleLike | undefined>>,
): SpanGeom | null {
  const t = it.transform
  if (!Array.isArray(t) || t.length < 6 || !t.every(Number.isFinite)) return null
  const style = it.fontName ? styles[it.fontName] : undefined
  if (style?.vertical || it.dir === 'ttb') return null

  const a = t[0]!
  const b = t[1]!
  const c = t[2]!
  const d = t[3]!
  const e = t[4]!
  const f = t[5]!
  const bx = Math.hypot(a, b)
  const by = Math.hypot(c, d)
  const w = it.width ?? 0
  const h = typeof it.height === 'number' && it.height > 0 ? it.height : by
  if (!(bx > 1e-6) || !(by > 1e-6) || !(w > 0) || !(h > 0)) return null

  // Reject singular / collinear matrices that collapse text onto a line.
  const det = Math.abs(a * d - b * c)
  if (!(det > bx * by * 1e-4)) return null

  const ascentRatio =
    typeof style?.ascent === 'number' && Number.isFinite(style.ascent) && style.ascent > 0
      ? style.ascent
      : typeof style?.descent === 'number' && Number.isFinite(style.descent) && style.descent < 0
        ? 1 + style.descent
        : 0.8
  const descentRatio =
    typeof style?.descent === 'number' && Number.isFinite(style.descent) && style.descent < 0
      ? style.descent
      : ascentRatio - 1
  const vTop = Math.max(ascentRatio, 0.82) * h
  const vBot = Math.min(descentRatio, -0.18) * h
  const rot = Math.abs(b) > h * 1e-3 || a < 0 || d < 0

  return {
    e,
    f,
    ux: a / bx,
    uy: b / bx,
    vx: c / by,
    vy: d / by,
    w,
    vBot,
    vTop,
    rot,
  }
}

/** Computes the axis-aligned circumscribing PDF rect of a (possibly rotated) text sub-span. */
function subSpanBoundingRect(geom: SpanGeom, lo: number, hi: number): PdfRect | null {
  const u0 = geom.w * lo
  const u1 = geom.w * hi
  if (!(u1 - u0 > 1e-4)) return null
  const c0x = geom.e + u0 * geom.ux + geom.vBot * geom.vx
  const c0y = geom.f + u0 * geom.uy + geom.vBot * geom.vy
  const c1x = geom.e + u1 * geom.ux + geom.vBot * geom.vx
  const c1y = geom.f + u1 * geom.uy + geom.vBot * geom.vy
  const c2x = geom.e + u0 * geom.ux + geom.vTop * geom.vx
  const c2y = geom.f + u0 * geom.uy + geom.vTop * geom.vy
  const c3x = geom.e + u1 * geom.ux + geom.vTop * geom.vx
  const c3y = geom.f + u1 * geom.uy + geom.vTop * geom.vy
  const x1 = Math.min(c0x, c1x, c2x, c3x)
  const y1 = Math.min(c0y, c1y, c2y, c3y)
  const x2 = Math.max(c0x, c1x, c2x, c3x)
  const y2 = Math.max(c0y, c1y, c2y, c3y)
  if (
    !Number.isFinite(x1) ||
    !Number.isFinite(y1) ||
    !Number.isFinite(x2) ||
    !Number.isFinite(y2)
  ) {
    return null
  }
  if (x2 - x1 < 0.01 || y2 - y1 < 0.01) return null
  return [x1, y1, x2, y2]
}

function rectsIntersect(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
}

async function readPageTextContent(
  page: PDFPageProxy,
): Promise<{ items: RawTextItem[]; styles: Record<string, TextStyleLike | undefined> }> {
  if (typeof ReadableStream !== 'undefined' && Symbol.asyncIterator in ReadableStream.prototype) {
    const content = await page.getTextContent()
    return {
      items: content.items as RawTextItem[],
      styles: (content.styles ?? {}) as Record<string, TextStyleLike | undefined>,
    }
  }
  type Content = Awaited<ReturnType<PDFPageProxy['getTextContent']>>
  const items: RawTextItem[] = []
  const styles: Record<string, TextStyleLike | undefined> = {}
  const reader = (page.streamTextContent() as ReadableStream<Content>).getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      items.push(...(value.items as RawTextItem[]))
      if (value.styles) Object.assign(styles, value.styles)
    }
  } finally {
    reader.releaseLock()
  }
  return { items, styles }
}

function buildExcerpt(text: string, start: number, end: number): string {
  const radius = 26
  const lo = Math.max(0, start - radius)
  const hi = Math.min(text.length, end + radius)
  const prefix = lo > 0 ? '…' : ''
  const suffix = hi < text.length ? '…' : ''
  return `${prefix}${text.slice(lo, hi).replace(/\s+/g, ' ').trim()}${suffix}`
}

/**
 * Scans pages one at a time, cleaning up each PDFPageProxy immediately so large
 * documents stay within mobile memory budgets. Supports AbortSignal cancellation.
 * Computes full-transform circumscribing rects for rotated text and excludes
 * uncoverable matches while counting them in `skippedCount`.
 */
export async function searchPagesSequentially(
  proxy: PDFDocumentProxy,
  query: string,
  options: SearchOptions = {},
  callbacks: {
    readonly signal?: AbortSignal
    readonly onProgress?: (progress: SequentialSearchProgress) => void
  } = {},
): Promise<SequentialSearchResult> {
  const matchCase = options.matchCase ?? false
  const wholeWord = options.wholeWord ?? false
  const q = matchCase ? query : foldCase(query)
  const total = proxy.numPages
  const hits: RedactFindHit[] = []
  let skippedCount = 0
  let hasTextLayer = false
  let hitSeq = 0

  if (!q) {
    return { hits: [], skippedCount: 0, hasTextLayer: true, cancelled: false }
  }

  for (let pageNo = 1; pageNo <= total; pageNo++) {
    if (callbacks.signal?.aborted) {
      return { hits, skippedCount, hasTextLayer, cancelled: true }
    }

    let page: PDFPageProxy | null = null
    try {
      page = await proxy.getPage(pageNo)
      if (callbacks.signal?.aborted) {
        page.cleanup?.()
        return { hits, skippedCount, hasTextLayer, cancelled: true }
      }
      const { items: rawItems, styles } = await readPageTextContent(page)
      let text = ''
      const spans: IndexedSpan[] = []
      for (const it of rawItems) {
        if (typeof it.str !== 'string') continue
        if (it.str.length > 0) {
          spans.push({
            start: text.length,
            end: text.length + it.str.length,
            str: it.str,
            geom: computeSpanGeom(it, styles),
          })
          text += it.str
        }
        if (it.hasEOL) text += '\n'
      }

      if (text.trim().length > 0) hasTextLayer = true

      const hay = matchCase ? text : foldCase(text)
      let from = 0
      while (from < hay.length) {
        const s = hay.indexOf(q, from)
        if (s < 0) break
        if (wholeWord && !wordBoundaryOk(text, s, q.length)) {
          from = s + 1
          continue
        }
        const e = s + q.length
        from = e
        const rects: PdfRect[] = []
        let uncoverable = false
        for (const sp of spans) {
          if (sp.end <= s || sp.start >= e) continue
          const len = sp.end - sp.start
          const sliceStart = Math.max(s, sp.start) - sp.start
          const sliceEnd = Math.min(e, sp.end) - sp.start
          const hasVisibleChars = sp.str.slice(sliceStart, sliceEnd).trim().length > 0
          if (!sp.geom) {
            if (hasVisibleChars) {
              uncoverable = true
              break
            }
            continue
          }
          const rect = subSpanBoundingRect(sp.geom, sliceStart / len, sliceEnd / len)
          if (!rect) {
            if (hasVisibleChars) {
              uncoverable = true
              break
            }
            continue
          }
          rects.push(rect)
        }
        if (uncoverable || rects.length === 0) {
          skippedCount += 1
          continue
        }
        hitSeq += 1
        hits.push({
          id: `hit-${pageNo - 1}-${hitSeq}`,
          pageIndex: pageNo - 1,
          rects,
          excerpt: buildExcerpt(text, s, e),
          matchText: text.slice(s, e),
        })
      }
    } catch {
      // Skip unreadable/damaged pages cleanly without aborting the document scan.
    } finally {
      page?.cleanup?.()
    }

    callbacks.onProgress?.({ scanned: pageNo, total, hitsCount: hits.length })
    if (pageNo % 4 === 0 && pageNo < total) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  return { hits, skippedCount, hasTextLayer, cancelled: false }
}

const TOKEN_RE = /[\p{L}\p{N}]+/gu
const NON_ASCII_RE = /[^\x20-\x7E]/

/**
 * Extracts visible page text intersecting rectangle marks so box-drawn marks
 * also feed the proactive metadata/outline residual scanner (Q2).
 */
export async function extractTermsUnderMarks(
  proxy: PDFDocumentProxy,
  marks: readonly PendingRedactionMark[],
): Promise<string[]> {
  const byPage = new Map<number, PendingRedactionMark[]>()
  for (const mark of marks) {
    const list = byPage.get(mark.pageIndex)
    if (list) list.push(mark)
    else byPage.set(mark.pageIndex, [mark])
  }
  const seen = new Set<string>()
  const out: string[] = []
  const push = (term: string) => {
    const trimmed = term.trim()
    if (!trimmed) return
    const key = foldCase(trimmed)
    if (seen.has(key)) return
    seen.add(key)
    out.push(trimmed)
  }

  for (const [pageIndex, pageMarks] of byPage) {
    if (pageIndex < 0 || pageIndex >= proxy.numPages) continue
    let page: PDFPageProxy | null = null
    try {
      page = await proxy.getPage(pageIndex + 1)
      const { items, styles } = await readPageTextContent(page)
      const positioned: { str: string; geom: SpanGeom; fullRect: PdfRect }[] = []
      for (const it of items) {
        if (typeof it.str !== 'string' || it.str.length === 0) continue
        const geom = computeSpanGeom(it, styles)
        if (!geom) continue
        const fullRect = subSpanBoundingRect(geom, 0, 1)
        if (!fullRect) continue
        positioned.push({ str: it.str, geom, fullRect })
      }
      for (const mark of pageMarks) {
        const pieces: string[] = []
        for (const item of positioned) {
          if (!rectsIntersect(item.fullRect, mark.rect)) continue
          const len = item.str.length
          let chunk = ''
          for (let i = 0; i < len; i++) {
            const charRect = subSpanBoundingRect(item.geom, i / len, (i + 1) / len)
            if (charRect && rectsIntersect(charRect, mark.rect)) {
              chunk += item.str[i]
            }
          }
          if (chunk.trim()) pieces.push(chunk.trim())
        }
        const combined = pieces.join(' ').replace(/\s+/g, ' ').trim()
        if (!combined) continue
        push(combined)
        for (const match of combined.matchAll(TOKEN_RE)) {
          const token = match[0]
          if (NON_ASCII_RE.test(token) ? token.length >= 2 : token.length >= 3) {
            push(token)
          }
        }
      }
    } catch {
      // Best-effort extraction; never block confirmation if a page cannot be inspected.
    } finally {
      page?.cleanup?.()
    }
  }
  return out
}

/**
 * Re-checks the newly saved redacted document on every marked page for any
 * `sourceText` that survived redaction so the UI can warn the user clearly.
 */
export async function findRemainingTextOnPages(
  proxy: PDFDocumentProxy,
  marks: readonly PendingRedactionMark[],
): Promise<PostApplyResidualHit[]> {
  const termsByPage = new Map<number, { raw: string; folded: string; compact: string }[]>()
  const seenPerPage = new Map<number, Set<string>>()

  for (const mark of marks) {
    const raw = mark.sourceText?.trim()
    if (!raw) continue
    const folded = foldCase(raw)
    const compact = foldCase(raw.replace(/\s+/g, ' '))
    let seen = seenPerPage.get(mark.pageIndex)
    if (!seen) {
      seen = new Set()
      seenPerPage.set(mark.pageIndex, seen)
    }
    if (seen.has(folded)) continue
    seen.add(folded)
    const list = termsByPage.get(mark.pageIndex) ?? []
    list.push({ raw, folded, compact })
    termsByPage.set(mark.pageIndex, list)
  }

  const hits: PostApplyResidualHit[] = []
  const pageIndices = [...termsByPage.keys()].sort((a, b) => a - b)
  for (const pageIndex of pageIndices) {
    if (pageIndex < 0 || pageIndex >= proxy.numPages) continue
    let page: PDFPageProxy | null = null
    try {
      page = await proxy.getPage(pageIndex + 1)
      const { items } = await readPageTextContent(page)
      let text = ''
      for (const it of items) {
        if (typeof it.str === 'string' && it.str.length > 0) text += it.str
        if (it.hasEOL) text += '\n'
      }
      const hay = foldCase(text)
      const hayCompact = foldCase(text.replace(/\s+/g, ' '))
      for (const term of termsByPage.get(pageIndex) ?? []) {
        if (hay.includes(term.folded) || (term.compact && hayCompact.includes(term.compact))) {
          hits.push({ pageIndex, term: term.raw })
        }
      }
    } catch {
      // Skip unreadable pages cleanly.
    } finally {
      page?.cleanup?.()
    }
  }
  return hits
}
