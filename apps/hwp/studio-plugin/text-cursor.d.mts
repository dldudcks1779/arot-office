/** Type surface for studio-plugin/text-cursor.mjs (plain JS, bundled by Vite). */

export declare const TEXT_CURSOR_STYLE_ID: string
export declare const TEXT_CURSOR_ATTRIBUTE: string
export declare const TEXT_CURSOR_CSS: string

/** Whether the page should show the I-beam: the studio has set no cursor of its own. */
export declare function wantsTextCursor(container: HTMLElement): boolean

/** Puts the style sheet in and keeps the container's mark in step; returns a stop. */
export declare function installTextCursor(doc?: Document): () => void
