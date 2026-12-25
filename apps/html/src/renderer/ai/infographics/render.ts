/**
 * Writes one verified infographic as a self-contained HTML fragment: a
 * standard <figure> with a static inline SVG, the title, a text description
 * of every label and value, the sources and, for example data, a notice in
 * the drawing and in the text.
 *
 * The fragment needs no script, network, frame, remote font or image, and
 * adds no id, class, data attribute or style block to the page: styling is
 * inline and colors come from the page brief's --brief-* variables with
 * neutral fallbacks. It is a snapshot of the data; nothing keeps it in sync.
 */
import {
  formatInfographicProblems,
  parseInfographicRequest,
  type InfographicRequest,
} from '@genoffice/pipelines/infographics'
import { valueFormatter } from './format'
import { KIND_DRAWERS, type Description, type Drawing } from './kinds'
import { infographicPhrases, type InfographicPhrases } from './phrases'
import {
  COLOR,
  FIGURE_WIDTH,
  fitter,
  MAX_FIGURE_HEIGHT,
  PAD,
  blockHeight,
  rect,
  SplitNeeded,
  textBlock,
} from './svg'
import { defaultMeasureText, escapeText, type MeasureText } from './text'

/** What `verifyInfographicRequest` returns on success. */
export interface VerifiedInfographic {
  request: InfographicRequest
  /** Names of the material that backs the rows. */
  sources: readonly string[]
  /** For each row, the names of the material its evidence was found in. */
  rowSources?: readonly (readonly string[])[]
}

export interface RenderInfographicOptions {
  /** The document's `<html lang>`; '' when it has none. Picks the phrases and number format. */
  lang: string
  /** The page's body font, for measuring line breaks. */
  fontFamily?: string
  /** Measures a text in CSS pixels; defaults to a canvas in `fontFamily`, or an estimate. */
  measureText?: MeasureText
}

export type RenderInfographicResult =
  | { ok: true; html: string }
  | {
      ok: false
      /** An English sentence for the model. */
      reason: string
      /** True when the data is fine but does not fit one diagram: propose a split to the user. */
      split?: boolean
    }

// The page's own stylesheet must not hide, crop or shrink what a diagram
// states: the parts that carry it pin their display and size (an inline
// !important outranks any rule of the page).
const KEEP = 'visibility:visible !important;opacity:1 !important'
const FIGURE_STYLE = `margin:1.5em 0;break-inside:avoid;page-break-inside:avoid;display:block !important;${KEEP}`
const SVG_STYLE = [
  'display:block !important',
  'width:100% !important',
  `max-width:${FIGURE_WIDTH}px !important`,
  // Narrow screens scroll the drawing instead of shrinking its text below ~10px.
  `min-width:${Math.round(FIGURE_WIDTH * 0.8)}px !important`,
  'height:auto !important',
  // a height cap would letterbox the drawing and shrink its text
  'max-height:none !important',
  KEEP,
  // Coordinates are laid out left to right; text-anchor would follow an RTL page otherwise.
  'direction:ltr',
  `color:${COLOR.text}`,
  `background:${COLOR.bg}`,
].join(';')
const LIST_STYLE = `margin:.5em 0 0;padding-inline-start:1.4em;font-size:.9em;display:block !important;${KEEP}`
const ITEM_STYLE = `display:list-item !important;${KEEP}`
const NOTE_STYLE = `margin:.4em 0 0;font-size:.9em;display:block !important;${KEEP}`

function sampleBanner(
  words: InfographicPhrases,
  measure: MeasureText,
): { svg: string; height: number } {
  const lines = fitter(measure).fit(
    words.sample,
    FIGURE_WIDTH - 2 * PAD - 24,
    14,
    2,
    'the sample notice',
    true,
  )
  const height = blockHeight(lines, 14) + 14
  const svg =
    rect(
      PAD,
      0,
      FIGURE_WIDTH - 2 * PAD,
      height,
      `fill:none;stroke:${COLOR.accent}`,
      'rx="6" stroke-width="1.5" stroke-dasharray="6 4"',
    ) + textBlock(lines, PAD + 12, 7, { size: 14, bold: true })
  return { svg, height }
}

function sourceRefs(
  rows: readonly number[],
  sources: readonly string[],
  rowSources: VerifiedInfographic['rowSources'],
): string {
  if (sources.length < 2 || !rowSources || rows.length === 0) return ''
  const numbers = new Set<number>()
  for (const row of rows)
    for (const name of rowSources[row] ?? []) {
      const index = sources.indexOf(name)
      if (index >= 0) numbers.add(index + 1)
    }
  return numbers.size ? ` [${[...numbers].sort((a, b) => a - b).join(', ')}]` : ''
}

function descriptionHtml(
  description: Description,
  words: InfographicPhrases,
  sample: boolean,
  sources: readonly string[],
  rowSources: VerifiedInfographic['rowSources'],
): string {
  const parts: string[] = []
  if (sample) parts.push(`<p style="${NOTE_STYLE};font-weight:600">${escapeText(words.sample)}</p>`)
  if (description.head) parts.push(`<p style="${NOTE_STYLE}">${escapeText(description.head)}</p>`)
  const tag = description.ordered ? 'ol' : 'ul'
  const items = description.items
    .map(
      (entry) =>
        `<li style="${ITEM_STYLE}">${escapeText(entry.text + sourceRefs(entry.rows, sources, rowSources))}</li>`,
    )
    .join('')
  parts.push(`<${tag} style="${LIST_STYLE}">${items}</${tag}>`)
  for (const note of description.notes)
    parts.push(`<p style="${NOTE_STYLE}">${escapeText(note)}</p>`)
  if (sources.length) {
    const names =
      sources.length === 1 ? sources[0]! : sources.map((name, i) => `[${i + 1}] ${name}`).join('; ')
    parts.push(
      `<p style="${NOTE_STYLE};font-size:.85em">${escapeText(`${words.source}: ${names}`)}</p>`,
    )
  }
  return parts.join('\n')
}

/**
 * Draws a verified infographic request. The request is checked again with
 * `parseInfographicRequest`, so a request that skipped verification is
 * refused rather than drawn. Returns `split: true` when a text would need
 * more lines than its place holds or the drawing would be taller than a
 * printed page: nothing is cut, and the model should propose splitting it.
 */
export function renderInfographic(
  verified: VerifiedInfographic,
  options: RenderInfographicOptions,
): RenderInfographicResult {
  const parsed = parseInfographicRequest(verified.request)
  if (!parsed.ok)
    return {
      ok: false,
      reason: `The infographic request is not valid; check it with the request rules first:\n${formatInfographicProblems(parsed.problems)}`,
    }
  const { request } = parsed
  const words = infographicPhrases(options.lang)
  const measure = options.measureText ?? defaultMeasureText(options.fontFamily)
  const sources = verified.sources.map((name) => name.trim()).filter(Boolean)

  let drawing: Drawing
  let banner = { svg: '', height: 0 }
  try {
    if (request.sample) banner = sampleBanner(words, measure)
    drawing = KIND_DRAWERS[request.kind]({
      request,
      f: fitter(measure),
      fmt: valueFormatter(options.lang),
      words,
    })
  } catch (error) {
    if (error instanceof SplitNeeded)
      return {
        ok: false,
        split: true,
        reason: splitReason(request, error.message),
      }
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }

  const offset = banner.height ? banner.height + 12 : 0
  const height = Math.ceil(offset + drawing.height + 4)
  if (height > MAX_FIGURE_HEIGHT)
    return {
      ok: false,
      split: true,
      reason: splitReason(
        request,
        `the drawing would be ${height}px tall, more than one printed page holds (${MAX_FIGURE_HEIGHT}px)`,
      ),
    }

  const title = request.sample ? `${request.title} – ${words.sample}` : request.title
  const body = offset
    ? `${banner.svg}<g transform="translate(0 ${offset})">${drawing.body}</g>`
    : drawing.body
  const svg =
    `<svg viewBox="0 0 ${FIGURE_WIDTH} ${height}" width="${FIGURE_WIDTH}" height="${height}" role="img" style="${SVG_STYLE}">` +
    `<title>${escapeText(title)}</title>${body}</svg>`
  const html = [
    `<figure style="${FIGURE_STYLE}">`,
    `<figcaption style="font-weight:600;margin:0 0 .5em;display:block !important;${KEEP}">${escapeText(request.title)}</figcaption>`,
    `<div style="overflow-x:auto !important;display:block !important;${KEEP}">${svg}</div>`,
    descriptionHtml(drawing.description, words, request.sample, sources, verified.rowSources),
    '</figure>',
  ].join('\n')
  return { ok: true, html }
}

function splitReason(request: InfographicRequest, detail: string): string {
  return (
    `The ${request.kind} diagram "${request.title}" cannot be drawn without cutting text: ${detail}. ` +
    `Do not shorten or drop items. Propose to the user to split it into smaller diagrams ` +
    `(or a kind with more room) and change nothing until they answer.`
  )
}
