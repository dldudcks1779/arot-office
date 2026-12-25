// Whether the page preview panel of wide windows is open, remembered on the device.
import type { EditorPanelOpen } from '../../../../shell/EditorShell'

export const PAGE_PANEL_KEY = 'ieum.mobile.pdf.pagePanel'

function loadPagePanelOpen(): boolean {
  try {
    return window.localStorage.getItem(PAGE_PANEL_KEY) === 'open'
  } catch {
    return false
  }
}

function savePagePanelOpen(open: boolean): void {
  try {
    window.localStorage.setItem(PAGE_PANEL_KEY, open ? 'open' : 'closed')
  } catch {
    // not remembered: closed next time
  }
}

export interface PagePanelOpen extends EditorPanelOpen {
  /** Opens it where the sheet of a narrower window was, without remembering it. */
  takeOver(): void
}

/** The state of one document's panel, as it was left last; `held` says when it must not change. */
export function createPagePanelOpen(held: () => boolean): PagePanelOpen {
  let open = loadPagePanelOpen()
  const listeners = new Set<() => void>()
  const change = (next: boolean) => {
    if (open === next) return
    open = next
    for (const listener of [...listeners]) listener()
  }
  return {
    get: () => open,
    set(next) {
      if (held()) return false
      savePagePanelOpen(next)
      change(next)
      return true
    },
    takeOver: () => change(true),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
