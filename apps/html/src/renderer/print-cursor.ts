import { elementCovering, type ElementEntry, type ParseMap } from './document/parse-map'

/**
 * Preview-only cursor marker injection for the HTML editor's print dialog.
 *
 * Injects an id (reusing a safe existing id when present) on the selected or
 * caret-covering body element plus a `display: none` fragment link so Chromium's
 * printToPDF emits a PDF named destination on the page holding that element.
 * Only sent to `printJobPages` for initial page detection; actual printing and
 * PDF/image export always use the untouched document text.
 */

export const HTML_PRINT_CURSOR_MARKER_PREFIX = '__genoffice_print_cursor__'

export interface HtmlCursorProbe {
  cursorHtml: string
  cursorMarkerId: string
}

const NON_BODY_TAGS = new Set([
  'html',
  'head',
  'body',
  'title',
  'meta',
  'link',
  'style',
  'script',
  'noscript',
  'base',
])

const SAFE_ID_RE = /^[A-Za-z_][A-Za-z0-9_:-]*$/
const ID_ATTR_RE = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i
const BODY_CLOSE_RE = /<\/body\s*>/gi

function isInsideHead(map: ParseMap, entry: ElementEntry): boolean {
  let cur: ElementEntry | undefined = entry
  while (cur) {
    if (cur.tag === 'head') return true
    cur = cur.parentSid !== null ? map.bySid.get(cur.parentSid) : undefined
  }
  return false
}

function pickUniqueMarkerId(html: string): string {
  if (!html.includes(HTML_PRINT_CURSOR_MARKER_PREFIX)) return HTML_PRINT_CURSOR_MARKER_PREFIX
  let n = 1
  while (html.includes(`${HTML_PRINT_CURSOR_MARKER_PREFIX}_${n}`)) n++
  return `${HTML_PRINT_CURSOR_MARKER_PREFIX}_${n}`
}

function findBodyElement(
  map: ParseMap,
  htmlLength: number,
  selectedSid: number | null,
  cursorPos: number | null,
): ElementEntry | null {
  let entry: ElementEntry | undefined =
    selectedSid !== null ? map.bySid.get(selectedSid) : undefined
  if (!entry && cursorPos !== null && htmlLength > 0) {
    const pos = Math.min(Math.max(cursorPos, 0), htmlLength)
    entry = elementCovering(map, pos, Math.min(pos + 1, htmlLength)) ?? undefined
  }
  while (entry && NON_BODY_TAGS.has(entry.tag)) {
    entry = entry.parentSid !== null ? map.bySid.get(entry.parentSid) : undefined
  }
  if (!entry || isInsideHead(map, entry)) return null
  return entry
}

function insertHiddenAnchor(html: string, markerId: string): string {
  const anchor = `<a href="#${markerId}" style="display:none" aria-hidden="true"></a>`
  let lastMatchIndex = -1
  BODY_CLOSE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = BODY_CLOSE_RE.exec(html)) !== null) {
    lastMatchIndex = match.index
  }
  if (lastMatchIndex >= 0) {
    return `${html.slice(0, lastMatchIndex)}${anchor}${html.slice(lastMatchIndex)}`
  }
  return `${html}${anchor}`
}

/**
 * Build a preview-only HTML string carrying a hidden named-destination anchor
 * for the selected or caret-covering body element, or null if none can be placed.
 */
export function buildHtmlCursorProbe(
  html: string,
  map: ParseMap,
  selectedSid: number | null,
  cursorPos: number | null,
): HtmlCursorProbe | null {
  const entry = findBodyElement(map, html.length, selectedSid, cursorPos)
  if (!entry) return null
  const [start, end] = entry.startTag
  if (start < 0 || end <= start || end > html.length) return null

  const startTagText = html.slice(start, end)
  const idMatch = ID_ATTR_RE.exec(startTagText)
  const existingId = idMatch?.[1] ?? idMatch?.[2] ?? idMatch?.[3] ?? ''

  let markedHtml = html
  let markerId: string
  if (existingId && SAFE_ID_RE.test(existingId)) {
    markerId = existingId
  } else if (idMatch) {
    // Do not duplicate an existing non-ASCII/unusual id attribute on the tag.
    return null
  } else {
    const insertAt = startTagText.endsWith('/>')
      ? end - 2
      : startTagText.endsWith('>')
        ? end - 1
        : -1
    if (insertAt < start) return null
    markerId = pickUniqueMarkerId(html)
    markedHtml = `${html.slice(0, insertAt)} id="${markerId}"${html.slice(insertAt)}`
  }

  return {
    cursorHtml: insertHiddenAnchor(markedHtml, markerId),
    cursorMarkerId: markerId,
  }
}
