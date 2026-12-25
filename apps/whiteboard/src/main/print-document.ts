/**
 * Pure print/PDF HTML builder for whiteboard pages.
 * Always renders in light color-scheme so exports and printouts are theme-invariant.
 */
import { randomBytes } from 'node:crypto'
import { uprightPageRules } from '@genoffice/electron-utils/print-upright'
import type { PrintPage } from '../shared/ipc'

const PX_PER_INCH = 96

function inchesOf(px: number, fallback: number): number {
  const safe = Number.isFinite(px) && px > 0 ? px : fallback
  return Math.round((safe / PX_PER_INCH) * 1000) / 1000
}

function pxToInches(px: number, fallback: number): string {
  return `${inchesOf(px, fallback)}in`
}

/** The sheet a page is printed on, in inches. */
export const sheetOf = (page: PrintPage): { width: number; height: number } => ({
  width: inchesOf(page.pageWidth, 1123),
  height: inchesOf(page.pageHeight, 794),
})

export function isPrintPage(value: unknown): value is PrintPage {
  if (typeof value !== 'object' || value === null) return false
  const p = value as Record<string, unknown>
  return (
    typeof p.svg === 'string' &&
    /^\s*<svg[\s>]/i.test(p.svg) &&
    ['width', 'height', 'pageWidth', 'pageHeight'].every(
      (k) => typeof p[k] === 'number' && Number.isFinite(p[k] as number) && (p[k] as number) > 0,
    )
  )
}

/** Strips active tags, event handlers, and external URLs from SVG before loading into a print window. */
export function inertSvg(svg: string): string {
  return svg
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s(?:xlink:)?href\s*=\s*("(?:\s*(?:https?:|\/\/|javascript:)[^"]*)"|'(?:\s*(?:https?:|\/\/|javascript:)[^']*)')/gi,
      '',
    )
    .replace(/url\(\s*['"]?\s*(?:https?:|\/\/)[^)]*\)/gi, 'none')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Produces a theme-invariant multi-page HTML document (one sheet per whiteboard page,
 * sized to each page's own pixel dimensions at 96 DPI). `forPrinter` puts every sheet
 * on upright paper, for a job a printer takes one paper for.
 */
export function buildPrintHtml(
  pages: readonly PrintPage[],
  title = '',
  forPrinter = false,
): string {
  const rules: string[] = [
    'html, body { margin: 0; padding: 0; background: #ffffff; color-scheme: light; }',
    '.sheet { display: flex; align-items: center; justify-content: center; overflow: hidden;',
    '  box-sizing: border-box; background: #ffffff; break-after: page; }',
    '.sheet:last-child { break-after: auto; }',
    '.sheet > svg { display: block; max-width: 100%; max-height: 100%; }',
    ...(forPrinter
      ? ['.paper { break-after: page; }', '.paper:last-child { break-after: auto; }']
      : []),
  ]
  const sheets: string[] = []
  pages.forEach((page, index) => {
    const name = `p${index + 1}`
    const sheetSize = sheetOf(page)
    const pw = `${sheetSize.width}in`
    const ph = `${sheetSize.height}in`
    const w = pxToInches(page.width, page.pageWidth)
    const h = pxToInches(page.height, page.pageHeight)
    if (forPrinter) {
      rules.push(
        ...uprightPageRules({
          page: name,
          paper: `.paper-${name}`,
          sheet: `.${name}`,
          ...sheetSize,
          unit: 'in',
        }),
      )
    } else {
      rules.push(`@page ${name} { size: ${pw} ${ph}; margin: 0; }`)
      rules.push(`.${name} { page: ${name}; width: ${pw}; height: ${ph}; }`)
    }
    rules.push(`.${name} > svg { width: ${w}; height: ${h}; }`)
    const sheet = `<div class="sheet ${name}">${inertSvg(page.svg)}</div>`
    sheets.push(forPrinter ? `<div class="paper paper-${name}">${sheet}</div>` : sheet)
  })
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    `<title>${escapeHtml(title.slice(0, 200))}</title>`,
    `<style>\n${rules.join('\n')}\n</style>`,
    '</head><body>',
    sheets.join('\n'),
    '</body></html>',
  ].join('\n')
}

export function isPrintCancel(failureReason: unknown): boolean {
  return typeof failureReason === 'string' && /cancel/i.test(failureReason)
}

const documents = new Map<string, string>()

export function holdPrintDocument(html: string): string {
  const token = randomBytes(16).toString('hex')
  documents.set(token, html)
  return token
}

export function takePrintDocument(token: string): string | null {
  const html = documents.get(token) ?? null
  documents.delete(token)
  return html
}

export function dropPrintDocument(token: string): void {
  documents.delete(token)
}
