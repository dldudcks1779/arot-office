import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { MENU_RESERVE_EVENT } from '../../studio-plugin/menu-reserve.mjs'
import type { MenuReservePlace } from '../../studio-plugin/menu-reserve.mjs'

/**
 * Where the app's own buttons ([작업창], [문서 점검], [메모], print, autosave) sit
 * (DESIGN.md: "편집기 고유의 줄(한글 [문서 점검]·[메모])은 첫 줄 오른쪽에 둔다").
 *
 * - `docked`: over the right end of the editor's menu-tab row, in a slot the plugin
 *   keeps free there (studio-plugin/menu-reserve.mjs). No row of their own.
 * - `row`: a row of their own above the editor, as before. Used when the tabs and
 *   the buttons do not both fit in the menu row (a narrow window), when the user's
 *   "oldschool" skin is on, when the menu row is hidden, or when the plugin cannot
 *   be asked.
 * - `pending`: the buttons are measured and the plugin has not answered yet; they
 *   are laid out (to be measured) but not shown, and take no row.
 */
export type MenuDock =
  | { mode: 'pending' }
  | { mode: 'row' }
  | { mode: 'docked'; top: number; right: number; height: number }

type Box = Pick<DOMRect, 'top' | 'right'>

/**
 * The buttons' place in `container` for the slot `place` reports in the editor frame
 * whose box is `frame`.
 */
export function placeMenuDock(
  place: MenuReservePlace | null,
  frame: Box | null,
  container: Box | null,
): MenuDock {
  if (!place) return { mode: 'pending' }
  if (!place.docked || !frame || !container) return { mode: 'row' }
  return {
    mode: 'docked',
    top: Math.round(frame.top - container.top + place.top),
    right: Math.round(container.right - frame.right + place.right),
    height: Math.round(place.height),
  }
}

function sameDock(a: MenuDock, b: MenuDock): boolean {
  if (a.mode !== b.mode) return false
  if (a.mode !== 'docked' || b.mode !== 'docked') return true
  return a.top === b.top && a.right === b.right && a.height === b.height
}

export interface MenuDockOptions {
  /** the editor is up and its plugin can be asked */
  active: boolean
  /** asks the plugin to hold a slot this wide (the bridge's reserveMenuSpace) */
  reserve(width: number): Promise<MenuReservePlace>
  /** the editor's frame element */
  frame(): HTMLIFrameElement | null
  /** what the docked buttons are positioned in */
  container: RefObject<HTMLElement | null>
}

/**
 * Measures the buttons (`toolsRef`), keeps a slot of that width in the editor's menu
 * row and says where to put them. A new width (another language, the macro badge,
 * the print button's menu) asks again; a changed menu row comes back as the
 * plugin's MENU_RESERVE_EVENT.
 */
export function useMenuDock({ active, reserve, frame, container }: MenuDockOptions): {
  toolsRef: (element: HTMLElement | null) => void
  dock: MenuDock
} {
  const [tools, setTools] = useState<HTMLElement | null>(null)
  const [width, setWidth] = useState<number | null>(null)
  const [place, setPlace] = useState<MenuReservePlace | null>(null)
  const [failed, setFailed] = useState(false)
  const [layoutTick, setLayoutTick] = useState(0)
  const [dock, setDock] = useState<MenuDock>({ mode: 'pending' })

  // the buttons' own width (the box hugs its content in both modes)
  useLayoutEffect(() => {
    if (!tools) return
    const measure = (): void => setWidth(Math.ceil(tools.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(tools)
    return () => observer.disconnect()
  }, [tools])

  // hold a slot that wide; the last answer stands until the next one comes
  useEffect(() => {
    if (!active || width === null || width <= 0) return
    let live = true
    reserve(width).then(
      (answer) => {
        if (!live) return
        const known = !!answer && typeof answer.docked === 'boolean'
        setFailed(!known)
        if (known) setPlace(answer)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [active, width, reserve])

  // the menu row changed inside the editor (window size, skin, hidden for a show)
  useEffect(() => {
    if (!active) return
    const win = frame()?.contentWindow ?? null
    if (!win) return
    const onPlace = (event: Event): void => {
      const detail = (event as CustomEvent<MenuReservePlace>).detail
      if (detail && typeof detail.docked === 'boolean') setPlace(detail)
    }
    win.addEventListener(MENU_RESERVE_EVENT, onPlace)
    return () => win.removeEventListener(MENU_RESERVE_EVENT, onPlace)
  }, [active, frame])

  // the frame moved or resized in the window (a side pane opened): place again
  useEffect(() => {
    if (!active || typeof ResizeObserver !== 'function') return
    const element = frame()
    const box = container.current
    const observer = new ResizeObserver(() => setLayoutTick((tick) => tick + 1))
    if (element) observer.observe(element)
    if (box) observer.observe(box)
    return () => observer.disconnect()
  }, [active, frame, container])

  useLayoutEffect(() => {
    let next: MenuDock
    if (!active || failed || width === 0) next = { mode: 'row' }
    else if (width === null) next = { mode: 'pending' }
    else {
      next = placeMenuDock(
        place,
        frame()?.getBoundingClientRect() ?? null,
        container.current?.getBoundingClientRect() ?? null,
      )
    }
    setDock((previous) => (sameDock(previous, next) ? previous : next))
  }, [active, failed, width, place, layoutTick, frame, container])

  return { toolsRef: setTools, dock }
}
