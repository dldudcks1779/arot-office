import { useEffect, useState } from 'react'

/**
 * Window size classes of the mobile design system, judged by the web view's
 * own width (not the device model), so split screen and foldables switch at once.
 * compact < 600 <= medium < 840 <= expanded < 1200 <= large
 */
export type MobileWindowClass = 'compact' | 'medium' | 'expanded' | 'large'

export const MOBILE_WINDOW_MEDIUM_PX = 600
export const MOBILE_WINDOW_EXPANDED_PX = 840
export const MOBILE_WINDOW_LARGE_PX = 1200

/** From this width the editor docks side panels (expanded and up). */
export const MOBILE_TABLET_BREAKPOINT_PX = MOBILE_WINDOW_EXPANDED_PX

export interface ViewportLayoutState {
  readonly width: number
  readonly windowClass: MobileWindowClass
  readonly isTablet: boolean
  readonly keyboardInsetPx: number
}

export function windowClassForWidth(width: number): MobileWindowClass {
  if (width >= MOBILE_WINDOW_LARGE_PX) return 'large'
  if (width >= MOBILE_WINDOW_EXPANDED_PX) return 'expanded'
  if (width >= MOBILE_WINDOW_MEDIUM_PX) return 'medium'
  return 'compact'
}

function readViewportState(breakpointPx: number): ViewportLayoutState {
  if (typeof window === 'undefined') {
    return { width: 390, windowClass: 'compact', isTablet: false, keyboardInsetPx: 0 }
  }
  const width = window.innerWidth
  const vv = window.visualViewport
  const keyboardInsetPx = vv
    ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
    : 0
  return {
    width,
    windowClass: windowClassForWidth(width),
    isTablet: width >= breakpointPx,
    keyboardInsetPx,
  }
}

/** Below this visible height (a phone on its side, its keyboard up) the text gets all the room. */
const SHORT_WINDOW_PX = 280

/**
 * The system's font size as a factor, from the Android side (`IeumFilePlugin.kt`), which also sets
 * the root font size to it. App text is in rem and follows; a document's own sizes do not.
 */
export function systemFontScale(): number {
  const scale =
    typeof window === 'undefined' ? 1 : (window as { __ieumFontScale?: unknown }).__ieumFontScale
  return typeof scale === 'number' && scale > 0 ? scale : 1
}

/** Publishes the layout to CSS: `data-window` on <html> and `--m-kb` (keyboard height).
 * `data-short` while there is only room for the text: the formatting bars step aside (shell.css). */
function publishToRoot(state: ViewportLayoutState): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (root.dataset.window !== state.windowClass) root.dataset.window = state.windowClass
  root.style.setProperty('--m-kb', `${state.keyboardInsetPx}px`)
}

function publishShort(): void {
  const height = window.visualViewport?.height ?? window.innerHeight
  document.documentElement.toggleAttribute('data-short', height > 0 && height < SHORT_WINDOW_PX)
}

/** True when `el` is an editable form control or contenteditable element. */
function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'INPUT') return true
  if (el instanceof HTMLElement && el.isContentEditable) return true
  const ce = el.getAttribute('contenteditable')
  return ce === '' || ce === 'true'
}

/**
 * Keeps the root document and outer shell containers pinned to (0, 0) so iOS WKWebView
 * keyboard avoidance cannot scroll the top app bar into the status bar or Dynamic Island.
 */
function resetRootViewportScroll(): void {
  if (typeof window === 'undefined') return
  const vv = window.visualViewport
  const docEl = typeof document !== 'undefined' ? document.documentElement : null
  const body = typeof document !== 'undefined' ? document.body : null
  const drifted =
    window.scrollY !== 0 ||
    window.scrollX !== 0 ||
    (docEl !== null && (docEl.scrollTop !== 0 || docEl.scrollLeft !== 0)) ||
    (body !== null && (body.scrollTop !== 0 || body.scrollLeft !== 0)) ||
    (vv !== null && vv !== undefined && (vv.offsetTop !== 0 || vv.offsetLeft !== 0))
  if (drifted && typeof window.scrollTo === 'function') {
    window.scrollTo(0, 0)
  }
  if (docEl) {
    if (docEl.scrollTop !== 0) docEl.scrollTop = 0
    if (docEl.scrollLeft !== 0) docEl.scrollLeft = 0
  }
  if (body) {
    if (body.scrollTop !== 0) body.scrollTop = 0
    if (body.scrollLeft !== 0) body.scrollLeft = 0
  }
  if (typeof document !== 'undefined') {
    const root = document.getElementById('root')
    if (root) {
      if (root.scrollTop !== 0) root.scrollTop = 0
      if (root.scrollLeft !== 0) root.scrollLeft = 0
    }
    for (const shell of document.querySelectorAll<HTMLElement>(
      '.mobile-shell, .mobile-workspace-row',
    )) {
      if (shell.scrollTop !== 0) shell.scrollTop = 0
      if (shell.scrollLeft !== 0) shell.scrollLeft = 0
    }
  }
}

export function useViewportLayout(breakpointPx = MOBILE_TABLET_BREAKPOINT_PX): ViewportLayoutState {
  const [state, setState] = useState<ViewportLayoutState>(() => readViewportState(breakpointPx))

  useEffect(() => {
    if (typeof window === 'undefined') return
    let rafId: number | null = null
    const timers: Array<ReturnType<typeof setTimeout>> = []
    const clearTimers = () => {
      while (timers.length > 0) {
        const id = timers.pop()
        if (id !== undefined) clearTimeout(id)
      }
    }
    let last: ViewportLayoutState | null = null
    const update = () => {
      if (typeof document === 'undefined') return
      resetRootViewportScroll()
      publishShort()
      const next = readViewportState(breakpointPx)
      // The delayed re-checks mostly find nothing new; skip the re-render then.
      if (
        last &&
        last.width === next.width &&
        last.windowClass === next.windowClass &&
        last.isTablet === next.isTablet &&
        last.keyboardInsetPx === next.keyboardInsetPx
      ) {
        return
      }
      last = next
      publishToRoot(next)
      setState(next)
    }
    const scheduleUpdate = () => {
      update()
      if (typeof window.requestAnimationFrame === 'function') {
        if (rafId !== null) window.cancelAnimationFrame(rafId)
        rafId = window.requestAnimationFrame(() => {
          rafId = null
          update()
        })
      }
      clearTimers()
      // Catch late iOS WKWebView keyboard-reveal scroll animations after tap/focus settles.
      timers.push(setTimeout(update, 100))
      timers.push(setTimeout(update, 300))
    }
    const onEditableInteraction = (event: Event) => {
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
        scheduleUpdate()
      }
    }
    const onSelectionChange = () => {
      if (!isEditableTarget(document.activeElement)) return
      // selectionchange fires on every keystroke; only re-pin when the page actually drifted.
      const drifted =
        window.scrollY !== 0 ||
        (window.visualViewport?.offsetTop ?? 0) !== 0 ||
        (document.scrollingElement?.scrollTop ?? 0) !== 0
      if (drifted) scheduleUpdate()
    }
    window.addEventListener('resize', scheduleUpdate)
    window.addEventListener('scroll', update)
    document.addEventListener('focusin', scheduleUpdate)
    document.addEventListener('pointerup', onEditableInteraction, true)
    document.addEventListener('touchend', onEditableInteraction, true)
    document.addEventListener('selectionchange', onSelectionChange)
    const vv = window.visualViewport
    vv?.addEventListener('resize', scheduleUpdate)
    vv?.addEventListener('scroll', scheduleUpdate)
    update()
    return () => {
      clearTimers()
      if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
      window.removeEventListener('resize', scheduleUpdate)
      window.removeEventListener('scroll', update)
      document.removeEventListener('focusin', scheduleUpdate)
      document.removeEventListener('pointerup', onEditableInteraction, true)
      document.removeEventListener('touchend', onEditableInteraction, true)
      document.removeEventListener('selectionchange', onSelectionChange)
      vv?.removeEventListener('resize', scheduleUpdate)
      vv?.removeEventListener('scroll', scheduleUpdate)
    }
  }, [breakpointPx])

  return state
}
