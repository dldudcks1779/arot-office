/**
 * The I-beam over a page, as Hancom Office shows it.
 *
 * The other editors draw their text with the browser, which turns the pointer
 * into an I-beam over text by itself. rhwp-studio paints each page into a
 * canvas, so the browser sees a picture there and keeps the arrow. The studio
 * sets the pointer only for its own hovers (a table border, an object, a link,
 * a protected cell, a placement mode, the highlighter pen) by writing
 * `#scroll-container`'s inline cursor, and clears it back to '' everywhere else.
 *
 * This layer fills that '' with Hancom's default: the I-beam over a page, the
 * arrow on the grey workspace around the pages. A rule on the page canvases
 * would hide the studio's own hovers (a child's cursor wins over its parent's),
 * so the rule only holds while the container has no cursor of its own and the
 * highlighter is off; an observer on the container keeps that mark in step.
 * Nothing in the vendored studio source or the engine changes, and the studio's
 * busy cursor (`:root.rhwp-busy *`, !important) still wins.
 */

/** The style element's id, also used to keep installation idempotent. */
export const TEXT_CURSOR_STYLE_ID = 'ieum-text-cursor'
/** Set on `#scroll-container` while the studio leaves the pointer to the default. */
export const TEXT_CURSOR_ATTRIBUTE = 'data-ieum-text-cursor'
/** The studio's class for the continuous highlighter, which has its own pen cursor. */
const HIGHLIGHT_PEN_CLASS = 'highlight-pen-mode'

export const TEXT_CURSOR_CSS = `
#scroll-container[${TEXT_CURSOR_ATTRIBUTE}] canvas.document-page-canvas {
  cursor: text;
}
`

/**
 * Whether the page should show the I-beam: the studio has set no cursor of its own.
 *
 * @param {HTMLElement} container the studio's `#scroll-container`
 */
export function wantsTextCursor(container) {
  return !container.style.cursor && !container.classList.contains(HIGHLIGHT_PEN_CLASS)
}

/**
 * Puts the style sheet into the editor document and keeps the container's mark
 * in step with the studio's cursor. Safe to call more than once.
 *
 * @param {Document | undefined} doc
 * @returns {() => void} takes the observer and the mark away (the style sheet stays)
 */
export function installTextCursor(doc = globalThis.document) {
  const root = doc?.documentElement
  if (!root || typeof doc.getElementById !== 'function') return () => {}
  const container = doc.getElementById('scroll-container')
  if (!container) return () => {}

  if (!doc.getElementById(TEXT_CURSOR_STYLE_ID)) {
    const style = doc.createElement('style')
    style.id = TEXT_CURSOR_STYLE_ID
    style.textContent = TEXT_CURSOR_CSS
    ;(doc.head ?? root).appendChild(style)
  }

  const sync = () => {
    const want = wantsTextCursor(container)
    if (want === container.hasAttribute(TEXT_CURSOR_ATTRIBUTE)) return
    if (want) container.setAttribute(TEXT_CURSOR_ATTRIBUTE, '')
    else container.removeAttribute(TEXT_CURSOR_ATTRIBUTE)
  }
  sync()
  const View = doc.defaultView
  const observer = View?.MutationObserver ? new View.MutationObserver(sync) : null
  // Only style and class: the mark itself is neither, so writing it does not call back.
  observer?.observe(container, { attributes: true, attributeFilter: ['style', 'class'] })

  return () => {
    observer?.disconnect()
    container.removeAttribute(TEXT_CURSOR_ATTRIBUTE)
  }
}
