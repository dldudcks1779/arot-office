/**
 * Infographic markers at the moment of writing: find the markers a write
 * carries, check each request against the material of the conversation, and
 * swap every marker for its static figure. A write either has all of its
 * markers drawn or is refused whole; a marker never reaches the document.
 *
 * Only the characters a marker occupies change. Nothing here parses the
 * document and writes it back, so the rest of a write (and the page around
 * it) keeps its markup exactly.
 */
import {
  ASK_QUESTIONS_TOOL,
  DRIVE_READ_TOOL,
  readQuestionRecord,
  type AgentMessage,
} from '@genoffice/agent-core'
import type { Lang } from '@genoffice/i18n'
import {
  formatInfographicProblems,
  isInfographicKind,
  verifyInfographicRequest,
  type InfographicSourceText,
} from '@genoffice/pipelines/infographics'
import { questionRecordText, recordedAnswerText } from '@genoffice/ui'
import { buildParseMap } from '../document/parse-map'
import { INFOGRAPHIC_MARKER_ATTR } from './infographic-guide'
import { INFOGRAPHIC_PHRASES, renderInfographic, type MeasureText } from './infographics'
import { buildProjection, type RedactionProjection } from './redact'

const ATTR_RE = new RegExp(INFOGRAPHIC_MARKER_ATTR, 'gi')

/**
 * The one form a marker may take: an empty template with the request in its
 * single double-quoted attribute. Whitespace between the parts is the only
 * freedom; a single-quoted value, a second attribute or content is not this.
 */
const MARKER_RE = new RegExp(
  `<template\\s+${INFOGRAPHIC_MARKER_ATTR}\\s*=\\s*"([^"]*)"\\s*>\\s*</template\\s*>`,
  'gi',
)

/** How often the marker attribute's name occurs in a text, in any form. */
export function countMarkerAttributes(text: string): number {
  return text.match(ATTR_RE)?.length ?? 0
}

export interface InfographicMarker {
  start: number
  end: number
  /** the attribute value as an HTML parser reads it (entities decoded) */
  request: string
}

/** Parses markup in template context, where a fragment of any element keeps its elements. */
function fragmentOf(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content
}

/** The well-formed markers of a text, in order. */
export function findInfographicMarkers(text: string): InfographicMarker[] {
  const markers: InfographicMarker[] = []
  for (const m of text.matchAll(MARKER_RE)) {
    const element = fragmentOf(m[0]).firstElementChild
    markers.push({
      start: m.index!,
      end: m.index! + m[0].length,
      request: element?.getAttribute(INFOGRAPHIC_MARKER_ATTR) ?? '',
    })
  }
  return markers
}

/**
 * A text as the person reads it after the write: each well-formed marker
 * shown as the figure it becomes, named by its title (its kind when the
 * request cannot be read). For lines that echo what a tool call inserted.
 */
export function describeInfographicMarkers(text: string): string {
  const markers = findInfographicMarkers(text)
  if (markers.length === 0) return text
  let out = ''
  let cursor = 0
  for (const marker of markers) {
    let name = ''
    try {
      const parsed: unknown = JSON.parse(marker.request)
      if (parsed && typeof parsed === 'object') {
        const { title, kind } = parsed as { title?: unknown; kind?: unknown }
        name =
          typeof title === 'string' && title.trim() ? title : typeof kind === 'string' ? kind : ''
      }
    } catch {
      /* an unreadable request still reads as a figure */
    }
    out += `${text.slice(cursor, marker.start)}<figure>${name}</figure>`
    cursor = marker.end
  }
  return out + text.slice(cursor)
}

/** How every diagram figure this app draws starts (see `renderInfographic`). */
const DIAGRAM_START = '<figure style="margin:1.5em 0;break-inside:avoid;page-break-inside:avoid'

/** The source ranges of the diagram figures this app drew, start to end of each. */
export function diagramFigureRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  let at = text.indexOf(DIAGRAM_START)
  while (at >= 0) {
    const end = text.indexOf('</figure>', at)
    if (end < 0) break
    const close = end + '</figure>'.length
    // a figure of the page's own that merely shares the style has no drawing of ours
    if (text.slice(at, close).includes('role="img"')) ranges.push([at, close])
    at = text.indexOf(DIAGRAM_START, close)
  }
  return ranges
}

/**
 * Whether a batch of patches changes the inside of a diagram figure: a patch
 * that cuts into one or writes into it. Replacing, moving or removing the
 * whole figure, and writing next to it, is not inside.
 */
export function editsInsideDiagram(
  patches: readonly { from: number; to: number }[],
  ranges: readonly (readonly [number, number])[],
): boolean {
  return patches.some(({ from, to }) =>
    ranges.some(([start, end]) => {
      if (from <= start && to >= end) return false
      if (from === to) return from > start && from < end
      return from < end && to > start
    }),
  )
}

export const DIAGRAM_EDIT_PROBLEM =
  'An op changes the inside of a diagram figure (its drawing, list, notes or source line), so nothing was written. A diagram changes only as a whole: replace the whole <figure> with a new marker (replace_element on the figure), or move or remove it. To fit a page, change the layout around the figure, never the figure itself.'

/** Markers that a parser would read as elements; one inside a comment or a script is text. */
function markerElements(text: string): number {
  return fragmentOf(text).querySelectorAll(`[${INFOGRAPHIC_MARKER_ATTR}]`).length
}

export const MARKER_FORM_PROBLEM = `A diagram marker is not in the required form, so nothing was written. Write each diagram as exactly <template ${INFOGRAPHIC_MARKER_ATTR}="REQUEST"></template>: one empty template element of its own (not inside a comment, script, attribute or text), the request JSON escaped in that one double-quoted attribute (& as &amp;, " as &quot;, < as &lt;, > as &gt;, ' as &#39;), nothing inside it and no other attribute. A marker cut off at the end of a page cannot be written either.`

const CHECK_ADVICE =
  "Nothing was written. Fix the requests and send the whole write again: quote each row's evidence word for word from the material of this conversation (the user's messages, the document, attachments, pages and search results read), with the label, value, unit and period as that passage states them. When a value or relationship a diagram needs is missing or conflicts, ask the user for just those items with ask_questions and write no marker for that diagram until they answer; leave the rest of the write as it was."

/** The evidence check's reason for a passage no material holds (`verifyInfographicRequest`). */
const NOT_FOUND_PROBE = 'not found in any material'

const NOT_FOUND_ADVICE =
  'In the open document, only text that was already there when this conversation started is evidence; text changed during this conversation and anything the AI wrote are not. Do not quote the same passage again: ask the user for the values with ask_questions.'

export interface PrepareInfographicsOptions {
  /** the material the requests are checked against; withheld content is not in it */
  sources: () => readonly InfographicSourceText[]
  /** the `<html lang>` of the document the figures land in */
  lang: string
  /** the page's body font, for measuring line breaks */
  fontFamily?: string
  measureText?: MeasureText
  /**
   * Occurrences of the attribute name the document already holds as plain
   * text (a page about this feature, say): the new content may keep that many
   * outside markers. Documents never store markers, so this is almost always 0.
   */
  allowedStray: number
}

export type PreparedInfographics =
  | {
      ok: true
      /** the texts with every marker swapped for its figure */
      texts: string[]
      /** figures drawn */
      figures: number
      /** figures that hold example data: the person has to agree before they land */
      samples: number
    }
  | { ok: false; reason: 'marker' | 'check' | 'split'; message: string }

/**
 * Turns every marker in `texts` (the new content of one write) into its
 * figure. All markers are checked before anything is drawn; one bad marker
 * refuses the whole write. Example data passes the check here; the caller
 * asks the person before writing it (`samples`).
 */
export function prepareInfographics(
  texts: readonly string[],
  options: PrepareInfographicsOptions,
): PreparedInfographics {
  const found = texts.map(findInfographicMarkers)
  const stray = texts.reduce(
    (sum, text, i) => sum + countMarkerAttributes(text) - found[i]!.length,
    0,
  )
  if (
    stray > options.allowedStray ||
    texts.some((text, i) => found[i]!.length > 0 && markerElements(text) < found[i]!.length)
  )
    return { ok: false, reason: 'marker', message: MARKER_FORM_PROBLEM }
  const total = found.reduce((sum, list) => sum + list.length, 0)
  if (total === 0) return { ok: true, texts: [...texts], figures: 0, samples: 0 }

  // A withheld span or a break between runs is a wall: each side is its own
  // source, so no quote can reach across one by copying the placeholder.
  const sources = options.sources().flatMap((source) =>
    source.text
      .split(WITHHELD)
      .filter((part) => part.trim() !== '')
      .map((text) => ({ name: source.name, text })),
  )
  const failures: string[] = []
  const splits: string[] = []
  const figures: string[][] = []
  let samples = 0
  let index = 0
  let notFound = false
  for (const list of found) {
    const drawn: string[] = []
    for (const marker of list) {
      index++
      const label = `Diagram ${index} of ${total}`
      const verified = verifyInfographicRequest(marker.request, sources, { sampleAllowed: true })
      if (!verified.ok) {
        failures.push(`${label}:\n${formatInfographicProblems(verified.problems)}`)
        notFound ||= verified.problems.some((p) => p.reason.includes(NOT_FOUND_PROBE))
        continue
      }
      const named = verified.sources.filter((name) => name.trim() !== '')
      const rendered = renderInfographic(
        { request: verified.request, sources: named, rowSources: verified.rowSources },
        {
          lang: options.lang,
          ...(options.fontFamily ? { fontFamily: options.fontFamily } : {}),
          ...(options.measureText ? { measureText: options.measureText } : {}),
        },
      )
      if (!rendered.ok) {
        ;(rendered.split ? splits : failures).push(
          `${label} ("${verified.request.title}"): ${rendered.reason}`,
        )
        continue
      }
      if (verified.request.sample) samples++
      drawn.push(rendered.html)
    }
    figures.push(drawn)
  }
  if (failures.length > 0)
    return {
      ok: false,
      reason: 'check',
      message: `${[...failures, ...splits].join('\n\n')}\n\n${CHECK_ADVICE}${notFound ? `\n${NOT_FOUND_ADVICE}` : ''}`,
    }
  if (splits.length > 0)
    return {
      ok: false,
      reason: 'split',
      message: `${splits.join('\n\n')}\n\nNothing was written.`,
    }

  const out = texts.map((text, i) => {
    let result = ''
    let cursor = 0
    found[i]!.forEach((marker, j) => {
      result += text.slice(cursor, marker.start) + figures[i]![j]!
      cursor = marker.end
    })
    return result + text.slice(cursor)
  })
  return { ok: true, texts: out, figures: total, samples }
}

/** `<html lang>` of a page; '' when it declares none. */
export function pageLang(html: string): string {
  return /<html\b[^>]*?\slang\s*=\s*["']?([^"'\s>]+)/i.exec(html)?.[1] ?? ''
}

/** The value of the page brief's `--brief-font-body`, if it declares one. */
export function pageBodyFont(html: string): string | undefined {
  return /--brief-font-body\s*:\s*([^;}]+)/.exec(html)?.[1]?.trim() || undefined
}

const ENTITY_PROBE = /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i

function decodeEntities(text: string): string {
  if (!ENTITY_PROBE.test(text)) return text
  const area = document.createElement('textarea')
  area.innerHTML = text
  return area.value
}

/** Stands where withheld content was: no evidence can be quoted across it. */
const WITHHELD = String.fromCharCode(0xfffc)
const GAP = ` ${WITHHELD} `

/** Parts of a page no reader sees as text: comments, scripts, styles, templates, noscript. */
const UNREAD_RE =
  /<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi
const TAG_RE = /<[^>]*>/g

/** Markup as plain text: tags become spaces, entities are decoded, whitespace runs become one space. */
function plainText(html: string): string {
  return decodeEntities(html.replace(TAG_RE, ' ')).replace(/\s+/g, ' ').trim()
}

/** The form a figure's text and a generator phrase are compared in. */
function phraseForm(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

/** The example notice of every document language: a figure that shows one holds made-up data. */
const SAMPLE_NOTICES = [
  ...new Set(Object.values(INFOGRAPHIC_PHRASES).map((p) => phraseForm(p.sample))),
]
/** "Source: " in every document language, as a figure's source line starts. */
const SOURCE_PREFIXES = [
  ...new Set(Object.values(INFOGRAPHIC_PHRASES).map((p) => `${phraseForm(p.source)}: `)),
]

/** The unread parts of `html` and the text runs between its tags elsewhere, as [from, to). */
function readableRuns(html: string): {
  unread: Array<[number, number]>
  runs: Array<[number, number]>
} {
  const unread: Array<[number, number]> = []
  const runs: Array<[number, number]> = []
  const scan = (from: number, to: number) => {
    let cursor = from
    for (const m of html.slice(from, to).matchAll(TAG_RE)) {
      const at = from + m.index!
      if (at > cursor) runs.push([cursor, at])
      cursor = at + m[0].length
    }
    if (to > cursor) runs.push([cursor, to])
  }
  let cursor = 0
  for (const m of html.matchAll(UNREAD_RE)) {
    scan(cursor, m.index!)
    cursor = m.index! + m[0].length
    unread.push([m.index!, cursor])
  }
  scan(cursor, html.length)
  return { unread, runs }
}

const runKey = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Edits (items left out or added) past which two pages are not aligned; the trace grows with their square. */
const MAX_ALIGN_EDITS = 2000
/** Comparison steps past which the alignment gives up the same way. */
const MAX_ALIGN_STEPS = 20_000_000

/**
 * A longest common subsequence of `a` and `b` (Myers): for each item of `a`,
 * the index of the item of `b` it is matched with, or -1. Matched items keep
 * their order in both lists, so a moved or copied item matches at most once.
 * Null when the lists differ by more edits or need more steps than allowed;
 * the caller then trusts nothing.
 */
export function alignSequences(
  a: readonly number[],
  b: readonly number[],
  limits: { edits: number; steps: number } = { edits: MAX_ALIGN_EDITS, steps: MAX_ALIGN_STEPS },
): Int32Array | null {
  const match = new Int32Array(a.length).fill(-1)
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) {
    match[head] = head
    head++
  }
  let endA = a.length
  let endB = b.length
  while (endA > head && endB > head && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
    match[endA] = endB
  }
  const n = endA - head
  const m = endB - head
  if (n === 0 || m === 0) return match

  const limit = Math.min(limits.edits, n + m)
  const off = limit + 1
  // furthest x reached on each diagonal k = x - y, at v[off + k]
  const v = new Int32Array(2 * limit + 3)
  // trace[d][k + d]: v after d edits, for the walk back
  const trace: Int32Array[] = []
  let steps = 0
  let edits = -1
  search: for (let d = 0; d <= limit; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!)
          ? v[off + k + 1]!
          : v[off + k - 1]! + 1
      let y = x - k
      steps++
      while (x < n && y < m && a[head + x] === b[head + y]) {
        x++
        y++
        steps++
      }
      v[off + k] = x
      if (x >= n && y >= m) {
        edits = d
        break search
      }
    }
    if (steps > limits.steps) return null
    trace.push(v.slice(off - d, off + d + 1))
  }
  if (edits < 0) return null

  let x = n
  let y = m
  for (let d = edits; d > 0; d--) {
    const prev = trace[d - 1]!
    const at = (k: number) => prev[k + d - 1]!
    const k = x - y
    const fromK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const fromX = at(fromK)
    const fromY = fromX - fromK
    while (x > fromX && y > fromY) {
      x--
      y--
      match[head + x] = head + y
    }
    x = fromX
    y = fromY
  }
  while (x > 0 && y > 0) {
    x--
    y--
    match[head + x] = head + y
  }
  return match
}

type Span = { readonly rawFrom: number; readonly rawTo: number }

/** The non-empty text runs of a page: where they are, and their text unless withheld (then null). */
function keyedRuns(
  raw: string,
  runs: ReadonlyArray<[number, number]>,
  spans: readonly Span[],
): Array<{ from: number; key: string | null }> {
  const out: Array<{ from: number; key: string | null }> = []
  for (const [from, to] of runs) {
    const key = runKey(raw.slice(from, to))
    if (!key) continue
    const withheld = spans.some((s) => s.rawFrom < to && s.rawTo > from)
    out.push({ from, key: withheld ? null : key })
  }
  return out
}

/**
 * Where the starting page's text runs still stand in the page as it is now,
 * in the same order: the runs to cut (gone, changed, withheld in either page),
 * and the places to break between two kept runs that are no longer next to
 * each other now. Null when the pages are too far apart to align.
 */
function runsSinceStart(
  start: { raw: string; runs: ReadonlyArray<[number, number]>; spans: readonly Span[] },
  now: RedactionProjection,
): { cut: number[]; breaks: number[] } | null {
  const ids = new Map<string, number>()
  let unique = -1
  const idsOf = (list: Array<{ key: string | null }>) =>
    list.map(({ key }) => {
      if (key === null) return unique--
      let id = ids.get(key)
      if (id === undefined) ids.set(key, (id = ids.size))
      return id
    })
  const before = keyedRuns(start.raw, start.runs, start.spans)
  const after = keyedRuns(now.raw, readableRuns(now.raw).runs, now.spans)
  const match = alignSequences(idsOf(before), idsOf(after))
  if (!match) return null
  const cut: number[] = []
  const breaks: number[] = []
  before.forEach((run, i) => {
    if (match[i]! < 0) cut.push(i)
    else if (i > 0 && match[i - 1]! >= 0 && match[i]! !== match[i - 1]! + 1) breaks.push(run.from)
  })
  return { cut: cut.map((i) => before[i]!.from), breaks }
}

type Cut = { from: number; to: number; withheld: boolean }

/** `raw` with each cut replaced: a withheld one by a mark that matches nothing, the rest by a space. */
function applyCuts(raw: string, cuts: Cut[]): string {
  const sorted = [...cuts].sort((a, b) => a.from - b.from || a.to - b.to)
  let out = ''
  let cursor = 0
  for (let i = 0; i < sorted.length;) {
    // overlapping cuts become one; it withholds when any of them does
    const { from } = sorted[i]!
    let { to, withheld } = sorted[i]!
    for (i++; i < sorted.length && sorted[i]!.from < to; i++) {
      to = Math.max(to, sorted[i]!.to)
      withheld ||= sorted[i]!.withheld
    }
    out += raw.slice(cursor, from) + (withheld ? GAP : ' ')
    cursor = to
  }
  return out + raw.slice(cursor)
}

/** Top-level <figure> elements of `html`: the whole element and its inside. */
function figureRanges(
  html: string,
): Array<{ start: number; end: number; innerStart: number; innerEnd: number }> {
  const out: Array<{ start: number; end: number; innerStart: number; innerEnd: number }> = []
  let depth = 0
  let start = 0
  let innerStart = 0
  for (const m of html.matchAll(/<(\/?)figure\b[^>]*>/gi)) {
    if (!m[1]) {
      if (depth++ === 0) {
        start = m.index!
        innerStart = m.index! + m[0].length
      }
    } else if (depth > 0 && --depth === 0) {
      out.push({ start, end: m.index! + m[0].length, innerStart, innerEnd: m.index! })
    }
  }
  if (depth > 0) out.push({ start, end: html.length, innerStart, innerEnd: html.length })
  return out
}

/** The names a figure's source line gives: one name, or "[1] a; [2] b". */
function sourceNames(line: string): string[] {
  if (!/^\[1\]\s/.test(line)) return line ? [line] : []
  return line
    .split(/;\s*(?=\[\d+\]\s)/)
    .map((part) => part.replace(/^\[\d+\]\s*/, '').trim())
    .filter(Boolean)
}

const PARAGRAPH_RE = /<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi
const ITEM_RE = /<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi
const SVG_RE = /<svg\b[\s\S]*?(?:<\/svg\s*>|$)/gi
const ITEM_REFS_RE = /\s\[(\d+(?:,\s*\d+)*)\]$/

/**
 * What a figure with a source line backs: its text under the names of that
 * line. With several names, a description line numbered " [1, 2]" belongs to
 * those names only; the title and notes belong to all of them.
 *
 * `clean` is the figure as the starting page held it (only unread and
 * withheld parts out): it decides the names and which line belongs to which.
 * `kept` is the same figure with the text that did not survive to now cut as
 * well: only its text backs anything. Both hold the same tags in the same
 * order, so their paragraphs and items pair up by position.
 */
function figureSources(clean: string, kept: string): InfographicSourceText[] | null {
  let line: { index: number; names: string[] } | null = null
  let index = 0
  for (const m of clean.matchAll(PARAGRAPH_RE)) {
    const text = phraseForm(plainText(m[1]!))
    const prefix = SOURCE_PREFIXES.find((p) => text.startsWith(p))
    const names = prefix ? sourceNames(text.slice(prefix.length).trim()) : []
    if (names.length) line = { index, names }
    index++
  }
  if (!line) return null
  const at = [...kept.matchAll(PARAGRAPH_RE)][line.index]
  if (!at) return line.names.map((name) => ({ name, text: '' }))
  const rest = kept.slice(0, at.index) + GAP + kept.slice(at.index! + at[0].length)
  if (line.names.length === 1) return [{ name: line.names[0]!, text: plainText(rest) }]
  const refs = [...clean.replace(SVG_RE, GAP).matchAll(ITEM_RE)].map(
    (m) => ITEM_REFS_RE.exec(plainText(m[1]!))?.[1]?.split(',') ?? null,
  )
  const own = line.names.map((): string[] => [])
  let item = 0
  const common = rest.replace(SVG_RE, GAP).replace(ITEM_RE, (whole, body: string) => {
    const numbers = refs[item++]
    if (!numbers) return whole
    const quoted = plainText(body).replace(ITEM_REFS_RE, '')
    for (const n of numbers) own[Number(n) - 1]?.push(quoted)
    return GAP
  })
  const shared = plainText(common)
  return line.names.map((name, i) => ({ name, text: [shared, ...own[i]!].join(GAP) }))
}

/**
 * The document as diagram evidence (see `documentInfographicSources`): the
 * text no source line names, and the named text of figures with a source line.
 *
 * `start` is the page the evidence is read from. Given `now` (the page as it
 * is), a text run of `start` backs something only where it still stands in
 * `now` in the same order next to the same neighbours; which figures are
 * examples and which name sources is decided on `start` alone.
 */
function readPage(
  start: RedactionProjection,
  now: RedactionProjection | null,
): { body: string; named: InfographicSourceText[] } {
  const { raw, spans } = start
  const { unread, runs } = readableRuns(raw)
  const base: Cut[] = [
    ...unread.map(([from, to]) => ({ from, to, withheld: false })),
    ...spans.map((span) => ({ from: span.rawFrom, to: span.rawTo, withheld: true })),
  ]
  const clean = applyCuts(raw, base)
  let visible = clean
  if (now) {
    const since = runsSinceStart({ raw, runs, spans }, now)
    if (!since) return { body: '', named: [] }
    const ends = new Map(runs.map(([from, to]) => [from, to]))
    visible = applyCuts(raw, [
      ...base,
      ...since.cut.map((from) => ({ from, to: ends.get(from)!, withheld: true })),
      // a mark between two runs that are no longer neighbours, so no quote spans them
      ...since.breaks.map((from) => ({ from, to: from, withheld: true })),
    ])
  }

  const cleanFigures = figureRanges(clean)
  const figures = figureRanges(visible)
  // cuts never touch a tag, so both views hold the same figures
  if (cleanFigures.length !== figures.length) return { body: '', named: [] }
  const named: InfographicSourceText[] = []
  let body = ''
  let cursor = 0
  figures.forEach((figure, i) => {
    const whole = cleanFigures[i]!
    const cleanInner = clean.slice(whole.innerStart, whole.innerEnd)
    const sample = SAMPLE_NOTICES.some((notice) =>
      phraseForm(plainText(cleanInner)).includes(notice),
    )
    const sources = sample
      ? null
      : figureSources(cleanInner, visible.slice(figure.innerStart, figure.innerEnd))
    if (!sample && !sources) return
    // an example diagram backs nothing; a sourced one backs its values under its sources' names
    if (sources) named.push(...sources)
    body += visible.slice(cursor, figure.start) + GAP
    cursor = figure.end
  })
  body += visible.slice(cursor)
  return { body: plainText(body), named }
}

/** The page the conversation started on, read against the page as it is now. */
function readDocument(
  projection: RedactionProjection,
  since: string | null,
): { body: string; named: InfographicSourceText[] } {
  if (since === null || since === projection.raw) return readPage(projection, null)
  return readPage(buildProjection(since, buildParseMap(since, 0)), projection)
}

/**
 * The text of the document as a reader sees it, for quoting a table or a
 * paragraph as evidence: markup becomes spaces (so table cells stay apart),
 * scripts, styles, comments and templates go, entities are decoded. Every
 * withheld span becomes a mark that matches nothing, so neither the hidden
 * text nor the placeholder the model saw can back a value. So do an example
 * diagram (it shows the example notice of the figure writer), a diagram
 * with a source line (its text is named after that line, see
 * `documentInfographicSources`) and, given `since`, every text run that did
 * not stay as it was since then (see `documentInfographicSources`).
 */
export function documentSourceText(
  projection: RedactionProjection,
  since: string | null = null,
): string {
  return readDocument(projection, since).body
}

/**
 * The open document as diagram material: its text with no name (a figure
 * drawn from it shows no source line), then the text of each diagram that
 * names its sources, under those names, so a diagram drawn again from it
 * keeps its source line. Example diagrams back nothing.
 *
 * `since` is the page when the conversation's first run started, and the
 * evidence is read from it: a text run (the text between two tags) of that
 * page backs something only while the page now still holds it in the same
 * order, and two runs that are no longer next to each other now cannot be
 * quoted as one passage. So a sentence the AI wrote, a run it changed, moved
 * or copied, and a pair of cells its deletions brought together back
 * nothing; text the person typed or deleted during the conversation is left
 * out with them. Which figures are examples and what a source line names is
 * read from `since` too, so taking an example notice out later does not
 * turn its values into evidence. Pages too far apart to align back nothing.
 */
export function documentInfographicSources(
  projection: RedactionProjection,
  since: string | null = null,
): InfographicSourceText[] {
  const { body, named } = readDocument(projection, since)
  return [...(body ? [{ name: '', text: body }] : []), ...named]
}

/** Elements whose content is text: a <figure> inside one would end it early. */
const TEXT_LEVEL = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'button',
  'cite',
  'code',
  'data',
  'dfn',
  'dt',
  'em',
  'i',
  'kbd',
  'label',
  'legend',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'time',
  'u',
  'var',
].join(',')

/** Markers of a page that a parser places inside a paragraph, heading or other text-level element. */
export function markersInTextLevel(html: string): number {
  if (countMarkerAttributes(html) === 0) return 0
  const page = new DOMParser().parseFromString(html, 'text/html')
  return [...page.querySelectorAll(`template[${INFOGRAPHIC_MARKER_ATTR}]`)].filter(
    (marker) => marker.parentElement?.closest(TEXT_LEVEL) != null,
  ).length
}

export const MARKER_PLACE_PROBLEM = `A diagram marker sits inside a paragraph, heading or other text-level element (such as <p>, <h2>, <span>, <a> or <strong>), where a figure cannot stand, so nothing was written. Put each marker between blocks: insert_html before or after an element, or replace a whole element; never inside a sentence.`

/** Tools whose result starts with "<name> — …" on its first line, then the text read. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  'read_attachment',
  'read_url',
  DRIVE_READ_TOOL,
  'read_knowledge_file',
])

/** One web_search result block: "N. title", the address, then the snippet. */
function searchSources(output: string): InfographicSourceText[] {
  const out: InfographicSourceText[] = []
  const lines = output.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const head = /^\d+\.\s(.*)$/.exec(lines[i]!)
    const address = lines[i + 1]?.trim() ?? ''
    if (!head || !/^https?:\/\//i.test(address)) continue
    const title = head[1]!.trim()
    const snippet: string[] = []
    let j = i + 2
    for (; j < lines.length && !/^\d+\.\s/.test(lines[j]!); j++) snippet.push(lines[j]!.trim())
    // the address stays readable text in the source line; the figure never links it
    out.push({
      name: title ? `${title} (${address})` : address,
      text: [title, ...snippet].join('\n'),
    })
    i = j - 1
  }
  return out
}

/**
 * The material of this conversation a diagram may draw on: what the user
 * wrote (and answered on question cards), and the text of the files, pages,
 * Drive files and search results the AI read, exactly as the model received
 * them. What the model itself wrote (replies, briefs, plans, tool calls) is
 * not material. User messages and answers carry no name, so a figure built
 * from them shows no source line; a file or page is named as the tool named
 * it, a search result by its title and address (as text).
 */
/** A text with its numbers taken out, so it can name a row but not state a value. */
function withoutNumbers(text: string): string {
  return text
    .replace(/[0-9０-９]+(?:[.,][0-9０-９]+)*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function conversationInfographicSources(
  userTexts: readonly string[],
  messages: readonly AgentMessage[],
  lang: Lang,
): InfographicSourceText[] {
  const out: InfographicSourceText[] = []
  for (const text of userTexts) if (text.trim()) out.push({ name: '', text })
  const questions = new Map<string, unknown>()
  for (const message of messages) {
    if (message.role === 'assistant') {
      for (const call of message.toolCalls ?? [])
        if (call.name === ASK_QUESTIONS_TOOL) questions.set(call.id, call.input)
      continue
    }
    if (message.role !== 'tool') continue
    for (const result of message.results) {
      if (result.isError) continue
      if (result.name === ASK_QUESTIONS_TOOL) {
        const record = readQuestionRecord({
          name: ASK_QUESTIONS_TOOL,
          input: questions.get(result.id),
          output: result.output,
          isError: result.isError,
        })
        // the AI wrote the questions, the person only the answers: a number in a
        // question's wording (a year it assumed, say) is not the person's word
        const answers =
          record.kind === 'answered'
            ? record.view.inputs
                .map(
                  (input) =>
                    `${withoutNumbers(input.label)}: ${recordedAnswerText(lang, input, record.answers[input.id])}`,
                )
                .join('\n')
            : questionRecordText(lang, record)
        if (answers.trim()) out.push({ name: '', text: answers })
      } else if (result.name === 'web_search') {
        out.push(...searchSources(result.output))
      } else if (READ_TOOLS.has(result.name)) {
        const newline = result.output.indexOf('\n')
        const head = newline < 0 ? result.output : result.output.slice(0, newline)
        const name = head.split(' — ')[0]!.trim()
        const body = newline < 0 ? '' : result.output.slice(newline + 1)
        if (body.trim()) out.push({ name, text: body })
      }
    }
  }
  return out
}

/** A line that starts (after an optional list mark) with "Infographic: <word>". */
const DIAGRAM_LINE_RE = /^[ \t]*(?:[-*•][ \t]+|\d+[.)][ \t]+)?Infographic[ \t]*:[ \t]*([a-z]+)\b/gim

/**
 * "Infographic: <kind> — …" lines a confirmed brief's sections (or the part
 * of a plan the page writer sees) propose; each one is a diagram the page
 * must hold. Only a line that starts that way and names one of the kinds counts.
 */
export function briefDiagramCount(sections: readonly { brief: string }[]): number {
  let count = 0
  for (const section of sections)
    for (const m of section.brief.matchAll(DIAGRAM_LINE_RE))
      if (isInfographicKind(m[1]!.toLowerCase())) count++
  return count
}
