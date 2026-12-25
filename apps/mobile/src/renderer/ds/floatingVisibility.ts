// When the floating row hides and shows (design system 5.8). Pure: no DOM, no timers.
// FloatingHide.tsx feeds it what the editors report.
import type { FloatingVisibility } from './FloatingRow'

/** Distances and times to tune on devices. */
export const FLOATING_TUNING = {
  /** Scrolling on this far hides. */
  hideAfterPx: 24,
  /** Scrolling back this far shows. */
  showAfterPx: 16,
  /** This close to the start or the end counts as being there. */
  edgePx: 8,
  /** With no more than this left to the end, scrolling on does not start to hide. */
  endKeepPx: 64,
  /** A finger that moved this far is not a tap. */
  tapSlopPx: 10,
  /** A press as long as this is not a tap. */
  tapMs: 400,
  /** No click this long after the finger left means the web view sends none. */
  clickWaitMs: 60,
  doubleTapMs: 300,
  doubleTapPx: 24,
  /** After a finger or wheel, scrolling without a longer pause than this is still theirs. */
  momentumGapMs: 400,
  /** Scroll events this long after a programmatic scroll belong to it. */
  programMs: 150,
  /** A zoom this close (as a ratio) to the fitted one counts as fitted. */
  fitTolerance: 0.02,
} as const

interface Edges {
  /** Pixels already scrolled, and pixels left to scroll. */
  readonly fromStart: number
  readonly fromEnd: number
  /** How much of that is only the room kept free for the floating row. */
  readonly endRoom?: number
}

export type FloatingHideEvent =
  | ({
      readonly type: 'scroll'
      /** Positive towards the end of the document. */
      readonly delta: number
      /** 'program': find, outline, page jumps, restored places, resizes. */
      readonly by: 'user' | 'program'
    } & Edges)
  | ({ readonly type: 'metrics' } & Edges)
  | { readonly type: 'blankTap' }
  /** A tap that hides and shows by itself, or only hides; like a scroll, without scrolling. */
  | { readonly type: 'toggle' | 'hide' }
  | { readonly type: 'selecting' | 'zooming'; readonly on: boolean }
  /** A sheet, find or a menu is open. */
  | { readonly type: 'freeze'; readonly on: boolean }
  /** A document was opened or its view changed. */
  | { readonly type: 'reset' }

type HideCause = 'none' | 'scroll' | 'gesture'

export interface FloatingHideState {
  /** The reader scrolled it away. */
  readonly scrolledAway: boolean
  readonly selecting: boolean
  readonly zooming: boolean
  /** null: the view does not scroll by pixels, or nothing was reported yet. */
  readonly scrollable: boolean | null
  /** Distance so far in the direction that would change the state. */
  readonly travel: number
  readonly frozen: boolean
  /** What is kept on screen while frozen. */
  readonly kept: HideCause
}

export const INITIAL_FLOATING_HIDE: FloatingHideState = {
  scrolledAway: false,
  selecting: false,
  zooming: false,
  scrollable: null,
  travel: 0,
  frozen: false,
  kept: 'none',
}

function cause(state: FloatingHideState): HideCause {
  if (state.scrollable === false) return 'none'
  if (state.selecting || state.zooming) return 'gesture'
  return state.scrolledAway ? 'scroll' : 'none'
}

const shown = (state: FloatingHideState): FloatingHideState =>
  state.scrolledAway || state.travel !== 0 ? { ...state, scrolledAway: false, travel: 0 } : state

function atEdge(state: FloatingHideState, edges: Edges): FloatingHideState {
  const scrollable = edges.fromStart + edges.fromEnd > (edges.endRoom ?? 0) + 1
  const next = state.scrollable === scrollable ? state : { ...state, scrollable }
  const edge = FLOATING_TUNING.edgePx
  return edges.fromStart <= edge || edges.fromEnd <= edge ? shown(next) : next
}

function scrolled(
  before: FloatingHideState,
  event: Extract<FloatingHideEvent, { type: 'scroll' }>,
): FloatingHideState {
  const state = atEdge(before, event)
  const { hideAfterPx, showAfterPx, edgePx, endKeepPx } = FLOATING_TUNING
  if (event.by === 'program' || state.frozen) {
    return state.travel === 0 ? state : { ...state, travel: 0 }
  }
  if (state.scrolledAway) {
    const travel = Math.min(0, state.travel + event.delta)
    return travel <= -showAfterPx ? shown(state) : { ...state, travel }
  }
  // near an edge no distance is kept: it would hide the row on the way back
  const mayHide = event.fromStart > edgePx && event.fromEnd > endKeepPx
  const travel = mayHide ? Math.max(0, state.travel + event.delta) : 0
  return travel >= hideAfterPx ? { ...state, scrolledAway: true, travel: 0 } : { ...state, travel }
}

export function floatingHideReducer(
  state: FloatingHideState,
  event: FloatingHideEvent,
): FloatingHideState {
  switch (event.type) {
    case 'scroll':
      return scrolled(state, event)
    case 'metrics':
      return atEdge(state, event)
    case 'blankTap':
      return state.frozen ? state : shown(state)
    case 'toggle':
    case 'hide': {
      if (state.frozen || state.scrollable === false) return state
      const scrolledAway = event.type === 'hide' || !state.scrolledAway
      return { ...state, scrolledAway, travel: 0 }
    }
    case 'selecting':
    case 'zooming':
      if (state[event.type] === event.on) return state
      return shown({ ...state, [event.type]: event.on })
    case 'freeze':
      if (state.frozen === event.on) return state
      return { ...state, frozen: event.on, kept: cause(state), travel: 0 }
    case 'reset':
      return { ...INITIAL_FLOATING_HIDE, frozen: state.frozen }
  }
}

export interface FloatingEnvironment {
  /** 840 px and up. */
  readonly wide: boolean
  readonly editing: boolean
  /** null: the device could not tell. */
  readonly screenReader: boolean | null
  readonly hardwareKeyboard: boolean | null
  readonly aiBusy: boolean
}

export function floatingVisibility(
  state: FloatingHideState,
  env: FloatingEnvironment,
): FloatingVisibility {
  if (env.wide || env.editing) return 'shown'
  if (env.screenReader === true || env.hardwareKeyboard === true) return 'shown'
  const why = state.frozen ? state.kept : cause(state)
  if (why === 'none') return 'shown'
  return why === 'scroll' && env.aiBusy ? 'busy-only' : 'hidden'
}

/** Whether a zoom is close enough to the fitted one to leave "fit to width" out. */
export function fitsWidth(scale: number, fitScale: number): boolean {
  return fitScale <= 0 || Math.abs(scale / fitScale - 1) <= FLOATING_TUNING.fitTolerance
}
