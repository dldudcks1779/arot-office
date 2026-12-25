// Reads computed style snapshots from a same-origin script-less preview iframe (same field shape
// as the desktop inspector.js) and defines the style undo-coalescing window.
import type { ComputedSnapshot as InspectorSnapshot } from '../../../../../html/src/renderer/preview/inspector-protocol'

export type ComputedSnapshot = InspectorSnapshot & { readonly fontFamily?: string }

/** Repeated style edits on the same element & property set within this window share one undo step. */
export const STYLE_UNDO_COALESCE_MS = 800

export interface StyleUndoKey {
  readonly start: number
  readonly tag: string
  readonly propsKey: string
  readonly atMs: number
}

/** Stable key for the CSS property set being changed in one style edit. */
export function stylePropsKey(styles: Record<string, string | null>): string {
  return Object.keys(styles)
    .map((k) => k.toLowerCase())
    .sort()
    .join(',')
}

/** Whether a new style edit merges into the previous undo step instead of pushing another. */
export function shouldCoalesceStyleUndo(prev: StyleUndoKey | null, next: StyleUndoKey): boolean {
  if (!prev) return false
  return (
    prev.start === next.start &&
    prev.tag === next.tag &&
    prev.propsKey === next.propsKey &&
    next.atMs - prev.atMs <= STYLE_UNDO_COALESCE_MS
  )
}

function roundPx(value: string): string {
  if (!value || !value.endsWith('px')) return value
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return value
  return String(Math.round(parsed * 10) / 10)
}

/** Converts `rgb(...)` / `rgba(...)` computed colors to `#rrggbb`, returning '' when transparent. */
export function rgbToHex(rgb: string): string {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(rgb || '')
  if (!match) return ''
  if (match[4] !== undefined && Number(match[4]) === 0) return ''
  const hex = (n: string) => Number(n).toString(16).padStart(2, '0')
  return `#${hex(match[1]!)}${hex(match[2]!)}${hex(match[3]!)}`
}

/** Parses a numeric pixel string (`"24"` or `"24px"`) with a finite fallback. */
export function parsePxNumber(value: string, fallback: number): number {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * Reads effective styles from a live preview element without injecting any script into the frame.
 * Matches `snapshot(el)` in `apps/html/src/renderer/preview/inspector.js`.
 */
export function readElementSnapshot(el: Element, frameWindow: Window): ComputedSnapshot {
  const c = frameWindow.getComputedStyle(el)
  const htmlEl = el as HTMLElement
  const style = htmlEl.style
  const isImg = el.tagName.toUpperCase() === 'IMG'
  const imgEl = isImg ? (el as HTMLImageElement) : null
  return {
    color: rgbToHex(c.color),
    fontFamily: c.fontFamily,
    fontSize: roundPx(c.fontSize),
    fontWeight: c.fontWeight,
    fontStyle: c.fontStyle,
    textAlign: c.textAlign,
    background: rgbToHex(c.backgroundColor),
    backgroundImage: c.backgroundImage,
    width: roundPx(c.width),
    height: roundPx(c.height),
    borderRadius: roundPx(c.borderTopLeftRadius),
    padding: roundPx(c.paddingTop),
    opacity: c.opacity,
    transform: style?.transform ?? '',
    marginLeft: style?.marginLeft ?? '',
    marginRight: style?.marginRight ?? '',
    objectFit: c.objectFit,
    ...(imgEl
      ? {
          image: {
            src: imgEl.getAttribute('src') || '',
            alt: imgEl.getAttribute('alt') || '',
            naturalWidth: imgEl.naturalWidth || 0,
            naturalHeight: imgEl.naturalHeight || 0,
          },
        }
      : {}),
  }
}
