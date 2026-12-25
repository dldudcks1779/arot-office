/**
 * SVG building blocks of the infographic writer. Every element is styled by
 * its own attributes: no id, class, style block or reference to another
 * element, so a figure can sit in any page, any number of times.
 */
import { escapeText, wrapText, type MeasureText } from './text'

/** Width of the drawing in CSS pixels: below the A4 body width, so print does not scale it. */
export const FIGURE_WIDTH = 640
/** Taller drawings do not fit on one printed page and are split instead. */
export const MAX_FIGURE_HEIGHT = 900
export const PAD = 16
export const LINE_HEIGHT = 1.3

/** The page brief's colors, with a neutral fallback for pages without one. */
export const COLOR = {
  primary: 'var(--brief-primary,#3b6ea5)',
  accent: 'var(--brief-accent,#c2410c)',
  text: 'var(--brief-text,#1f2933)',
  surface: 'var(--brief-surface,#f3f5f8)',
  bg: 'var(--brief-bg,#ffffff)',
} as const

/** A text that does not fit; the diagram should be split rather than the text cut. */
export class SplitNeeded extends Error {}

/** Rounds a coordinate for the markup. */
export function px(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return String(rounded === 0 ? 0 : rounded)
}

export function blockHeight(lines: readonly string[], size: number): number {
  return lines.length * size * LINE_HEIGHT
}

export interface Fitter {
  measure: MeasureText
  /**
   * Wraps a text into at most `maxLines` lines of `width`, or throws
   * SplitNeeded naming `where` (for example "the label of rows[2]").
   */
  fit(
    text: string,
    width: number,
    size: number,
    maxLines: number,
    where: string,
    bold?: boolean,
  ): string[]
  width(text: string, size: number, bold?: boolean): number
}

export function fitter(measure: MeasureText): Fitter {
  return {
    measure,
    fit(text, width, size, maxLines, where, bold = false) {
      if (!text) return []
      const lines = wrapText(text, width, size, measure, bold)
      if (lines.length > maxLines)
        throw new SplitNeeded(
          `${where} needs ${lines.length} lines at this width, but at most ${maxLines} fit`,
        )
      return lines
    },
    width(text, size, bold = false) {
      return measure(text, size) * (bold ? 1.06 : 1)
    },
  }
}

export interface TextStyle {
  size: number
  bold?: boolean
  anchor?: 'start' | 'middle' | 'end'
  /** Softer text color for secondary lines. */
  muted?: boolean
  /** A palette color instead of the text color. */
  color?: string
}

/** A text block whose first line's top edge is at `top`. */
export function textBlock(
  lines: readonly string[],
  x: number,
  top: number,
  style: TextStyle,
): string {
  if (lines.length === 0) return ''
  const step = style.size * LINE_HEIGHT
  const baseline = (i: number) => top + style.size * 0.95 + i * step
  const attributes = [
    `x="${px(x)}"`,
    `y="${px(baseline(0))}"`,
    `font-size="${style.size}"`,
    style.bold ? 'font-weight="600"' : '',
    style.anchor && style.anchor !== 'start' ? `text-anchor="${style.anchor}"` : '',
    style.color ? `style="fill:${style.color}"` : 'fill="currentColor"',
    style.muted ? 'fill-opacity="0.78"' : '',
  ]
    .filter(Boolean)
    .join(' ')
  if (lines.length === 1) return `<text ${attributes}>${escapeText(lines[0]!)}</text>`
  const spans = lines
    .map((line, i) => `<tspan x="${px(x)}" y="${px(baseline(i))}">${escapeText(line)}</tspan>`)
    .join('')
  return `<text ${attributes}>${spans}</text>`
}

/** One line of text centered on `(x, y)`. */
export function centeredText(text: string, x: number, y: number, style: TextStyle): string {
  return textBlock([text], x, y - style.size * 0.62, { ...style, anchor: 'middle' })
}

export function rect(
  x: number,
  y: number,
  width: number,
  height: number,
  style: string,
  extra = '',
): string {
  return `<rect x="${px(x)}" y="${px(y)}" width="${px(Math.max(0, width))}" height="${px(height)}"${extra ? ` ${extra}` : ''} style="${style}"/>`
}

export function line(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  style: string,
  extra = '',
): string {
  return `<line x1="${px(x1)}" y1="${px(y1)}" x2="${px(x2)}" y2="${px(y2)}"${extra ? ` ${extra}` : ''} style="${style}"/>`
}

export function circle(cx: number, cy: number, r: number, style: string, extra = ''): string {
  return `<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(r)}"${extra ? ` ${extra}` : ''} style="${style}"/>`
}

export function path(d: string, style: string, extra = ''): string {
  return `<path d="${d}"${extra ? ` ${extra}` : ''} style="${style}"/>`
}

export function polygon(
  points: readonly (readonly [number, number])[],
  style: string,
  extra = '',
): string {
  const list = points.map(([x, y]) => `${px(x)},${px(y)}`).join(' ')
  return `<polygon points="${list}"${extra ? ` ${extra}` : ''} style="${style}"/>`
}

/** A numbered marker: a ring with the number in it. */
export function numberMarker(n: number, cx: number, cy: number, r: number, size: number): string {
  return (
    circle(cx, cy, r, `fill:${COLOR.bg};stroke:${COLOR.primary}`, 'stroke-width="2"') +
    centeredText(String(n), cx, cy, { size, bold: true, color: COLOR.primary })
  )
}
