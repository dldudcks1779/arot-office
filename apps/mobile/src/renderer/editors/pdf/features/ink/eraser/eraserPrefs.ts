// The eraser window's device memory (spec S7, S16 7): the mode and the filter, kept in this
// device's localStorage only. The first values are "whole strokes" and "everything".
import { ERASER_FILTERS, ERASER_MODES, type EraserOptions } from './erasePlan'

/** localStorage key of the eraser's mode and filter. */
export const INK_ERASER_KEY = 'ieum-mobile-pdf-ink-eraser'

export const DEFAULT_ERASER_OPTIONS: EraserOptions = { mode: 'stroke', filter: 'all' }

type PrefsStorage = Pick<Storage, 'getItem' | 'setItem'>

function deviceStorage(): PrefsStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function loadEraserOptions(storage: PrefsStorage | null = deviceStorage()): EraserOptions {
  try {
    const raw = storage?.getItem(INK_ERASER_KEY)
    const value: unknown = raw ? JSON.parse(raw) : null
    const r = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
    return {
      mode: ERASER_MODES.includes(r.mode as EraserOptions['mode'])
        ? (r.mode as EraserOptions['mode'])
        : DEFAULT_ERASER_OPTIONS.mode,
      filter: ERASER_FILTERS.includes(r.filter as EraserOptions['filter'])
        ? (r.filter as EraserOptions['filter'])
        : DEFAULT_ERASER_OPTIONS.filter,
    }
  } catch {
    return DEFAULT_ERASER_OPTIONS
  }
}

export function saveEraserOptions(
  options: EraserOptions,
  storage: PrefsStorage | null = deviceStorage(),
): void {
  try {
    storage?.setItem(INK_ERASER_KEY, JSON.stringify({ mode: options.mode, filter: options.filter }))
  } catch {
    // not remembered: the next start uses the first values
  }
}
