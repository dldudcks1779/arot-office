// Holds the hide/show state of one floating row and gives the editors below it the functions
// to report with. Outside a provider every report is a no-op.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { FloatingVisibility } from './FloatingRow'
import {
  attachFloatingSurface,
  type FloatingSurfaceBinding,
  type FloatingSurfaceOptions,
} from './floatingSurface'
import {
  floatingHideReducer,
  floatingVisibility,
  INITIAL_FLOATING_HIDE,
  type FloatingEnvironment,
  type FloatingHideEvent,
  type FloatingHideState,
} from './floatingVisibility'

/** Stable for the life of the row; safe in effect dependencies. */
export interface FloatingReporter {
  /**
   * Watches a scrolling element or the document of an own-origin frame, and starts shown.
   * Returns the detach function.
   */
  attach(target: HTMLElement | Document, options?: FloatingSurfaceOptions): () => void
  /** Call right before moving the scroll place in code. */
  programScroll(): void
  /** The document's size may have changed without an event. */
  refresh(): void
  /** Text is selected (only for `selection: 'reported'`). */
  selecting(on: boolean): void
  /** Two fingers are zooming. */
  zooming(on: boolean): void
  /** The reader moved a view that draws its own scrolling (a grid). Positive is on. */
  scrolled(report: { delta: number; fromStart: number; fromEnd: number }): void
  blankTap(): void
  /** The reader's own show/hide tap (a book turned page by page): attach nothing for it. */
  toggle(): void
  hide(): void
  /** A document was opened or its view changed. `attach` does this itself. */
  reset(): void
}

interface Host extends FloatingReporter {
  freeze(on: boolean): void
  /** 840 px and up: two taps do not fit the width. */
  wide(on: boolean): void
}

const noop = () => {}
const OUTSIDE: Host = {
  attach: () => noop,
  programScroll: noop,
  refresh: noop,
  selecting: noop,
  zooming: noop,
  scrolled: noop,
  blankTap: noop,
  toggle: noop,
  hide: noop,
  reset: noop,
  freeze: noop,
  wide: noop,
}

const HostContext = createContext<Host>(OUTSIDE)

/** Sheets, questions and menus that may lie over or beside the document. */
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"]'

/** The distance scrolled so far alone changes nothing on screen: no render for it. */
function sameOnScreen(a: FloatingHideState, b: FloatingHideState): boolean {
  return (
    a.scrolledAway === b.scrolledAway &&
    a.selecting === b.selecting &&
    a.zooming === b.zooming &&
    a.scrollable === b.scrollable &&
    a.frozen === b.frozen &&
    a.kept === b.kept
  )
}

function createHost(onChange: (state: FloatingHideState) => void) {
  let state = INITIAL_FLOATING_HIDE
  let openBars = 0
  let wide = false
  let layer: Element | null = null
  let layers: MutationObserver | null = null
  const bindings = new Set<FloatingSurfaceBinding>()

  const apply = (event: FloatingHideEvent) => {
    const next = floatingHideReducer(state, event)
    if (next === state) return
    state = next
    onChange(next)
  }
  const stopWatching = () => {
    layers?.disconnect()
    layers = null
  }
  const syncFreeze = () => {
    if (!layer?.isConnected) layer = document.querySelector(OPEN_LAYER)
    if (!layer) stopWatching()
    else if (!layers && typeof MutationObserver !== 'undefined') {
      layers = new MutationObserver(syncFreeze)
      layers.observe(document.body, { childList: true, subtree: true })
    }
    apply({ type: 'freeze', on: layer !== null || openBars > 0 })
  }
  // An open layer is looked up only when a report would change the screen (not on every scroll
  // event) and is then watched until it has closed.
  const dispatch = (event: FloatingHideEvent) => {
    if (!sameOnScreen(state, floatingHideReducer(state, event))) syncFreeze()
    apply(event)
  }

  const host: Host = {
    attach(target, options) {
      dispatch({ type: 'reset' })
      const binding = attachFloatingSurface(target, dispatch, {
        ...options,
        onDoubleTap: () => {
          if (!wide) options?.onDoubleTap?.()
        },
      })
      bindings.add(binding)
      return () => {
        bindings.delete(binding)
        binding.dispose()
        dispatch({ type: 'reset' })
      }
    },
    programScroll: () => bindings.forEach((binding) => binding.programScroll()),
    refresh: () => bindings.forEach((binding) => binding.refresh()),
    selecting: (on) => dispatch({ type: 'selecting', on }),
    zooming: (on) => dispatch({ type: 'zooming', on }),
    scrolled: (report) => dispatch({ type: 'scroll', by: 'user', ...report }),
    blankTap: () => dispatch({ type: 'blankTap' }),
    toggle: () => dispatch({ type: 'toggle' }),
    hide: () => dispatch({ type: 'hide' }),
    reset: () => dispatch({ type: 'reset' }),
    freeze(on) {
      openBars = Math.max(0, openBars + (on ? 1 : -1))
      syncFreeze()
    },
    wide(on) {
      wide = on
    },
  }
  return { host, stopWatching }
}

export interface FloatingVisibilityProviderProps extends FloatingEnvironment {
  readonly children: (visibility: FloatingVisibility) => ReactNode
}

/** Around a FloatingRow: decides its `visibility` from what the editors below it report. */
export function FloatingVisibilityProvider({ children, ...env }: FloatingVisibilityProviderProps) {
  const [state, setState] = useState(INITIAL_FLOATING_HIDE)
  const { host, stopWatching } = useMemo(
    () => createHost((next) => setState((old) => (sameOnScreen(old, next) ? old : next))),
    [],
  )
  useEffect(() => stopWatching, [stopWatching])
  // What was reported while hiding is not allowed must not hide the row once it is, so every
  // such change starts shown.
  const { editing, wide } = env
  const assisted = env.screenReader === true || env.hardwareKeyboard === true
  const rules = `${editing} ${wide} ${assisted}`
  useLayoutEffect(() => host.wide(wide), [host, wide])
  const oldRules = useRef(rules)
  useLayoutEffect(() => {
    if (oldRules.current === rules) return
    oldRules.current = rules
    host.reset()
    // the reset forgets what the documents measured
    host.refresh()
  }, [host, rules])
  return (
    <HostContext.Provider value={host}>
      {children(floatingVisibility(state, env))}
    </HostContext.Provider>
  )
}

export function useFloatingReporter(): FloatingReporter {
  return useContext(HostContext)
}

/**
 * Watches the element in `ref` while `active`. Changed callbacks in `options` are used without
 * attaching again; `nested`, `progress` and `selection` are read when it attaches.
 */
export function useFloatingSurface(
  ref: RefObject<HTMLElement | null>,
  options: FloatingSurfaceOptions = {},
  active = true,
): void {
  const reporter = useFloatingReporter()
  const latest = useRef(options)
  latest.current = options
  useEffect(() => {
    const el = ref.current
    if (!active || !el) return
    const { nested, selection, progress } = latest.current
    return reporter.attach(el, {
      nested,
      selection,
      progress,
      isBlank: (target) => latest.current.isBlank?.(target) !== false,
      onDoubleTap: () => latest.current.onDoubleTap?.(),
    })
  }, [active, ref, reporter])
}

/** useFloatingSurface for an editor that renders the shell itself: put it among its children. */
export function FloatingSurface({
  target,
  active,
  ...options
}: FloatingSurfaceOptions & {
  readonly target: RefObject<HTMLElement | null>
  readonly active?: boolean
}): null {
  useFloatingSurface(target, options, active)
  return null
}

/** Render it inside the document area for a find bar or a menu that is not a dialog. */
export function FloatingFreeze({ active }: { readonly active: boolean }): null {
  const host = useContext(HostContext)
  useLayoutEffect(() => {
    if (!active) return
    host.freeze(true)
    return () => host.freeze(false)
  }, [active, host])
  return null
}
