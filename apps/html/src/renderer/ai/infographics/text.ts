/**
 * Text helpers of the infographic writer: escaping, measuring and line
 * breaking. Nothing here shortens a text; a text that does not fit is
 * reported by the caller as a reason to split the diagram.
 */

/** Width in CSS pixels of `text` set at `fontPx` in the document's body font. */
export type MeasureText = (text: string, fontPx: number) => number

/** Escapes a text for HTML content, HTML attributes and SVG alike. */
export function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** A character set one em wide: Hangul, CJK ideographs, kana and full-width forms. */
export function isWideCharacter(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    code >= 0x20000
  )
}

/**
 * A measurement that needs no font: wide characters one em, every other
 * character 0.6 em, which is wider than the average letter of common body
 * fonts, so a line it accepts fits in the real font too.
 */
export function estimateTextWidth(text: string, fontPx: number): number {
  let ems = 0
  for (const char of text) ems += isWideCharacter(char.codePointAt(0)!) ? 1 : 0.6
  return ems * fontPx
}

/** Used when no font family is given: the system fonts a page falls back to. */
const FALLBACK_FAMILY =
  'system-ui, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", sans-serif'
/** Room for the document's own font being wider than the one measured. */
const CANVAS_SAFETY = 1.08

let canvasContext: CanvasRenderingContext2D | null | undefined

function measuringContext(): CanvasRenderingContext2D | null {
  if (canvasContext !== undefined) return canvasContext
  canvasContext = null
  try {
    if (typeof document !== 'undefined')
      canvasContext = document.createElement('canvas').getContext('2d')
  } catch {
    canvasContext = null
  }
  return canvasContext
}

/**
 * Measures with a canvas in the given font family, falling back to
 * `estimateTextWidth` where no canvas is available or it reports nothing.
 */
export function defaultMeasureText(fontFamily?: string): MeasureText {
  const family = fontFamily?.trim() || FALLBACK_FAMILY
  return (text, fontPx) => {
    const context = measuringContext()
    if (context) {
      context.font = `${fontPx}px ${family}`
      const width = context.measureText(text).width
      if (width > 0 && Number.isFinite(width)) return width * CANVAS_SAFETY
    }
    return estimateTextWidth(text, fontPx)
  }
}

/** Bold glyphs are wider than the regular ones measured. */
const BOLD_FACTOR = 1.06

/**
 * Breaks a text into lines no wider than `maxWidth`: at spaces first, inside
 * a word only when the word alone is wider than a line. Line breaks in the
 * text start a new line. No character is dropped except the spaces at a break.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  fontPx: number,
  measure: MeasureText,
  bold = false,
): string[] {
  const width = (part: string) => measure(part, fontPx) * (bold ? BOLD_FACTOR : 1)
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (width(candidate) <= maxWidth) {
        line = candidate
        continue
      }
      if (line) lines.push(line)
      line = ''
      if (width(word) <= maxWidth) {
        line = word
        continue
      }
      for (const char of word) {
        if (line && width(line + char) > maxWidth) {
          lines.push(line)
          line = char
        } else line += char
      }
    }
    if (line) lines.push(line)
  }
  return lines
}
