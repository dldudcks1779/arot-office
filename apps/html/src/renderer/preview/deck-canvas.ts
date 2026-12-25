import type { SlideReport } from './inspector-protocol'

/** Fixed size a deck is laid out at inside its preview frame */
export interface DeckCanvas {
  width: number
  height: number
}

/** 16:9, the size a deck that just fills its window is drawn at */
export const DEFAULT_DECK_CANVAS: DeckCanvas = { width: 1920, height: 1080 }

/** Room left around a fitted slide on each side of the stage, css px */
const STAGE_MARGIN = 16

/** Smallest scale a frame is ever drawn at: a collapsed stage still shows something */
const MIN_SCALE = 0.01

function sameCanvas(a: DeckCanvas, b: DeckCanvas): boolean {
  return a.width === b.width && a.height === b.height
}

/**
 * The canvas the next slide report asks for. 'viewport' keeps the previous one
 * (or the default); no report or a page that scrolls instead of paging clears
 * it; a px size wins. Returns `prev` itself when the size did not change.
 */
export function nextDeckCanvas(
  prev: DeckCanvas | null,
  report: SlideReport | null,
): DeckCanvas | null {
  if (!report) return null
  const canvas = report.canvas
  if (canvas === 'viewport') return prev ?? DEFAULT_DECK_CANVAS
  if (!canvas) return null
  if (prev && sameCanvas(prev, canvas)) return prev
  return { width: canvas.width, height: canvas.height }
}

/**
 * Css scale of the frame: the deck fitted into the stage (16px margin each
 * side) times zoom percent / 100. Never 0, NaN or Infinity.
 */
export function deckScale(
  stage: { width: number; height: number },
  canvas: DeckCanvas,
  zoomPercent: number,
): number {
  const zoom = Number.isFinite(zoomPercent) ? zoomPercent / 100 : 1
  const width =
    Number.isFinite(canvas.width) && canvas.width > 0 ? canvas.width : DEFAULT_DECK_CANVAS.width
  const height =
    Number.isFinite(canvas.height) && canvas.height > 0 ? canvas.height : DEFAULT_DECK_CANVAS.height
  const fit = Math.min(
    (stage.width - STAGE_MARGIN * 2) / width,
    (stage.height - STAGE_MARGIN * 2) / height,
  )
  const scale = fit * zoom
  if (!Number.isFinite(scale) || scale <= MIN_SCALE) return MIN_SCALE
  return scale
}
