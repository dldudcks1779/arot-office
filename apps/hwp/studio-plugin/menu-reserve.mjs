/**
 * Room at the right end of the editor's menu-tab row for the app's own buttons
 * (DESIGN.md: "편집기 고유의 줄(한글 [문서 점검]·[메모])은 첫 줄 오른쪽에 둔다").
 *
 * The app draws [작업창], [문서 점검], [메모], the print button and the
 * autosave switch outside the editor frame. Instead of a row of their own above
 * the frame, they float over the right end of rhwp's menu-tab row (`#menu-bar`).
 * This layer keeps that end free: the host tells how wide its buttons are, a
 * style sheet holds an empty slot of that width just before the editor's
 * toolbox toggle (which stays at the far right, uncovered), and the slot's place
 * is reported back so the host can put its buttons on it.
 *
 * When the menu tabs and the slot do not both fit, the slot is taken away and
 * the report says so: the host then puts its buttons back on a row of their own.
 *
 * Like the toolbar layer, the rules sit behind the root attribute the dialog
 * skin sets, so the user's "oldschool" skin keeps rhwp's own menu row; the host
 * gets "not docked" there and keeps its own row. Nothing in the vendored studio
 * source or the engine changes.
 */

import { DIALOG_THEME_ATTRIBUTE } from './dialog-theme.mjs'

/** The style element's id, also used to keep installation idempotent. */
export const MENU_RESERVE_STYLE_ID = 'ieum-menu-reserve'
/** Set on the root while the slot is held. */
export const MENU_RESERVE_ATTRIBUTE = 'data-ieum-menu-reserve'
/** The slot's width, on the root. */
export const MENU_RESERVE_PROPERTY = '--ieum-menu-reserve'
/** Sent on the editor's window, detail = the place (MenuReservePlace), when it changes. */
export const MENU_RESERVE_EVENT = 'ieum:menu-reserve'
/** The least room kept between the last menu tab and the slot. */
export const MENU_RESERVE_MIN_GAP = 8

const ON = `:root[${DIALOG_THEME_ATTRIBUTE}][${MENU_RESERVE_ATTRIBUTE}]`

export const MENU_RESERVE_CSS = `
${ON} #menu-bar::after {
  content: '';
  flex: 0 0 var(${MENU_RESERVE_PROPERTY}, 0px);
  order: 1;
  margin-inline-start: auto;
}

${ON} #menu-bar > .menu-toolbox-toggle {
  order: 2;
  margin-inline-start: 0;
}
`

/**
 * Puts the slot's style sheet into the editor document. Safe to call more than once.
 *
 * @param {Document | undefined} doc
 * @returns {boolean} whether the style sheet is in the document
 */
export function installMenuReserveStyle(doc = globalThis.document) {
  const root = doc?.documentElement
  if (!doc || !root) return false
  const already = doc.getElementById(MENU_RESERVE_STYLE_ID)
  if (!already) {
    const style = doc.createElement('style')
    style.id = MENU_RESERVE_STYLE_ID
    style.textContent = MENU_RESERVE_CSS
    ;(doc.head ?? root).appendChild(style)
  } else if (already.textContent !== MENU_RESERVE_CSS) {
    already.textContent = MENU_RESERVE_CSS
  }
  return true
}

/**
 * Where the slot is, measured in the menu row as it is laid out now.
 *
 * `free` is the room between the last menu tab and the toolbox toggle (or the
 * row's inner end): with the slot held it is the slot plus the gap in front of
 * it, without it the empty stretch the toggle's auto margin fills. Either way
 * the slot fits when that room is at least the slot and the least gap.
 *
 * @param {Document} doc
 * @param {number} width
 */
export function measureMenuReserve(doc, width) {
  const off = (reason) => ({ docked: false, reason, width, top: 0, height: 0, right: 0 })
  const root = doc?.documentElement
  if (!root) return off('no-document')
  if (!(width > 0)) return off('no-width')
  if (!root.hasAttribute(DIALOG_THEME_ATTRIBUTE)) return off('skin')
  const bar = doc.getElementById('menu-bar')
  if (!bar) return off('no-menu')
  const box = bar.getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0) return off('hidden')

  const toggle = bar.querySelector(':scope > .menu-toolbox-toggle')
  let lastRight = box.left
  for (const child of bar.children) {
    if (child === toggle) continue
    const rect = child.getBoundingClientRect()
    if (rect.width <= 0) continue
    lastRight = Math.max(lastRight, rect.right)
  }
  const toggleBox = toggle?.getBoundingClientRect()
  let end
  if (toggleBox && toggleBox.width > 0) {
    end = toggleBox.left
  } else {
    const style = doc.defaultView?.getComputedStyle(bar)
    const inset =
      (parseFloat(style?.paddingRight ?? '') || 0) +
      (parseFloat(style?.borderRightWidth ?? '') || 0)
    end = box.right - inset
  }
  const free = end - lastRight
  if (free < width + MENU_RESERVE_MIN_GAP) return off('narrow')
  const viewport = root.clientWidth || doc.defaultView?.innerWidth || box.right
  return {
    docked: true,
    reason: 'docked',
    width,
    top: box.top,
    height: box.height,
    right: Math.max(0, viewport - end),
  }
}

function samePlace(a, b) {
  return (
    !!a &&
    !!b &&
    a.docked === b.docked &&
    a.reason === b.reason &&
    a.width === b.width &&
    a.top === b.top &&
    a.height === b.height &&
    a.right === b.right
  )
}

/**
 * Keeps the slot for the host's buttons and tells where it is.
 *
 * `set(width)` holds a slot that wide (0 lets it go) and answers with its place.
 * Afterwards the menu row is watched (its size, its tabs' sizes, the skin), and
 * every change of the place is sent on the editor's window as MENU_RESERVE_EVENT.
 *
 * @param {Document} doc
 */
export function createMenuReserve(doc = globalThis.document) {
  const win = doc?.defaultView ?? globalThis
  const root = doc?.documentElement
  let width = 0
  let last = null
  let resize = null
  let skin = null
  let watchedBar = null

  const hold = (on) => {
    if (!root) return
    if (on) {
      root.style.setProperty(MENU_RESERVE_PROPERTY, `${width}px`)
      if (!root.hasAttribute(MENU_RESERVE_ATTRIBUTE)) root.setAttribute(MENU_RESERVE_ATTRIBUTE, '')
    } else {
      if (root.hasAttribute(MENU_RESERVE_ATTRIBUTE)) root.removeAttribute(MENU_RESERVE_ATTRIBUTE)
      root.style.removeProperty(MENU_RESERVE_PROPERTY)
    }
  }

  const evaluate = () => {
    const place = measureMenuReserve(doc, width)
    hold(place.docked)
    return place
  }

  const tell = (place) => {
    if (samePlace(place, last)) return
    last = place
    win?.dispatchEvent?.(new win.CustomEvent(MENU_RESERVE_EVENT, { detail: { ...place } }))
  }

  const watch = () => {
    const bar = doc?.getElementById('menu-bar') ?? null
    if (bar && bar !== watchedBar && typeof win?.ResizeObserver === 'function') {
      resize?.disconnect()
      resize = new win.ResizeObserver(() => tell(evaluate()))
      resize.observe(bar)
      // a tab renamed in another language changes the room without changing the row
      for (const child of bar.children) resize.observe(child)
      watchedBar = bar
    }
    if (!skin && root && typeof win?.MutationObserver === 'function') {
      skin = new win.MutationObserver(() => tell(evaluate()))
      skin.observe(root, { attributes: true, attributeFilter: [DIALOG_THEME_ATTRIBUTE] })
    }
  }

  return {
    set(next) {
      width = Number.isFinite(next) && next > 0 ? Math.ceil(next) : 0
      installMenuReserveStyle(doc)
      watch()
      const place = evaluate()
      last = place
      return { ...place }
    },
    stop() {
      resize?.disconnect()
      skin?.disconnect()
      resize = null
      skin = null
      watchedBar = null
      width = 0
      last = null
      hold(false)
    },
  }
}
