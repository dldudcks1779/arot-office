/**
 * Korean PII in a PDF: finding candidates and writing the two masked results
 * (spec R3-R7, plan T4).
 *
 * `findPii` reads each page through `pii-boxes.ts` (one JS char per PDFium index,
 * plus the matching ink box), hands the page text to `detectKoreanPii` unchanged and
 * then adds what the detector cannot see: label-adjacent values whose label and value
 * are separated by spaces only (`성 명 : 홍 길 동`), grade/class/number phrases, and the
 * roster names `pii-roster.ts` reads (broken across lines, or without the surname).
 * The answer never carries the page text: only values, character offsets, rectangles
 * and 12 characters of context around each value (spec C7).
 *
 * `maskPii` takes the picked candidates, re-reads the file to prove the offsets still
 * point at the same text, then runs the order the spec fixes (C4): scrub the
 * document-level text a redaction cannot reach, redact in chunks of at most
 * `MAX_REDACTION_REGIONS`, and prove the result clean with `verifyNoResiduals`.
 * The pseudonym text is built from the same picked candidates, using the caller's
 * `PseudonymVault` so one value keeps one marker across every file in a session; a
 * marker table the vault cannot hold (a class number, a drawn value) comes in with
 * `PiiMaskOptions.markers` from the same session. Nothing here writes to disk: bytes
 * go back to the caller.
 */
import { EncryptedPDFError, PDFDocument, PDFName } from 'pdf-lib'
import { detectKoreanPii, type PiiKind, type PrivacyLevel } from '@genoffice/agent-core/pii-rules'
import type { PseudonymVault } from '@genoffice/agent-core/pseudonym-vault'
import {
  hasInkBoxes,
  mergeRects,
  readPageChars,
  rectsForSpan,
  type PageChars,
  type Rect4,
} from './pii-boxes'
import { compileRoster, findRosterSpans, readLabelledValue, type Roster } from './pii-roster'
import {
  matchOffsets,
  scrubAnnotations,
  scrubPdfResiduals,
  verifyNoResiduals,
  type ResidualCounts,
} from './pii-residual'
import { MAX_REDACTION_REGIONS, redactPdf, type RedactionRegion } from './redaction'
import { chainPdfium, loadPdfium, withDocument } from './text-edit'

/** The detector's ten kinds plus the grade/class/number kind this module adds. */
export type PiiCandidateKind = PiiKind | 'classNo'

/** One place on a page: what was found, where, and the rectangles that erase it. */
export interface PiiCandidate {
  /** Stable within one find; later steps hand it back. */
  id: string
  fileId: string
  kind: PiiCandidateKind
  pageIndex: number
  /**
   * Character offsets into that page's text (`[start, end)`). A rectangle the person
   * drew over a picture has no text at all: both are `-1` and `value` is empty.
   */
  start: number
  end: number
  /** The page text exactly as found (never the whole page). */
  value: string
  /** PDF user space rectangles, ready for `redactPdf`. */
  rects: Rect4[]
  /**
   * The rectangle the person drew, in PDF points. `maskPii` erases it as well as the
   * boxes of the characters inside it: on a scanned page the text layer sits over the
   * picture, and the stamp or photo they meant to cover is not a character box. With
   * no text at all it is the candidate's only geometry.
   */
  rect?: Rect4
  /** The person drew this one; it is not a detector hit. */
  direct?: boolean
  /** Up to 12 characters on each side of the value, which itself reads `○○`. */
  context: string
  /** `true` for a label-adjacent value the operator must confirm. */
  weak: boolean
  /** How many places in this file hold the same (canonical) value. */
  occurrences: number
  /**
   * The roster name this place stands for, when the page writes it differently
   * (`김하⏎늘` → `김하늘`). Markers and groups follow the term, so one person keeps one.
   */
  term?: string
  /** A roster name without its surname (`하늘이는`). */
  givenName?: boolean
  /** May well be an ordinary word, or a number of another kind: the review table lists it unticked. */
  doubtful?: boolean
}

/** A page that holds no text layer, so nothing could be found there. */
export interface PiiPageNote {
  pageIndex: number
  reason: 'noText'
}

export interface PiiFindOptions {
  /** Kinds to report; every kind when omitted. Custom terms are always reported. */
  kinds?: readonly PiiCandidateKind[]
  /** Detector level, `standard` when omitted. */
  level?: PrivacyLevel
  /** Roster names to look for (`pii-roster.ts`); reported as `custom`. */
  customTerms?: readonly string[]
  /** Also report `3학년 2반 15번` / `3-2-15` as `classNo`. Off by default. */
  classNo?: boolean
}

export type PiiFindResult =
  | { ok: true; candidates: PiiCandidate[]; pageNotes: PiiPageNote[] }
  | { ok: false; reason: 'form' | 'encrypted' | 'unreadable' }

/** One newly registered marker, in first-registration order. */
export interface PiiMappingEntry {
  marker: string
  value: string
}

export interface PiiMaskCounts extends ResidualCounts {
  /** annotation fields blanked by `scrubAnnotations` */
  annotations: number
  /** redaction rectangles applied to the page content */
  redactions: number
}

export type PiiOutput = 'pdf' | 'text'

/**
 * Marker tables the window keeps for the whole session, so one value keeps one marker
 * across every file: a class number in file 4 must not reuse the marker a different
 * class number got in file 1. `classNo` and a hand-drawn rectangle are not `PiiKind`s,
 * so the shared vault cannot hold them.
 */
export interface PiiMarkerTables {
  classNo: Map<string, string>
  direct: Map<string, string>
}

/** What `erasePii` needs: plain data, so it also travels to a job process. */
export interface PiiEraseOptions {
  /** Which results to build; both when omitted. */
  outputs?: readonly PiiOutput[]
  /**
   * Places of this file the person left unticked. A picked value may still stand there,
   * and only there: without this list the leftover check would fail the file for a
   * choice the person made.
   */
  kept?: readonly PiiCandidate[]
}

export interface PiiMaskOptions extends PiiEraseOptions {
  /** Session-wide marker tables; fresh per call when omitted. */
  markers?: PiiMarkerTables
}

export type PiiEraseResult =
  | {
      ok: true
      pdf?: Uint8Array
      /** The page texts as read, for `finishPiiMask`. */
      texts?: string[]
      counts: PiiMaskCounts
    }
  | PiiMaskFailure

export type PiiMaskResult =
  | {
      ok: true
      pdf?: Uint8Array
      text?: Uint8Array
      mapping: PiiMappingEntry[]
      counts: PiiMaskCounts
    }
  | PiiMaskFailure

export type PiiMaskFailure =
  | { ok: false; reason: 'region-cap'; done: number; total: number }
  | { ok: false; reason: 'residual'; values: string[] }
  | { ok: false; reason: 'blocked'; pageIndex: number; rect: Rect4; values: string[] }
  | { ok: false; reason: 'moved' }

/** What a long-running pass reports. `find`/`check` count pages, `redact` counts calls. */
export interface PiiProgressEvent {
  stage: 'find' | 'check' | 'redact' | 'verify'
  done: number
  total: number
}

export type PiiProgress = (event: PiiProgressEvent) => void

const ALL_PII_KINDS: readonly PiiKind[] = [
  'rrn',
  'phone',
  'email',
  'card',
  'account',
  'bizno',
  'name',
  'address',
  'other_id',
  'custom',
]

/** Kinds whose identity is the digit string, not the typed separators. */
const DIGIT_KINDS: ReadonlySet<PiiCandidateKind> = new Set([
  'rrn',
  'phone',
  'card',
  'bizno',
  'account',
])

/** Header the pseudonym text opens with: what a marker is and what it needs to be undone. */
const PSEUDONYM_TEXT_HEADER =
  '가명 표식({{...}})은 대응표가 있을 때만 원래 값으로 되돌릴 수 있습니다.'

// Same sample-value exclusion the detector applies (detectors-ko.ts), repeated here
// only for the label-adjacent values this module finds itself: a form that prints
// `성명: 홍길동` is showing an example, not a person.
const EXAMPLE_VALUE_RE = /^[○◯〇□■Xx*_\-\s]+$|^\(예시|예시\)|홍길동|OOO|YYYY/

// ── 1. finding ───────────────────────────────────────────────────────────────

function canonicalKey(kind: PiiCandidateKind, value: string): string {
  return `${kind}:${DIGIT_KINDS.has(kind) ? value.replace(/[^0-9]/g, '') : value.trim()}`
}

/** What a value is the same as: the roster's spelling when the page broke it up. */
const identityOf = (candidate: { value: string; term?: string }): string =>
  candidate.term ?? candidate.value

function contextOf(text: string, start: number, end: number): string {
  return `${text.slice(Math.max(0, start - 12), start)}○○${text.slice(end, end + 12)}`
}

function isForm(pdf: PDFDocument): boolean {
  return pdf.catalog.get(PDFName.of('AcroForm')) !== undefined
}

/**
 * Refuse before scanning anything: a form's field values become body text when the
 * copy is made, and encryption must be lifted first (spec R7). pdf-lib answers both
 * questions without touching PDFium.
 */
async function refusalOf(bytes: Uint8Array): Promise<'form' | 'encrypted' | 'unreadable' | null> {
  let pdf: PDFDocument
  try {
    pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false })
  } catch (error) {
    return error instanceof EncryptedPDFError ? 'encrypted' : 'unreadable'
  }
  return isForm(pdf) ? 'form' : null
}

interface PageOptions {
  kinds: ReadonlySet<PiiCandidateKind>
  level: PrivacyLevel
  roster: Roster
  classNo: boolean
}

interface RawSpan {
  kind: PiiCandidateKind
  start: number
  end: number
  weak: boolean
  term?: string
  givenName?: boolean
  doubtful?: boolean
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }): boolean =>
  a.start < b.end && b.start < a.end

const overlapsAny = (
  span: { start: number; end: number },
  others: readonly { start: number; end: number }[],
): boolean => others.some((other) => overlaps(span, other))

// Label-adjacent values: spaces may sit between the label's characters and between
// the value's syllables, and a space (not only a colon) may separate label and value.
const NAME_LABEL_RE = /성\s*명|이\s*름|보\s*호\s*자/g
const ADDRESS_LABEL_RE = /현\s*주\s*소|거\s*주\s*지|주\s*소/g

const VALUE_SEPARATORS = new Set([' ', '\t', ':', '：', '|'])

/** First index after a label's separator run; a line break there means no value. */
function valueStart(text: string, from: number): number {
  let index = from
  while (index < text.length && VALUE_SEPARATORS.has(text[index]!)) index++
  return index
}

/** End of the line that starts at `from`, stopping at a cell or tab boundary too. */
function lineEnd(text: string, from: number): number {
  let index = from
  while (index < text.length) {
    const ch = text[index]!
    if (ch === '\r' || ch === '\n' || ch === '\t' || ch === '|') break
    index++
  }
  return index
}

/**
 * A name is 2-4 Hangul syllables. A form that spreads them out (`홍 길 동`) gets one
 * syllable per token, so single-syllable tokens are gathered up to four; any other
 * token stops the name, which keeps `성명 박영수 연락처 …` at `박영수`.
 */
function nameValueEnd(text: string, start: number): number {
  const segment = text.slice(start, lineEnd(text, start))
  const tokens = [...segment.matchAll(/\S+/g)]
  const first = tokens[0]
  if (!first) return start
  const head = first[0]!
  if (/^[가-힣]{2,4}$/.test(head)) return start + first.index! + head.length
  if (!/^[가-힣]$/.test(head)) return start
  let syllables = 0
  let end = start
  for (const token of tokens) {
    if (!/^[가-힣]$/.test(token[0]!)) break
    if (syllables === 4) break
    syllables++
    end = start + token.index! + token[0]!.length
  }
  return syllables >= 2 ? end : start
}

/** An address runs to the end of its line; a trailing ellipsis means the form cut it. */
function addressValueEnd(text: string, start: number): number {
  let end = lineEnd(text, start)
  for (;;) {
    while (end > start && /\s/.test(text[end - 1]!)) end--
    const cut = text.slice(start, end).search(/(?:…|\.{3,}|·{2,})\s*$/)
    if (cut < 0) return end
    end = start + cut
  }
}

function weakLabelSpans(text: string): RawSpan[] {
  const spans: RawSpan[] = []
  const labels: readonly { re: RegExp; kind: 'name' | 'address' }[] = [
    { re: NAME_LABEL_RE, kind: 'name' },
    { re: ADDRESS_LABEL_RE, kind: 'address' },
  ]
  for (const { re, kind } of labels) {
    for (const match of text.matchAll(re)) {
      const labelEnd = (match.index ?? 0) + match[0].length
      const start = valueStart(text, labelEnd)
      if (start >= text.length || text[start] === '\r' || text[start] === '\n') continue
      const end = kind === 'name' ? nameValueEnd(text, start) : addressValueEnd(text, start)
      if (end - start < 2) continue
      const value = text.slice(start, end)
      if (EXAMPLE_VALUE_RE.test(value)) continue
      if (kind === 'address' && !/[가-힣]/.test(value)) continue
      // A colon or a cell border says a value follows; a bare space also stands in the
      // middle of a sentence (`보호자 연락은 …`).
      const reading =
        kind === 'name' && /^ *$/.test(text.slice(labelEnd, start))
          ? readLabelledValue(value)
          : 'name'
      if (reading === 'word') continue
      spans.push({
        kind,
        start,
        end,
        weak: true,
        ...(reading === 'doubtful' ? { doubtful: true } : {}),
      })
    }
  }
  return spans.sort((a, b) => a.start - b.start || a.end - b.end)
}

// Grade/class/number: one phrase is one place, and `3-2-15` is the compact form.
const CLASS_NO_RE =
  /(\d{1,2})\s*학년(?:\s*(\d{1,2})\s*반)?(?:\s*(\d{1,3})\s*번)?|(\d{1,2})\s*반(?:\s*(\d{1,3})\s*번)?|(\d{1,3})\s*번|(?<!\d)(\d{1,2})-(\d{1,2})-(\d{1,3})(?!\d)/g

function classNoSpans(text: string): RawSpan[] {
  const spans: RawSpan[] = []
  for (const match of text.matchAll(CLASS_NO_RE)) {
    const start = match.index ?? 0
    spans.push({ kind: 'classNo', start, end: start + match[0].length, weak: false })
  }
  return spans
}

/** All places on one page, in reading order, with geometry and context attached. */
function pageCandidates(
  chars: PageChars,
  fileId: string,
  pageIndex: number,
  options: PageOptions,
): RawSpan[] {
  const text = chars.text
  const detected = detectKoreanPii(text, { level: options.level })
  const roster = findRosterSpans(text, options.roster)
  const rosterNames = roster.filter((span) => !span.givenName)
  const spans: RawSpan[] = []

  for (const span of detected) {
    if (!options.kinds.has(span.kind)) continue
    // A label next to a roster name (`성명: 김하늘`) is the same person: the roster's
    // span wins, or that person would get one marker here and another everywhere else.
    if (span.kind === 'name' && overlapsAny(span, rosterNames)) continue
    spans.push({
      kind: span.kind,
      start: span.start,
      end: span.end,
      weak: span.doubtful === true,
      ...(span.doubtful ? { doubtful: true } : {}),
    })
  }

  for (const span of roster) {
    if (overlapsAny(span, spans)) continue
    spans.push({
      kind: 'custom',
      start: span.start,
      end: span.end,
      weak: span.weak,
      ...(text.slice(span.start, span.end) === span.term ? {} : { term: span.term }),
      ...(span.givenName ? { givenName: true } : {}),
      ...(span.doubtful ? { doubtful: true } : {}),
    })
  }

  if (options.kinds.has('name') || options.kinds.has('address')) {
    for (const span of weakLabelSpans(text)) {
      if (overlapsAny(span, detected) || overlapsAny(span, spans)) continue
      if (!options.kinds.has(span.kind)) continue
      spans.push(span)
    }
  }

  if (options.classNo) {
    for (const span of classNoSpans(text)) {
      if (overlapsAny(span, detected) || overlapsAny(span, spans)) continue
      spans.push(span)
    }
  }

  return spans.sort((a, b) => a.start - b.start || a.end - b.end)
}

/**
 * Find PII candidates in a PDF. The page text is dropped as soon as a page is read;
 * the answer carries values, offsets, rectangles and context only.
 */
export async function findPii(
  bytes: Uint8Array,
  fileId: string,
  options: PiiFindOptions = {},
  onProgress?: PiiProgress,
): Promise<PiiFindResult> {
  const refusal = await refusalOf(bytes)
  if (refusal) return { ok: false, reason: refusal }

  const pageOptions: PageOptions = {
    kinds: new Set(options.kinds ?? ALL_PII_KINDS),
    level: options.level ?? 'standard',
    roster: compileRoster(options.customTerms ?? []),
    classNo: options.classNo === true,
  }

  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, bytes, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      const candidates: PiiCandidate[] = []
      const pageNotes: PiiPageNote[] = []
      const totals = new Map<string, number>()

      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const chars = readPageChars(m, doc, pageIndex)
        if (hasInkBoxes(chars)) {
          for (const span of pageCandidates(chars, fileId, pageIndex, pageOptions)) {
            const value = chars.text.slice(span.start, span.end)
            const key = canonicalKey(span.kind, span.term ?? value)
            totals.set(key, (totals.get(key) ?? 0) + 1)
            candidates.push({
              id: `${fileId}:p${pageIndex}:${span.start}-${span.end}:${span.kind}`,
              fileId,
              kind: span.kind,
              pageIndex,
              start: span.start,
              end: span.end,
              value,
              rects: rectsForSpan(chars, span.start, span.end),
              context: contextOf(chars.text, span.start, span.end),
              weak: span.weak,
              occurrences: 1,
              ...(span.term !== undefined ? { term: span.term } : {}),
              ...(span.givenName ? { givenName: true } : {}),
              ...(span.doubtful ? { doubtful: true } : {}),
            })
          }
        } else {
          pageNotes.push({ pageIndex, reason: 'noText' })
        }
        onProgress?.({ stage: 'find', done: pageIndex + 1, total: pageCount })
      }

      for (const candidate of candidates) {
        candidate.occurrences = totals.get(canonicalKey(candidate.kind, identityOf(candidate))) ?? 1
      }
      return { ok: true as const, candidates, pageNotes }
    })
  })
}

// ── 2. masking ───────────────────────────────────────────────────────────────

function zeroCounts(): PiiMaskCounts {
  return {
    info: 0,
    xmp: 0,
    outlines: 0,
    attachments: 0,
    layers: 0,
    pageLabels: 0,
    structTree: 0,
    javascript: 0,
    annotations: 0,
    redactions: 0,
  }
}

function distinctValues(picked: readonly PiiCandidate[]): string[] {
  const seen = new Set<string>()
  const values: string[] = []
  for (const candidate of picked) {
    // A rectangle drawn over a picture has no text: nothing can remain from it.
    if (candidate.value === '') continue
    for (const value of [candidate.value, identityOf(candidate)]) {
      if (seen.has(value)) continue
      seen.add(value)
      values.push(value)
    }
  }
  return values
}

/** What the finished PDF has to prove about the picked values. */
interface LeftoverPlan {
  /** must not be anywhere in the file */
  gone: string[]
  /** may stay, but only as often per page as it stood outside the picked places */
  partial: { value: string; perPage: number[] }[]
}

/**
 * Split the picked values by what may honestly remain. A value stays only where the
 * person unticked it, or where the roster search saw it and knows it is no name: a
 * given name inside an ordinary word (`하늘색`), or a full name that only appears once
 * the space between two words is ignored (`많이 지원` for `이지원`). Any other place left over is one the search missed, so the value goes to
 * `gone` and the file fails as before.
 */
function planLeftovers(
  texts: readonly string[],
  picked: readonly PiiCandidate[],
  kept: readonly PiiCandidate[],
): LeftoverPlan {
  // A wrapped name is checked as the page wrote it and as the roster has it.
  const spellings = (c: PiiCandidate): string[] => [c.value, identityOf(c)]
  const givenNames = new Set(picked.filter((c) => c.givenName).flatMap(spellings))
  const rosterNames = new Set(
    picked.filter((c) => c.kind === 'custom' && !c.direct).flatMap(spellings),
  )
  const acrossWords = (text: string, place: { start: number; end: number }): boolean =>
    /\s/.test(text.slice(place.start, place.end)) && /[가-힣]/.test(text[place.start - 1] ?? '')
  // Same length on purpose: offsets keep pointing at the page text.
  const rest = texts.map((text, pageIndex) => {
    let out = text
    for (const c of picked) {
      if (c.pageIndex !== pageIndex || c.start < 0) continue
      out = out.slice(0, c.start) + '\ufffc'.repeat(c.end - c.start) + out.slice(c.end)
    }
    return out
  })
  const plan: LeftoverPlan = { gone: [], partial: [] }
  for (const value of distinctValues(picked)) {
    const places = rest.map((text) => matchOffsets(text, value))
    const allowed =
      givenNames.has(value) ||
      places.every((found, pageIndex) =>
        found.every(
          (place) =>
            (rosterNames.has(value) && acrossWords(texts[pageIndex]!, place)) ||
            kept.some(
              (c) =>
                c.pageIndex === pageIndex &&
                c.start >= 0 &&
                c.start <= place.start &&
                place.end <= c.end,
            ),
        ),
      )
    if (!allowed || places.every((found) => found.length === 0)) plan.gone.push(value)
    else plan.partial.push({ value, perPage: places.map((found) => found.length) })
  }
  return plan
}

/** Values that stand in the finished PDF more often than the plan allows on a page. */
async function overstayed(pdf: Uint8Array, partial: LeftoverPlan['partial']): Promise<string[]> {
  if (partial.length === 0) return []
  const texts = await chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, pdf, async (doc) =>
      Array.from(
        { length: m._FPDF_GetPageCount(doc) },
        (_, pageIndex) => readPageChars(m, doc, pageIndex).text,
      ),
    )
  })
  return partial
    .filter(
      ({ value, perPage }) =>
        texts.length !== perPage.length ||
        texts.some((text, index) => matchOffsets(text, value).length > perPage[index]!),
    )
    .map(({ value }) => value)
}

interface PageGeometry {
  pageIndex: number
  rects: Rect4[]
}

/** Chunks of at most `MAX_REDACTION_REGIONS` rectangles, pages kept whole where they fit. */
function chunkRegions(pages: readonly PageGeometry[]): RedactionRegion[][] {
  const chunks: RedactionRegion[][] = []
  let current: RedactionRegion[] = []
  for (const page of pages) {
    if (current.length + page.rects.length > MAX_REDACTION_REGIONS && current.length > 0) {
      chunks.push(current)
      current = []
    }
    for (const rect of page.rects) current.push({ pageIndex: page.pageIndex, rect })
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

/** Re-read the file and prove every picked offset still points at its value. */
interface ReRead {
  texts: string[]
  rects: Map<PiiCandidate, Rect4[]>
  pageCount: number
}

async function rereadPages(
  bytes: Uint8Array,
  picked: readonly PiiCandidate[],
  onProgress?: PiiProgress,
): Promise<ReRead | null> {
  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, bytes, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      const texts: string[] = []
      const rects = new Map<PiiCandidate, Rect4[]>()
      let matched = 0
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const chars = readPageChars(m, doc, pageIndex)
        texts.push(chars.text)
        for (const candidate of picked) {
          if (candidate.pageIndex !== pageIndex) continue
          // A hand-drawn rectangle over a picture has no text to check against; the
          // rectangle is the whole geometry and the file is still the same file.
          if (candidate.start < 0) {
            const rect = candidate.rect
            if (!rect) return null
            rects.set(candidate, [rect])
            matched++
            continue
          }
          if (chars.text.slice(candidate.start, candidate.end) !== candidate.value) return null
          const span = rectsForSpan(chars, candidate.start, candidate.end)
          // A rectangle the person drew keeps its own area too: on a scanned page the
          // text layer sits over the picture, and erasing only the character boxes
          // would leave the photo or stamp they meant to cover (spec R4).
          rects.set(candidate, candidate.rect ? mergeRects([candidate.rect, ...span]) : span)
          matched++
        }
        onProgress?.({ stage: 'check', done: pageIndex + 1, total: pageCount })
      }
      return matched === picked.length ? { texts, rects, pageCount } : null
    })
  })
}

/**
 * Narrow a `redactPdf` throw down to one place: try each candidate on the scrubbed
 * bytes alone (the engine fails closed on shared images, Form XObjects and fields).
 */
async function isolateBlocked(
  scrubbed: Uint8Array,
  picked: readonly PiiCandidate[],
  rects: Map<PiiCandidate, Rect4[]>,
): Promise<{ pageIndex: number; rect: Rect4; values: string[] } | null> {
  for (const candidate of picked) {
    const own = rects.get(candidate) ?? candidate.rects
    const rect = own[0]
    if (!rect) continue
    try {
      await redactPdf(scrubbed, [
        { pageIndex: candidate.pageIndex, rect },
        ...own.slice(1).map((extra) => ({ pageIndex: candidate.pageIndex, rect: extra })),
      ])
    } catch {
      const values = candidate.value === '' ? [] : [candidate.value]
      return { pageIndex: candidate.pageIndex, rect, values }
    }
  }
  return null
}

/** A marker from a session table, numbered by how many values that table already holds. */
function tableMarker(
  prefix: string,
  value: string,
  table: Map<string, string>,
  mapping: PiiMappingEntry[],
): string {
  const known = table.get(value)
  if (known !== undefined) return known
  const marker = `{{${prefix}${table.size + 1}}}`
  table.set(value, marker)
  mapping.push({ marker, value })
  return marker
}

function markerFor(
  candidate: PiiCandidate,
  vault: PseudonymVault,
  markers: PiiMarkerTables,
  mapping: PiiMappingEntry[],
): string {
  if (candidate.kind === 'classNo')
    return tableMarker('학급', candidate.value, markers.classNo, mapping)
  // A hand-drawn rectangle is its own kind: `{{직접지정1}}` says the person marked this,
  // not that a roster name was found here (spec R5).
  if (candidate.direct === true)
    return tableMarker('직접지정', candidate.value, markers.direct, mapping)
  const before = vault.size()
  const value = identityOf(candidate)
  const entry = vault.register(candidate.kind, value)
  if (vault.size() > before) mapping.push({ marker: entry.marker, value })
  return entry.marker
}

function pseudonymText(
  texts: readonly string[],
  picked: readonly PiiCandidate[],
  vault: PseudonymVault,
  markers: PiiMarkerTables,
  mapping: PiiMappingEntry[],
): Uint8Array {
  const bodies: string[] = []
  for (let pageIndex = 0; pageIndex < texts.length; pageIndex++) {
    const text = texts[pageIndex]!
    let body = ''
    let cursor = 0
    for (const candidate of picked) {
      if (candidate.pageIndex !== pageIndex) continue
      // A picture-only rectangle has no text to replace.
      if (candidate.start < 0) continue
      // A span already inside an earlier one is replaced along with it: the detector
      // never emits partial overlaps, `PiiSession.addRegion` refuses them, and
      // `partlyCovered` fails the file if one still arrives.
      if (candidate.start < cursor) continue
      body += text.slice(cursor, candidate.start)
      body += markerFor(candidate, vault, markers, mapping)
      cursor = candidate.end
    }
    bodies.push(body + text.slice(cursor))
  }
  const body = bodies.join('\n\n').trimEnd()
  const content = body ? `${PSEUDONYM_TEXT_HEADER}\n\n${body}\n` : `${PSEUDONYM_TEXT_HEADER}\n`
  return new TextEncoder().encode(content)
}

/**
 * Picked spans that an earlier span covers only in part. Replacing both would keep the
 * rest of one value in the text, so the file fails closed instead. `PiiSession`
 * refuses a drawn rectangle that overlaps a found row, and the detector never emits
 * partial overlaps; this only catches a caller that skipped the session (spec R10).
 */
function partlyCovered(picked: readonly PiiCandidate[]): PiiCandidate[] {
  const rest: PiiCandidate[] = []
  const cursorByPage = new Map<number, number>()
  for (const candidate of picked) {
    if (candidate.start < 0) continue
    const cursor = cursorByPage.get(candidate.pageIndex) ?? 0
    if (candidate.start < cursor) {
      if (candidate.end > cursor) rest.push(candidate)
      continue
    }
    cursorByPage.set(candidate.pageIndex, candidate.end)
  }
  return rest
}

const inReadingOrder = (picked: readonly PiiCandidate[]): PiiCandidate[] =>
  [...picked].sort((a, b) => a.pageIndex - b.pageIndex || a.start - b.start || a.end - b.end)

/**
 * The heavy half of `maskPii`: everything that opens the document. It knows no marker,
 * so it can run in a job process while the session's marker tables stay where they are.
 * The file is re-read first, so a document that changed after finding ends with `moved`
 * and nothing written; then the document-level text is scrubbed, page content is redacted
 * in chunks, and the output is verified clean before it is handed back.
 */
export async function erasePii(
  bytes: Uint8Array,
  picked: readonly PiiCandidate[],
  options: PiiEraseOptions = {},
  onProgress?: PiiProgress,
): Promise<PiiEraseResult> {
  const outputs = new Set<PiiOutput>(options.outputs ?? ['pdf', 'text'])
  const ordered = inReadingOrder(picked)
  const values = distinctValues(ordered)

  if (ordered.length === 0) {
    return {
      ok: true,
      ...(outputs.has('pdf') ? { pdf: bytes } : {}),
      ...(outputs.has('text') ? { texts: [] } : {}),
      counts: zeroCounts(),
    }
  }

  if (outputs.has('text')) {
    // Refuse before reading or registering a marker: a file that would leave part of a
    // value in the text writes nothing, and the session's tables stay as they were.
    const rest = partlyCovered(ordered)
    if (rest.length > 0) return { ok: false, reason: 'residual', values: rest.map((c) => c.value) }
  }

  const read = await rereadPages(bytes, ordered, onProgress)
  if (!read) return { ok: false, reason: 'moved' }

  const perPage = new Map<number, Rect4[]>()
  for (const candidate of ordered) {
    const rects = read.rects.get(candidate) ?? []
    if (rects.length === 0) continue
    const existing = perPage.get(candidate.pageIndex)
    if (existing) existing.push(...rects)
    else perPage.set(candidate.pageIndex, [...rects])
  }
  const pages: PageGeometry[] = [...perPage.keys()]
    .sort((a, b) => a - b)
    .map((pageIndex) => ({ pageIndex, rects: mergeRects(perPage.get(pageIndex)!) }))
  const total = pages.reduce((sum, page) => sum + page.rects.length, 0)

  const counts = zeroCounts()
  let pdf: Uint8Array | undefined

  if (outputs.has('pdf')) {
    // The cap exists for `redactPdf`; a text-only run draws no rectangle and has none.
    const oversized = pages.some((page) => page.rects.length > MAX_REDACTION_REGIONS)
    if (oversized) return { ok: false, reason: 'region-cap', done: 0, total }
    const chunks = chunkRegions(pages)

    const scrubbed = await scrubPdfResiduals(bytes)
    Object.assign(counts, scrubbed.counts)
    const annotated = await scrubAnnotations(scrubbed.bytes, values)
    counts.annotations = annotated.counts.annotations
    const scrubbedBytes = annotated.bytes

    try {
      let current = scrubbedBytes
      for (let index = 0; index < chunks.length; index++) {
        current = await redactPdf(current, chunks[index]!)
        onProgress?.({ stage: 'redact', done: index + 1, total: chunks.length })
      }
      pdf = current
      counts.redactions = total
    } catch {
      const blocked = await isolateBlocked(scrubbedBytes, ordered, read.rects)
      if (blocked) return { ok: false, reason: 'blocked', ...blocked }
      const first = ordered.find((candidate) => (read.rects.get(candidate) ?? []).length > 0)
      const rect = first
        ? ((read.rects.get(first) ?? first.rects)[0] as Rect4)
        : ([0, 0, 0, 0] as Rect4)
      return {
        ok: false,
        reason: 'blocked',
        pageIndex: first?.pageIndex ?? 0,
        rect,
        values,
      }
    }

    const plan = planLeftovers(read.texts, ordered, options.kept ?? [])
    const check = await verifyNoResiduals(pdf, plan.gone)
    const over = await overstayed(pdf, plan.partial)
    onProgress?.({ stage: 'verify', done: 1, total: 1 })
    if (!check.clean || over.length > 0) {
      const found = [...check.found, ...over]
      return { ok: false, reason: 'residual', values: found.length > 0 ? found : values }
    }
  }

  return {
    ok: true,
    ...(pdf ? { pdf } : {}),
    ...(outputs.has('text') ? { texts: read.texts } : {}),
    counts,
  }
}

/**
 * The light half of `maskPii`: put the markers into the page texts `erasePii` read.
 * It registers values in the session's tables, so it runs where the session lives.
 */
export function finishPiiMask(
  erased: PiiEraseResult,
  picked: readonly PiiCandidate[],
  vault: PseudonymVault,
  markers: PiiMarkerTables,
): PiiMaskResult {
  if (!erased.ok) return erased
  const mapping: PiiMappingEntry[] = []
  const text = erased.texts
    ? pseudonymText(erased.texts, inReadingOrder(picked), vault, markers, mapping)
    : undefined
  return {
    ok: true,
    ...(erased.pdf ? { pdf: erased.pdf } : {}),
    ...(text ? { text } : {}),
    mapping,
    counts: erased.counts,
  }
}

/** Write the two results for the picked candidates, both halves in one process. */
export async function maskPii(
  bytes: Uint8Array,
  fileId: string,
  picked: readonly PiiCandidate[],
  options: PiiMaskOptions = {},
  vault: PseudonymVault,
  onProgress?: PiiProgress,
): Promise<PiiMaskResult> {
  const { markers, ...erase } = options
  return finishPiiMask(
    await erasePii(bytes, picked, erase, onProgress),
    picked,
    vault,
    markers ?? { classNo: new Map<string, string>(), direct: new Map<string, string>() },
  )
}

// ── 3. the review table's partial cover ──────────────────────────────────────

/** First `count` digits of a digit string, or an empty string. */
const digits = (value: string): string => value.replace(/[^0-9]/g, '')

/**
 * The value as the review table shows it before the operator asks for the real one:
 * enough to recognise, never enough to identify (spec R4). Always non-empty and never
 * the value itself.
 */
export function shownValue(kind: PiiCandidateKind, value: string): string {
  switch (kind) {
    case 'classNo':
      return value
    case 'name':
    case 'custom':
      return `${[...value][0] ?? '○'}○○`
    case 'phone': {
      const d = digits(value)
      return d.length >= 7 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : '***'
    }
    case 'rrn': {
      const d = digits(value)
      return d.length >= 7 ? `${d.slice(0, 6)}-*******` : '***-*******'
    }
    case 'card': {
      const d = digits(value)
      return d.length >= 8 ? `${d.slice(0, 4)}-****-****-${d.slice(-4)}` : '****'
    }
    case 'account': {
      const d = digits(value)
      return d.length >= 4 ? `***-***-${d.slice(-4)}` : '***'
    }
    case 'bizno': {
      const d = digits(value)
      return d.length >= 3 ? `${d.slice(0, 3)}-**-*****` : '***'
    }
    case 'email': {
      const at = value.indexOf('@')
      if (at <= 0) return `${[...value][0] ?? '*'}***`
      return `${value.slice(0, 1)}***${value.slice(at)}`
    }
    case 'address': {
      const first = value.trim().split(/\s+/)[0] ?? value
      return `${first} …`
    }
    case 'other_id': {
      const chars = [...value]
      return chars.length >= 3 ? `${chars.slice(0, 3).join('')}***` : `${value}***`
    }
    default:
      return '***'
  }
}
