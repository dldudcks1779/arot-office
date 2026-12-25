/**
 * One neutral ink for the editor's toolbar icons (DESIGN.md: "리본 아이콘은 회색
 * 선 아이콘 한 벌이다").
 *
 * rhwp-studio draws its toolbar icons from a colour sprite (yellow paste, green
 * picture, blue table, …) and paints its text icons (¶, ↵, 1., ●) in its blue
 * accent. This layer turns them all grey at runtime, the same way the dialog
 * skin is applied: a style sheet injected after the studio's own, scoped to the
 * root attribute the dialog skin sets, so the user's "oldschool" skin (which
 * turns that attribute off) keeps its original colours. Nothing in the vendored
 * studio source or the engine changes.
 *
 * The sprite is an image, so its colours cannot be swapped for a token; a
 * grayscale filter keeps each icon's shape and shading and drops the hue. Text
 * icons take the studio's secondary text token.
 */

import { DIALOG_THEME_ATTRIBUTE } from './dialog-theme.mjs'

/** The style element's id, also used to keep installation idempotent. */
export const TOOLBAR_THEME_STYLE_ID = 'ieum-toolbar-theme'

export const TOOLBAR_THEME_CSS = `
:root[${DIALOG_THEME_ATTRIBUTE}] #icon-toolbar .tb-sprite {
  filter: grayscale(1);
}

:root[${DIALOG_THEME_ATTRIBUTE}] #icon-toolbar .tb-icon-text,
:root[${DIALOG_THEME_ATTRIBUTE}] #icon-toolbar .icon-ctrl-mark::before,
:root[${DIALOG_THEME_ATTRIBUTE}] #icon-toolbar .icon-para-mark::before {
  color: var(--ui-text-secondary);
}
`

/**
 * Puts the toolbar layer into the editor document. Safe to call more than once.
 *
 * @param {Document | undefined} doc
 * @returns {boolean} whether the style sheet is in the document
 */
export function installToolbarTheme(doc = globalThis.document) {
  const root = doc?.documentElement
  if (!doc || !root) return false
  const already = doc.getElementById(TOOLBAR_THEME_STYLE_ID)
  if (!already) {
    const style = doc.createElement('style')
    style.id = TOOLBAR_THEME_STYLE_ID
    style.textContent = TOOLBAR_THEME_CSS
    ;(doc.head ?? root).appendChild(style)
  } else if (already.textContent !== TOOLBAR_THEME_CSS) {
    already.textContent = TOOLBAR_THEME_CSS
  }
  return true
}
