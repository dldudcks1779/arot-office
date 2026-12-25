/**
 * Set Up Slide Show: how the show advances on its own.
 *
 * The choice lives in the editor for the open document only. It is never
 * written into the .pptx; the saved per-slide timings (<p:transition advTm>,
 * written by Rehearse Timings) are only read.
 *
 * Auto mode waits for the slide's in-page animations: remaining click steps
 * play one after another, and the slide turns once the last one finished and
 * the delay has passed. Any navigation or animation change re-arms the timer,
 * and while the show is held (blank screen, menu, paused timer) nothing fires.
 */
import { useEffect, useRef } from 'react'

export type ShowAdvanceMode = 'manual' | 'timings' | 'interval'

export interface ShowSetup {
  /** manual = clicks/keys only; timings = each slide's saved advTm; interval = the same delay for every slide */
  advance: ShowAdvanceMode
  /** Seconds per slide for the interval mode */
  intervalSec: number
  /** Wrap from the last slide back to the first instead of the end screen */
  loop: boolean
}

export const SHOW_INTERVAL_MIN_SEC = 1
export const SHOW_INTERVAL_MAX_SEC = 3600

export const DEFAULT_SHOW_SETUP: ShowSetup = { advance: 'manual', intervalSec: 20, loop: false }

/** Floor for saved timings: a deck of zero timings in a loop must not spin the renderer */
export const MIN_AUTO_DELAY_MS = 250

/** Pause between two click steps that auto mode plays for the presenter */
export const AUTO_STEP_GAP_MS = 0

/** Whole seconds in the allowed range, or null when the text is not one */
export function parseIntervalSec(text: string): number | null {
  const s = text.trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return n >= SHOW_INTERVAL_MIN_SEC && n <= SHOW_INTERVAL_MAX_SEC ? n : null
}

/** Whether the show advances on its own at all */
export function isAutoAdvance(setup: ShowSetup): boolean {
  return setup.advance !== 'manual'
}

/**
 * Delay before the slide turns once its animations are done, or null when this
 * slide waits for the presenter (manual mode, or no saved timing on the slide).
 */
export function slideAutoDelayMs(
  setup: ShowSetup,
  savedMs: number | null | undefined,
): number | null {
  if (setup.advance === 'interval') {
    const sec = Math.min(
      SHOW_INTERVAL_MAX_SEC,
      Math.max(SHOW_INTERVAL_MIN_SEC, Math.round(setup.intervalSec)),
    )
    return Number.isFinite(sec) ? sec * 1000 : null
  }
  if (setup.advance === 'timings') {
    if (savedMs == null || !Number.isFinite(savedMs) || savedMs < 0) return null
    return Math.max(MIN_AUTO_DELAY_MS, savedMs)
  }
  return null
}

export interface AutoAdvanceInput {
  /** slideAutoDelayMs for the current slide */
  delayMs: number | null
  /** Blank screen, menu, slide grid, paused timer, not yet revealed */
  held: boolean
  /** The end-of-show screen is up */
  ended: boolean
  /** An animation step is running */
  playing: boolean
  /** Click steps are still waiting on this slide */
  pending: boolean
}

export type AutoAdvancePlan = { kind: 'step' | 'turn'; delayMs: number } | null

/** What the timer should do next for the current show state */
export function planAutoAdvance(s: AutoAdvanceInput): AutoAdvancePlan {
  if (s.delayMs == null || s.held || s.ended || s.playing) return null
  if (s.pending) return { kind: 'step', delayMs: AUTO_STEP_GAP_MS }
  return { kind: 'turn', delayMs: s.delayMs }
}

export interface TimerApi {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const windowTimers: TimerApi = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof globalThis.setTimeout>),
}

/** Arm one timer for the plan; returns the disarm function (no-op for a null plan) */
export function armAutoAdvance(
  plan: AutoAdvancePlan,
  fire: (kind: 'step' | 'turn') => void,
  timers: TimerApi = windowTimers,
): () => void {
  if (!plan) return () => {}
  const h = timers.setTimeout(() => fire(plan.kind), plan.delayMs)
  return () => timers.clearTimeout(h)
}

/**
 * Keep one timer armed for the plan. resetKey changes on every navigation and
 * animation change, which disarms the old timer and starts the delay afresh.
 */
export function useAutoAdvance(
  plan: AutoAdvancePlan,
  resetKey: string,
  fire: (kind: 'step' | 'turn') => void,
): void {
  const fireRef = useRef(fire)
  fireRef.current = fire
  const kind = plan?.kind ?? null
  const delayMs = plan?.delayMs ?? null
  useEffect(() => {
    if (kind == null || delayMs == null) return
    return armAutoAdvance({ kind, delayMs }, (k) => fireRef.current(k))
  }, [kind, delayMs, resetKey])
}
