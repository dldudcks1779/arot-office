/** Type surface for studio-plugin/menu-reserve.mjs (plain JS, bundled by Vite). */

export declare const MENU_RESERVE_STYLE_ID: string
export declare const MENU_RESERVE_ATTRIBUTE: string
export declare const MENU_RESERVE_PROPERTY: string
export declare const MENU_RESERVE_EVENT: string
export declare const MENU_RESERVE_MIN_GAP: number
export declare const MENU_RESERVE_CSS: string

/**
 * Where the slot for the host's buttons is, in the editor frame's viewport (CSS px).
 * `right` is the distance from the frame's right edge to the slot's right edge;
 * `top` and `height` are the menu row's. When `docked` is false there is no slot and
 * the host keeps its buttons on a row of their own.
 */
export interface MenuReservePlace {
  docked: boolean
  reason: 'docked' | 'no-document' | 'no-width' | 'skin' | 'no-menu' | 'hidden' | 'narrow'
  width: number
  top: number
  height: number
  right: number
}

/** Puts the slot's style sheet into the editor document once; returns whether it is there. */
export declare function installMenuReserveStyle(doc?: Document): boolean
/** Measures the slot's place for a slot `width` wide, as the menu row is laid out now. */
export declare function measureMenuReserve(doc: Document, width: number): MenuReservePlace
/** Holds a slot (`set`) and reports every change of its place as MENU_RESERVE_EVENT. */
export declare function createMenuReserve(doc?: Document): {
  set(width: number): MenuReservePlace
  stop(): void
}
