import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createStudio, type RhwpEditor } from '@rhwp/editor'
import type { Lang } from '@genoffice/i18n'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { MobileTheme } from '@genoffice/mobile-bridge/transport'
import {
  MOBILE_STUDIO_SETTINGS_KEY,
  mobileHwpStudioUrl,
  seedMobileHwpStudioSettings,
  type MobileHwpEditorPort,
} from '@genoffice/mobile-bridge/hwp'
import { DocSkeleton, fitsWidth, useFloatingReporter, useFloatingRow } from '../ds'
import { translateMobile } from '../i18n'
import blankHwpUrl from '../../../../hwp/src/renderer/assets/blank.hwp?url'
import { registerMobileKoreanFonts } from '../assets/fonts'
import { resolveMobileTheme, useNativeSystemDark } from '../theme'
import { isPluginRead } from './hwpPluginReads'
import { createInputGate, type ClosedInput } from './inputGate'
import { attachPinchZoom, focusScrollShift, type PinchFocus } from './pinchZoom'
import { attachOwnWheelPan } from './wheelScroll'
import { useViewportLayout } from '../shell/useViewportLayout'
import { HwpPageSelection } from './HwpPageSelection'
import { PAGE_DOCUMENT_EDITED_EVENT, PAGE_MENU_EVENT } from './hwpPageSelectionModel'
import { HwpCellSelection } from './HwpCellSelection'
import type { PageSelectionLayout, PageSelectionRequest } from './hwpPageSelectionModel'
import type {
  MobileTableActionRequest,
  MobileTableActionResult,
  MobileTableState,
} from './hwpTableModel'
import {
  overStudioLink,
  readStudioPlace,
  studioLinkAt,
  studioFitZoom,
  studioPageAt,
  studioPageTops,
  type StudioFit,
  type StudioPlace,
} from './hwpStudioView'

export type HwpQuickAction =
  | 'undo'
  | 'redo'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'fontBigger'
  | 'fontSmaller'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'alignJustify'
  | 'lineSpacingWider'
  | 'lineSpacingNarrower'
  | 'bulletList'
  | 'numberedList'
  | 'insertTable'
  | 'insertImage'

/** rhwp-studio command for each mobile action. */
const HWP_ACTION_COMMANDS: Record<HwpQuickAction, string> = {
  undo: 'edit:undo',
  redo: 'edit:redo',
  bold: 'format:bold',
  italic: 'format:italic',
  underline: 'format:underline',
  strikethrough: 'format:strikethrough',
  fontBigger: 'format:font-size-increase',
  fontSmaller: 'format:font-size-decrease',
  alignLeft: 'format:align-left',
  alignCenter: 'format:align-center',
  alignRight: 'format:align-right',
  alignJustify: 'format:align-justify',
  lineSpacingWider: 'format:line-spacing-increase',
  lineSpacingNarrower: 'format:line-spacing-decrease',
  bulletList: 'format:toggle-bullet',
  numberedList: 'format:toggle-numbering',
  insertTable: 'table:create',
  insertImage: 'insert:image',
}

export interface HwpMobileEditorHandle {
  readonly getSavePort: () => MobileHwpEditorPort
  readonly runAction: (action: HwpQuickAction) => void
  readonly fitToWidth: () => void
  /** Takes the focus out of the document, so the on-screen keyboard goes down and stays down. */
  readonly hideKeyboard: () => void
  /** The edit button was pressed: editing starts where the page was tapped last. */
  readonly startEditAtTap: () => void
  /** Cancels what the page editor has open over the document (dialogs, menus). */
  readonly closeDialogs: () => void
  /** The page on screen as it lies in the document (0-based); null when it cannot be told. */
  readonly pageOnScreen: () => Promise<number | null>
  /** Scrolls to the top of a page (0-based); false when its place cannot be told. */
  readonly scrollToPage: (pageIndex: number) => Promise<boolean>
  /** The bytes of a save are about to be made: what changes from here on is not in them. */
  readonly beginSave: () => Promise<void>
  /**
   * Reports a change the page editor has not been asked about yet, also when it does not tell.
   * In view mode it waits for the question asked when editing ended; null when there is none.
   * Never rejects.
   */
  readonly settleDirty: () => Promise<void> | null
  /** Refuses input from now on, until it is released; null when a composition does not end. */
  readonly closeInput: () => Promise<ClosedInput | null>
  /** Opens input, whoever closed it. */
  readonly openInput: () => void
  /** Replaces the open document with these bytes (edits handed over from the flow view). */
  readonly loadBytes: (bytes: Uint8Array) => Promise<void>
  /**
   * Calls a method of the app's page-editor plugin (apps/hwp/studio-plugin/agent-plugin.mjs,
   * shipped in the same studio bundle), loading it on first use as the PC bridge does.
   */
  readonly callPlugin: (method: string, ...args: unknown[]) => Promise<unknown>
  /** Reads the current editable table structure state from the page editor plugin. */
  readonly readTableState: () => Promise<MobileTableState | null>
  /** Runs a mobile table structure action through the page editor plugin. */
  readonly runTableAction: (
    request: MobileTableActionRequest,
  ) => Promise<MobileTableActionResult | null>
}

export interface HwpMobileEditorProps {
  readonly fileName: string
  readonly documentBytes: Uint8Array | null
  readonly mode: DocumentMode
  readonly canEdit?: boolean
  readonly hidden?: boolean
  readonly lang: Lang
  readonly theme: MobileTheme
  readonly onDirty: () => void
  readonly onReady?: () => void
  readonly onError?: (message: string) => void
  /**
   * The frame loaded another document, so the page editor is empty: what it holds is not the
   * open document any more and nothing of it is handed out. The owner mounts a new one.
   */
  readonly onFrameLost?: () => void
  /** The page number and count the page editor shows; null while there are none. */
  readonly onPlaceChange?: (place: StudioPlace | null) => void
  /** Whether the zoom is (nearly) the one that fits the width. */
  readonly onFitChange?: (fits: boolean) => void
  /** Current table structure state when editing inside a table. */
  readonly tableState?: MobileTableState | null
  readonly tableSheetOpen?: boolean
  readonly cellSplitOpen?: boolean
  readonly onTableStateChange?: (state: MobileTableState | null) => void
  readonly onDocumentEdited?: () => void
  readonly onTableAction?: (request: MobileTableActionRequest) => void
  readonly onOpenTableSheet?: () => void
  readonly onOpenCellSplit?: () => void
  readonly onExitCellSelect?: () => void
  /** The shell's format sheet ([Aa]) is open: the block menu waits until it closes. */
  readonly formatSheetOpen?: boolean
  /** Opens the shell's format sheet from the block menu; without it the menu has no [Aa]. */
  readonly onOpenFormatSheet?: () => void
}

/** Matches `PASSWORD_FLAG` in `apps/hwp/scripts/rhwp-patches.mjs`. */
const PASSWORD_FLAG = 'passwordProtected'
const STUDIO_DIRTY_EVENT = 'ieum:dirty'
/** What the app's studio plugin sends (DIRTY_EVENT in apps/hwp/studio-plugin/agent-plugin.mjs). */
const PLUGIN_DIRTY_EVENT = 'ieum:dirty-changed'
const PLUGIN_TABLE_STATE_EVENT = 'ieum:mobile-table-state'
const PLUGIN_EDITED_EVENT = PAGE_DOCUMENT_EDITED_EVENT
const DIRTY_ANSWER_MS = 1000
/** Id of the app's studio plugin (AGENT_PLUGIN_ID in apps/hwp/studio-plugin/agent-plugin.mjs). */
const AGENT_PLUGIN_ID = 'ieum-agent'
const DIRTY_POLL_MS = 2000

const MOBILE_HIDDEN_CHROME = {
  menu: false,
  toolbar: false,
  statusbar: false,
} as const

/** Studio zoom bounds (mirrors rhwp-studio's 10%-500% range, clamped to 25%-400% for pinch). */
const STUDIO_PINCH_MIN = 0.25
const STUDIO_PINCH_MAX = 4
const STUDIO_SLIDER_MIN_PCT = 10
const STUDIO_SLIDER_MID_PCT = 100
const STUDIO_SLIDER_MAX_PCT = 500
const STUDIO_SLIDER_MAX = 1000
const STUDIO_SLIDER_MID = 500

/**
 * Maps a zoom percentage (10..500) to rhwp-studio's logarithmic `#sb-zoom-range`
 * slider value (0..1000, midpoint 500 = 100%).
 */
export function studioZoomPercentToSlider(percent: number): number {
  const clamped = Number.isFinite(percent)
    ? Math.max(STUDIO_SLIDER_MIN_PCT, Math.min(STUDIO_SLIDER_MAX_PCT, percent))
    : STUDIO_SLIDER_MID_PCT
  if (clamped === STUDIO_SLIDER_MID_PCT) return STUDIO_SLIDER_MID
  if (clamped < STUDIO_SLIDER_MID_PCT) {
    const t =
      Math.log(clamped / STUDIO_SLIDER_MIN_PCT) /
      Math.log(STUDIO_SLIDER_MID_PCT / STUDIO_SLIDER_MIN_PCT)
    return Math.round(t * STUDIO_SLIDER_MID)
  }
  const t =
    Math.log(clamped / STUDIO_SLIDER_MID_PCT) /
    Math.log(STUDIO_SLIDER_MAX_PCT / STUDIO_SLIDER_MID_PCT)
  return Math.round(STUDIO_SLIDER_MID + t * (STUDIO_SLIDER_MAX - STUDIO_SLIDER_MID))
}

/** Reads the studio's current zoom ratio synchronously from `#sb-zoom-range`. */
export function readStudioZoom(doc: Document): number {
  const slider = doc.getElementById('sb-zoom-range') as HTMLInputElement | null
  const text = slider?.getAttribute('aria-valuetext') ?? ''
  const match = /(\d+(?:\.\d+)?)%/.exec(text)
  if (match) {
    const pct = Number(match[1])
    if (Number.isFinite(pct) && pct > 0) return pct / 100
  }
  return 1
}

/** Commits a target zoom ratio into rhwp-studio (via slider input, else zoom-in/out commands). */
function applyStudioZoom(doc: Document, editor: RhwpEditor, targetZoom: number): void {
  const clamped = Math.max(STUDIO_PINCH_MIN, Math.min(STUDIO_PINCH_MAX, targetZoom))
  const slider = doc.getElementById('sb-zoom-range') as HTMLInputElement | null
  if (slider) {
    const pct = Math.round(clamped * 100)
    slider.value = String(studioZoomPercentToSlider(pct))
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  const current = readStudioZoom(doc)
  const diff = clamped - current
  if (Math.abs(diff) < 0.05) return
  const cmd = diff > 0 ? 'view:zoom-in' : 'view:zoom-out'
  void editor.commands.execute(cmd).catch(() => {})
}

/**
 * Strips desktop centimeter rulers inside the same-origin rhwp-studio iframe on
 * narrow phone viewports so the Hangul page uses the full width cleanly, and
 * disables browser-level page zoom inside the iframe so our pinch handler owns zoom.
 */
function applyMobileStudioCanvasStyle(editor: RhwpEditor): void {
  try {
    const doc = editor.element?.contentDocument
    if (!doc?.head) return
    const viewportMeta = doc.querySelector('meta[name="viewport"]')
    const lockedViewport =
      'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no'
    if (viewportMeta) {
      viewportMeta.setAttribute('content', lockedViewport)
    } else {
      const meta = doc.createElement('meta')
      meta.name = 'viewport'
      meta.content = lockedViewport
      doc.head.appendChild(meta)
    }
    const existing = doc.getElementById('ieum-mobile-studio-style')
    if (existing) return
    const style = doc.createElement('style')
    style.id = 'ieum-mobile-studio-style'
    style.textContent = `
      html,
      body,
      #scroll-container {
        touch-action: pan-x pan-y;
      }
      #scroll-container {
        -webkit-touch-callout: none;
        -webkit-user-select: none;
        user-select: none;
        /* room after the last page for the floating row; display only */
        box-sizing: border-box;
        padding-bottom: var(--ieum-floating-reserved, 0px);
      }
      /* Hide rhwp-studio's text caret and IME composition caret in view and read-only modes. */
      :root[data-ieum-readonly="true"] .caret,
      :root[data-ieum-readonly="true"] .caret-composition {
        display: none !important;
        visibility: hidden !important;
      }
      /* compact and medium window classes (< 840px, see useViewportLayout) */
      @media (max-width: 839px) {
        #ruler-corner,
        #h-ruler,
        #v-ruler {
          display: none !important;
        }
        #editor-area {
          grid-template-columns: 0 1fr !important;
          grid-template-rows: 0 1fr !important;
        }
        #scroll-container {
          grid-column: 1 / -1 !important;
          grid-row: 1 / -1 !important;
        }
      }
    `
    doc.head.appendChild(style)
  } catch {
    // Ignore cross-origin restrictions in non-same-origin test harnesses.
  }
}

/** Scrolls the studio view after a centered zoom by `ratio` so `focus` shows what it did before. */
function keepStudioFocus(surface: HTMLElement, ratio: number, focus: PinchFocus): void {
  if (!Number.isFinite(ratio) || Math.abs(ratio - 1) < 0.001) return
  const box = surface.getBoundingClientRect()
  surface.scrollLeft += focusScrollShift(ratio, focus.x, box.left + surface.clientWidth / 2)
  surface.scrollTop += focusScrollShift(ratio, focus.y, box.top + surface.clientHeight / 2)
}

/** Attaches document-only two-finger pinch-zoom to the same-origin rhwp-studio iframe. */
function attachStudioPinchZoom(
  editor: RhwpEditor,
  onGesture: (zooming: boolean) => void,
): (() => void) | null {
  try {
    const doc = editor.element?.contentDocument
    if (!doc) return null
    const content = doc.getElementById('scroll-content')
    const surface = doc.getElementById('scroll-container')
    // The finger midpoint in scroll-content's own coordinates, so the preview grows from it.
    let origin = ''
    return attachPinchZoom(doc, {
      getScale: () => readStudioZoom(doc),
      min: STUDIO_PINCH_MIN,
      max: STUDIO_PINCH_MAX,
      onPreview: (_scale, ratio) => {
        if (!content) return
        if (Math.abs(ratio - 1) < 0.005) {
          content.style.transform = ''
          content.style.transformOrigin = ''
        } else {
          content.style.transformOrigin = origin || 'top left'
          content.style.transform = `scale(${ratio})`
        }
      },
      onCommit: (nextScale, focus) => {
        if (content) {
          content.style.transform = ''
          content.style.transformOrigin = ''
        }
        const before = readStudioZoom(doc)
        applyStudioZoom(doc, editor, nextScale)
        // rhwp-studio keeps the middle of the view still when the zoom changes; move the
        // view so the part that was between the fingers stays there instead.
        if (surface) keepStudioFocus(surface, readStudioZoom(doc) / before, focus)
      },
      onGestureStart: (focus) => {
        if (content) {
          const box = content.getBoundingClientRect()
          origin = `${focus.x - box.left}px ${focus.y - box.top}px`
        }
        onGesture(true)
      },
      onGestureEnd: () => onGesture(false),
    })
  } catch {
    return null
  }
}

/** Calls `.blur()` across iframe realms without relying on parent `instanceof HTMLElement`. */
function blurElement(node: unknown): void {
  if (node && typeof node === 'object' && 'blur' in node && typeof node.blur === 'function') {
    ;(node as { blur: () => void }).blur()
  }
}

/** Label rhwp-studio puts on its hidden editor input (textarea on Android/PC, contenteditable div on iOS). */
const STUDIO_INPUT_ARIA_LABEL = '문서 편집 입력'

function findStudioInput(doc: Document): HTMLElement | null {
  return (
    doc.querySelector<HTMLElement>(`[aria-label="${STUDIO_INPUT_ARIA_LABEL}"]`) ??
    doc.querySelector<HTMLElement>(
      'main > textarea, main > [contenteditable="true"], body > textarea, body > [contenteditable="true"]',
    )
  )
}

/**
 * Delivers plain text to rhwp-studio's paste listener on its hidden editor input.
 * Returns true when the editor accepted and handled the paste event.
 */
export function dispatchStudioPaste(doc: Document, text: string): boolean {
  if (!text) return false
  const input = findStudioInput(doc)
  const view = doc.defaultView
  if (!input || !view) return false
  let event: Event
  if (view.DataTransfer && view.ClipboardEvent) {
    const data = new view.DataTransfer()
    data.setData('text/plain', text)
    event = new view.ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    })
  } else {
    event = new view.Event('paste', { bubbles: true, cancelable: true })
  }
  if ((event as ClipboardEvent).clipboardData?.getData?.('text/plain') !== text) {
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) => (type === 'text/plain' ? text : ''),
        types: ['text/plain'],
        items: [],
      },
      configurable: true,
    })
  }
  input.dispatchEvent(event)
  return event.defaultPrevented
}

/** Locks or unlocks text-input elements inside the same-origin rhwp-studio iframe. */
function syncStudioEditLock(editor: RhwpEditor, interactive: boolean): void {
  try {
    const iframe = editor.element
    const doc = iframe?.contentDocument
    if (!doc) return
    if (interactive) {
      doc.documentElement.removeAttribute('data-ieum-readonly')
    } else {
      doc.documentElement.setAttribute('data-ieum-readonly', 'true')
    }
    const fields = doc.querySelectorAll('textarea, input:not([type="range"]), [contenteditable]')
    for (const node of fields) {
      const tag = node.tagName
      if (tag === 'TEXTAREA' || tag === 'INPUT') {
        const field = node as HTMLTextAreaElement | HTMLInputElement
        field.readOnly = !interactive
        field.inputMode = interactive ? '' : 'none'
        field.tabIndex = interactive ? 0 : -1
      } else {
        const el = node as HTMLElement
        if (!interactive) {
          if (!el.hasAttribute('data-ieum-ce')) {
            el.setAttribute('data-ieum-ce', el.getAttribute('contenteditable') ?? 'true')
          }
          el.setAttribute('contenteditable', 'false')
          el.tabIndex = -1
        } else if (el.hasAttribute('data-ieum-ce')) {
          el.setAttribute('contenteditable', el.getAttribute('data-ieum-ce') ?? 'true')
          el.removeAttribute('data-ieum-ce')
          el.tabIndex = 0
        }
      }
    }
    if (!interactive) {
      blurElement(doc.activeElement)
      if (typeof document !== 'undefined' && document.activeElement === iframe) {
        blurElement(iframe)
      }
    }
  } catch {
    // Ignore cross-origin restrictions in non-same-origin test harnesses.
  }
}

const KEY_SCROLL_PX = 40
/** Part of the view a page key moves by. */
const KEY_PAGE = 0.9

/** Moves the page as the arrow and page keys move any page; false for other keys. */
function scrollByKey(doc: Document, event: KeyboardEvent): boolean {
  const { key } = event
  const surface = doc.getElementById('scroll-container')
  if (!surface || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
  const page = Math.round(surface.clientHeight * KEY_PAGE)
  if (key === 'ArrowDown') surface.scrollTop += KEY_SCROLL_PX
  else if (key === 'ArrowUp') surface.scrollTop -= KEY_SCROLL_PX
  else if (key === 'ArrowRight') surface.scrollLeft += KEY_SCROLL_PX
  else if (key === 'ArrowLeft') surface.scrollLeft -= KEY_SCROLL_PX
  else if (key === 'PageDown') surface.scrollTop += page
  else if (key === 'PageUp') surface.scrollTop -= page
  else if (key === 'Home') surface.scrollTop = 0
  else if (key === 'End') surface.scrollTop = surface.scrollHeight
  else return false
  return true
}

interface StudioView {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly zoom: number
}
type StudioTap = StudioView & { readonly x: number; readonly y: number }

/** How the pages lie in the view now. */
function studioView(doc: Document, surface: HTMLElement): StudioView {
  const { scrollTop: top, scrollLeft: left, clientWidth: width } = surface
  return { top, left, width, zoom: readStudioZoom(doc) }
}

/** A press that moved farther than this follows no link (the studio's own distance). */
const LINK_PRESS_PX = 3

/**
 * Keeps the studio's PC right-click menu (cut, copy, paste, shape copy, char shape ...) from ever
 * opening on mobile: a held finger or pen and a mouse's right button alike, in view and edit
 * mode, while cells or objects are selected, in headers and footers, and before the app's text
 * selection is attached to the page. It lives as long as the frame's document, apart from the
 * text selection, whose own handler turns the same request into a selection. Only a text field
 * outside the page (a studio dialog) keeps the system's menu while editing; the view-mode guard
 * still blocks that one.
 */
function attachStudioMenuBlock(editor: RhwpEditor): (() => void) | null {
  try {
    const doc = editor.element?.contentDocument
    const view = doc?.defaultView
    if (!doc || !view) return null
    const block = (event: Event) => {
      const target = event.target as Element | null
      const page = target?.closest?.('#scroll-container') ?? null
      if (!page && target?.closest?.('input, textarea, [contenteditable="true"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      // the page's text selection listens below the window, on the page itself
      page?.dispatchEvent(new Event(PAGE_MENU_EVENT))
    }
    view.addEventListener('contextmenu', block, true)
    return () => view.removeEventListener('contextmenu', block, true)
  } catch {
    return null
  }
}

/**
 * Blocks focus, virtual keyboard activation, and everything that changes the document inside
 * the same-origin rhwp-studio iframe whenever the mobile view is read-only, in view mode, or
 * hidden under the flow reading view. Presses never reach the studio: they set form fields,
 * start table, object and ruler drags and reorder shapes. Scrolling, pinch-zoom, the app's
 * long-press selection (pointer events) and links stay.
 */
function attachStudioReadOnlyGuard(
  editor: RhwpEditor,
  isInteractive: () => boolean,
  /** The page was tapped while it is only viewed; null: pressed in another way. */
  onTap: (at: { x: number; y: number } | null) => void,
): (() => void) | null {
  try {
    const doc = editor.element?.contentDocument
    if (!doc) return null

    const blockFocus = (event: Event) => {
      if (isInteractive()) return
      syncStudioEditLock(editor, false)
      blurElement(event.target)
      blurElement(editor.element)
    }

    const blockInput = (event: Event) => {
      if (isInteractive()) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }

    // The studio sees no key (it moves the caret and edits with them); the keys that move in a
    // page scroll it here, and Tab goes on to the next control.
    const blockKey = (event: KeyboardEvent) => {
      if (isInteractive()) return
      event.stopImmediatePropagation()
      const plain = !event.ctrlKey && !event.altKey && !event.metaKey
      if (event.key === 'Tab' && plain) return
      event.preventDefault()
      scrollByKey(doc, event)
    }

    const inputEvents = [
      'beforeinput',
      'keypress',
      'compositionstart',
      'paste',
      'cut',
      // a double click only starts edits in the studio (it may even create a header)
      'dblclick',
      'contextmenu',
      'dragenter',
      'dragover',
      'drop',
    ] as const

    let press: { x: number; y: number; link: boolean } | null = null
    let replaying = false
    // No preventDefault: the press still works the scroll bar.
    const blockPress = (event: MouseEvent) => {
      if (replaying) return
      press = null
      if (isInteractive()) return
      event.stopImmediatePropagation()
      const { target, clientX: x, clientY: y } = event
      if (event.button === 0 && target) press = { x, y, link: studioLinkAt(doc, target, x, y) }
    }
    // The studio follows a link on the release of a press it saw, so it sees the press of a
    // link only now, with nothing left to drag.
    const onRelease = (event: MouseEvent) => {
      const began = press
      press = null
      const { target, clientX, clientY } = event
      if (isInteractive()) return
      onTap(null)
      if (!began || !target) return
      if (Math.hypot(clientX - began.x, clientY - began.y) > LINK_PRESS_PX) return
      if (!began.link) {
        const page = (target as Element).closest?.('#scroll-content')
        if (page) onTap({ x: clientX, y: clientY })
        return
      }
      if (!studioLinkAt(doc, target, clientX, clientY)) return
      replaying = true
      try {
        target.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX, clientY }),
        )
      } finally {
        replaying = false
      }
    }
    // the rulers drag indents with pointer events
    const blockPointer = (event: Event) => {
      if (isInteractive()) return
      if (doc.getElementById('scroll-container')?.contains(event.target as Node | null)) return
      event.stopImmediatePropagation()
    }

    // On the window: ahead of what the studio itself listens for on its document.
    const view = doc.defaultView ?? window
    doc.addEventListener('focusin', blockFocus, true)
    for (const name of inputEvents) view.addEventListener(name, blockInput, true)
    view.addEventListener('keydown', blockKey, true)
    view.addEventListener('mousedown', blockPress, true)
    view.addEventListener('mouseup', onRelease, true)
    view.addEventListener('pointerdown', blockPointer, true)

    let observer: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined' && doc.body) {
      observer = new MutationObserver(() => {
        if (!isInteractive()) syncStudioEditLock(editor, false)
      })
      observer.observe(doc.body, { childList: true, subtree: true })
    }

    syncStudioEditLock(editor, isInteractive())

    return () => {
      observer?.disconnect()
      doc.removeEventListener('focusin', blockFocus, true)
      for (const name of inputEvents) view.removeEventListener(name, blockInput, true)
      view.removeEventListener('keydown', blockKey, true)
      view.removeEventListener('mousedown', blockPress, true)
      view.removeEventListener('mouseup', onRelease, true)
      view.removeEventListener('pointerdown', blockPointer, true)
    }
  } catch {
    return null
  }
}

const NOT_READY = 'HWP editor is not ready.'

/** One document on its way into a page editor. */
interface DocumentLoad {
  /** Settles when the document is in the page editor. */
  readonly ready: Promise<RhwpEditor>
  readonly resolve: (editor: RhwpEditor) => void
  readonly reject: (error: Error) => void
  /** The frame's document the page editor runs in. */
  frame: Document | null
  /** The frame loaded another document. */
  lost: boolean
  /** Rejects when no answer about this document can come any more. */
  readonly gone: Promise<never>
}

function createDocumentLoad(): DocumentLoad {
  let resolve: DocumentLoad['resolve'] = () => {}
  let reject: DocumentLoad['reject'] = () => {}
  const ready = new Promise<RhwpEditor>((done, fail) => {
    resolve = done
    reject = fail
  })
  let leave: DocumentLoad['reject'] = () => {}
  const gone = new Promise<never>((_done, fail) => {
    leave = fail
  })
  ready.catch(() => {})
  gone.catch(() => {})
  return {
    ready,
    resolve,
    reject: (error) => {
      reject(error)
      leave(error)
    },
    frame: null,
    lost: false,
    gone,
  }
}

/** What makes a caret that is still on its way to the last tap out of date. */
const CARET_STOPS = ['pointerdown', 'mousedown', 'keydown', 'beforeinput', 'compositionstart']

/** Dialogs, then what floats: the studio's own names. The button of a dialog cancels it. */
const STUDIO_LAYERS = [
  '.modal-overlay',
  '.compare-inspector-window',
  '.compare-dialog',
  '.find-dialog',
  '.cp-overlay',
  '.context-menu',
]

/** Cancels every dialog and menu of the studio, the topmost first. Never confirms one. */
function closeStudioDialogs(editor: RhwpEditor | null): void {
  try {
    const doc = editor?.element?.contentDocument
    if (!doc) return
    for (const layer of STUDIO_LAYERS) {
      for (;;) {
        const open = doc.querySelectorAll(layer)
        const top = open[open.length - 1]
        if (!top) break
        const close = top.querySelector<HTMLElement>('.dialog-close')
        if (close) close.click()
        else {
          const escape = { key: 'Escape', bubbles: true, cancelable: true }
          top.dispatchEvent(new KeyboardEvent('keydown', escape))
        }
        // it stays: leave it, the view mode guard keeps its presses away
        if (doc.querySelectorAll(layer).length >= open.length) break
      }
    }
  } catch {
    // Ignore cross-origin restrictions in non-same-origin test harnesses.
  }
}

function releaseStudioFrame(editor: RhwpEditor | null): void {
  const iframe = editor?.element
  if (!iframe) return
  try {
    const doc = iframe.contentDocument
    if (doc) {
      // Shrink Canvas2D backing stores before detaching so GPU/bitmap memory frees immediately.
      for (const canvas of doc.querySelectorAll('canvas')) {
        canvas.width = 0
        canvas.height = 0
      }
    }
  } catch {
    // Ignore cross-origin or already-detached frame access errors.
  }
  try {
    // Navigating to about:blank forces WebKit/Blink to tear down the WASM realm on remove.
    if (iframe.getAttribute('src') !== 'about:blank') {
      iframe.src = 'about:blank'
    }
  } catch {
    // Ignore navigation errors during rapid unmount.
  }
}

export const HwpMobileEditor = forwardRef<HwpMobileEditorHandle, HwpMobileEditorProps>(
  function HwpMobileEditor(
    {
      fileName,
      documentBytes,
      mode,
      canEdit = true,
      hidden = false,
      lang,
      theme,
      onDirty,
      onReady,
      onError,
      onFrameLost,
      onPlaceChange,
      onFitChange,
      tableState = null,
      tableSheetOpen = false,
      cellSplitOpen = false,
      onTableStateChange,
      onDocumentEdited,
      onTableAction,
      onOpenTableSheet,
      onOpenCellSplit,
      onExitCellSelect,
      formatSheetOpen = false,
      onOpenFormatSheet,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const [inputGate] = useState(createInputGate)
    const editorRef = useRef<RhwpEditor | null>(null)
    const pluginLoadedRef = useRef<{ editor: RhwpEditor; ready: Promise<unknown> } | null>(null)
    const [loading, setLoading] = useState(true)
    const [selectionFrame, setSelectionFrame] = useState<HTMLIFrameElement | null>(null)
    /** Changes when the frame loaded another document; what listens in it starts again. */
    const [frameLoad, setFrameLoad] = useState(0)

    const floating = useFloatingReporter()
    // not a reason to load the document anew
    const floatingRef = useRef(floating)
    floatingRef.current = floating
    const { reservedPx } = useFloatingRow()
    const fitRef = useRef<StudioFit | null>(null)
    const publishFitRef = useRef<() => void>(() => {})

    /** Remembers the zoom right after a fit to the width. */
    const noteFit = useCallback(() => {
      const doc = editorRef.current?.element?.contentDocument
      const surface = doc?.getElementById('scroll-container')
      fitRef.current =
        doc && surface ? { zoom: readStudioZoom(doc), width: surface.clientWidth } : null
      publishFitRef.current()
    }, [])
    const hideKeyboard = useCallback(() => {
      blurElement(editorRef.current?.element?.contentDocument?.activeElement)
    }, [])
    const fitToWidth = useCallback(() => {
      floating.programScroll()
      void editorRef.current?.commands
        .execute('view:zoom-fit-width')
        .then(noteFit)
        .catch(() => {})
    }, [floating, noteFit])

    const loadRef = useRef<DocumentLoad | null>(null)
    const onFrameLostRef = useRef(onFrameLost)
    onFrameLostRef.current = onFrameLost
    const loseFrame = useCallback(
      (load: DocumentLoad) => {
        if (load.lost) return
        load.lost = true
        load.reject(new Error(NOT_READY))
        // what was closed is not there any more
        inputGate.open()
        if (loadRef.current === load) onFrameLostRef.current?.()
      },
      [inputGate],
    )
    /**
     * Asks the page editor once the document is in it, and hands out only an answer about that
     * document: before, and after its frame loaded anew, the page editor holds an empty one.
     */
    const askEditor = useCallback(
      async <T,>(ask: (ed: RhwpEditor) => Promise<T>): Promise<T> => {
        const load = loadRef.current
        if (!load) throw new Error(NOT_READY)
        const ed = await load.ready
        const check = () => {
          if (loadRef.current !== load) throw new Error(NOT_READY)
          if (ed.element?.contentDocument !== load.frame) loseFrame(load)
          if (load.lost) throw new Error(NOT_READY)
        }
        check()
        // a frame that is gone never answers
        const answer = await Promise.race([ask(ed), load.gone])
        check()
        return answer
      },
      [loseFrame],
    )

    const callPlugin = useCallback(
      (method: string, ...args: unknown[]) =>
        askEditor(async (ed) => {
          if (method === 'reveal') floating.programScroll()
          if (pluginLoadedRef.current?.editor !== ed) {
            const entry = { editor: ed, ready: ed.plugins.load(AGENT_PLUGIN_ID) }
            pluginLoadedRef.current = entry
            entry.ready.catch(() => {
              if (pluginLoadedRef.current === entry) pluginLoadedRef.current = null
            })
          }
          await pluginLoadedRef.current.ready
          // also when its input was closed meanwhile: what it changed would not be in the bytes
          if (inputGate.isClosed() && !isPluginRead(method)) throw new Error(NOT_READY)
          return ed.plugins.invoke(AGENT_PLUGIN_ID, method, args)
        }),
      [askEditor, floating, inputGate],
    )
    /** Where the page was tapped last in view mode, as the page was then. */
    const tapRef = useRef<StudioTap | null>(null)
    const startAtTapRef = useRef(false)
    const selectionCommand = useCallback(
      (request: PageSelectionRequest) => {
        if (request.action === 'begin') tapRef.current = null
        return callPlugin('mobileTextSelection', request)
      },
      [callPlugin],
    )
    const noteTap = useCallback((at: { x: number; y: number } | null) => {
      const doc = editorRef.current?.element?.contentDocument
      const surface = doc?.getElementById('scroll-container')
      const tap = at && doc && surface ? { ...at, ...studioView(doc, surface) } : null
      tapRef.current = tap
      if (!tap || !surface) return
      // Over an object or a table border the page editor shows so a frame later.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (surface.style.cursor !== '' && tapRef.current === tap) tapRef.current = null
        }),
      )
    }, [])
    /**
     * Puts the caret where the page was tapped, without a press (which may set a field or pick
     * an object): the word there is selected as by a long press, and let go at the character.
     */
    const caretToTap = useCallback(
      async (tap: StudioTap, stopped: () => boolean) => {
        const doc = editorRef.current?.element?.contentDocument
        const surface = doc?.getElementById('scroll-container')
        if (!doc || !surface) return
        const now = studioView(doc, surface)
        const { x } = tap
        const y = tap.y + tap.top - now.top
        if (now.zoom !== tap.zoom || now.left !== tap.left) return
        if (y < 0 || y > surface.getBoundingClientRect().top + surface.clientHeight) return
        const ask = (request: PageSelectionRequest) =>
          callPlugin('mobileTextSelection', request) as Promise<PageSelectionLayout | null>
        if (stopped()) return
        const word = await ask({ action: 'begin', x, y })
        if (!word || stopped()) return
        const onLine = y >= word.start.top - 2 && y <= word.end.bottom + 2
        const moved = onLine && !stopped() && (await ask({ action: 'move', edge: 'end', x, y }))
        // Nothing moves when the character is the first or past the last one.
        const first =
          moved &&
          !stopped() &&
          moved.end.x === word.end.x &&
          Math.abs(x - word.start.x) < Math.abs(x - word.end.x)
        const picked = first
          ? ((await callPlugin('selection')) as {
              segments?: ReadonlyArray<{
                sec: number
                para: number
                path?: unknown
                offset: number
              }>
            } | null)
          : null
        // whatever was done meanwhile has a selection of its own
        if (stopped()) return
        await ask({ action: 'clear' })
        const at = picked?.segments?.[0]
        if (!at || stopped()) return
        const { sec, para, path, offset } = at
        await callPlugin('reveal', { sec, para, ...(path ? { path } : {}), offset, length: 0 })
      },
      [callPlugin],
    )

    // Keep callback props in refs so parent re-renders never tear down and reload rhwp-studio.
    const onDirtyRef = useRef(onDirty)
    onDirtyRef.current = onDirty
    const onReadyRef = useRef(onReady)
    onReadyRef.current = onReady
    const onErrorRef = useRef(onError)
    onErrorRef.current = onError
    const onPlaceChangeRef = useRef(onPlaceChange)
    onPlaceChangeRef.current = onPlaceChange
    const onFitChangeRef = useRef(onFitChange)
    onFitChangeRef.current = onFitChange
    const onTableStateChangeRef = useRef(onTableStateChange)
    onTableStateChangeRef.current = onTableStateChange
    const onDocumentEditedRef = useRef(onDocumentEdited)
    onDocumentEditedRef.current = onDocumentEdited
    const onTableActionRef = useRef(onTableAction)
    onTableActionRef.current = onTableAction
    const latestTableStateRef = useRef<MobileTableState | null>(null)
    const modeRef = useRef(mode)
    modeRef.current = mode
    const { isTablet } = useViewportLayout()
    const wideRef = useRef(isTablet)
    wideRef.current = isTablet
    // Loading anew would drop what was typed: another language is taken with the next document.
    const langRef = useRef(lang)
    langRef.current = lang
    const fileNameRef = useRef(fileName)
    fileNameRef.current = fileName
    /** A change was reported that no save has taken since. */
    const reportedRef = useRef(false)
    /** Counts the times the page editor was told to start afresh: older answers are void. */
    const cleanRef = useRef(0)
    /** The document is in the page editor: there can be changes. */
    const loadedRef = useRef(false)
    const reportDirty = useCallback(() => {
      if (reportedRef.current) return
      reportedRef.current = true
      onDirtyRef.current()
    }, [])
    /** Reports a change; false when the answer does not count any more (a save began meanwhile). */
    const askDirty = useCallback(async (): Promise<boolean> => {
      const ed = editorRef.current
      const load = loadRef.current
      if (!ed || !loadedRef.current || !load || load.lost) return true
      const clean = cleanRef.current
      const ctx = (await ed.commands.context()) as Record<string, unknown>
      if (loadRef.current !== load || load.lost) return true
      if (cleanRef.current !== clean) return false
      if (ctx.isDirty === true || ctx.modified === true) reportDirty()
      return true
    }, [reportDirty])
    const checkDirty = useCallback(async () => {
      const ed = editorRef.current
      if (!ed || reportedRef.current) return
      let timer: ReturnType<typeof setTimeout> | undefined
      const asked = (async () => (await askDirty()) || (await askDirty()))()
      const known = await Promise.race([
        asked.catch(() => false),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), DIRTY_ANSWER_MS)
        }),
      ])
      clearTimeout(timer)
      // not known is taken for changed: a save too many loses nothing
      if (!known && editorRef.current === ed) reportDirty()
    }, [askDirty, reportDirty])
    /** The page editor keeps no change as unsaved from now on; whether it did until now. */
    const startClean = useCallback(
      async (savedName?: string): Promise<boolean> => {
        const answer = (await askEditor((ed) => ed.notifySaved(savedName))) as
          { wasDirty?: boolean } | undefined
        cleanRef.current += 1
        reportedRef.current = false
        return answer?.wasDirty === true
      },
      [askEditor],
    )

    const interactiveEdit = mode === 'edit' && canEdit && !hidden
    const interactiveEditRef = useRef(interactiveEdit)
    interactiveEditRef.current = interactiveEdit
    /** Runs a mobile action's page-editor command; resolves whether it ran. */
    const runQuickAction = useCallback(
      (action: HwpQuickAction): Promise<boolean> => {
        const ed = editorRef.current
        if (!ed || !interactiveEditRef.current || loadRef.current?.lost || inputGate.isClosed()) {
          return Promise.resolve(false)
        }
        onDocumentEditedRef.current?.()
        return ed.commands.execute(HWP_ACTION_COMMANDS[action]).then(
          () => {
            onDirtyRef.current()
            return true
          },
          () => false,
        )
      },
      [inputGate],
    )
    const pasteAtCaret = useCallback(
      async (text: string): Promise<boolean> => {
        const ed = editorRef.current
        if (
          !text ||
          !ed ||
          !interactiveEditRef.current ||
          loadRef.current?.lost ||
          inputGate.isClosed()
        ) {
          return false
        }
        const doc = ed.element?.contentDocument
        if (!doc) return false
        return dispatchStudioPaste(doc, text)
      },
      [inputGate],
    )

    /** The question asked when editing ended, until it is answered. */
    const leftDirtyRef = useRef<Promise<void> | null>(null)
    // At once, not after the paint: the next Back is not to come first.
    useLayoutEffect(() => {
      if (!interactiveEdit) return
      return () => {
        // it is not asked any more: what was typed last may not be known
        const asked = checkDirty()
        leftDirtyRef.current = asked
        void asked.then(() => {
          if (leftDirtyRef.current === asked) leftDirtyRef.current = null
        })
      }
    }, [interactiveEdit, checkDirty])
    const settleDirty = useCallback(
      () => (interactiveEditRef.current ? checkDirty() : leftDirtyRef.current),
      [checkDirty],
    )

    const nativeSystemDark = useNativeSystemDark()
    const effectiveTheme = resolveMobileTheme(theme, nativeSystemDark)
    const effectiveThemeRef = useRef(effectiveTheme)
    effectiveThemeRef.current = effectiveTheme

    useEffect(() => {
      if (typeof localStorage !== 'undefined') {
        const current = localStorage.getItem(MOBILE_STUDIO_SETTINGS_KEY)
        localStorage.setItem(
          MOBILE_STUDIO_SETTINGS_KEY,
          seedMobileHwpStudioSettings(current, effectiveTheme),
        )
      }
      const ed = editorRef.current
      if (ed) {
        void ed.commands.execute(`view:theme-${effectiveTheme}`).catch(() => {})
      }
    }, [effectiveTheme])

    useEffect(() => {
      if (editorRef.current) {
        if (!interactiveEdit) closeStudioDialogs(editorRef.current)
        syncStudioEditLock(editorRef.current, interactiveEdit)
      }
    }, [interactiveEdit])

    useEffect(() => {
      let cancelled = false
      let dirtyPoll: ReturnType<typeof setInterval> | null = null
      let frameWindow: Window | null = null
      let disposePinch: (() => void) | null = null
      let disposeReadOnlyGuard: (() => void) | null = null
      let disposeMenuBlock: (() => void) | null = null
      let boundDoc: Document | null = null
      let loadedFrame: HTMLIFrameElement | null = null
      let detachGate: (() => void) | null = null
      inputGate.open()
      reportedRef.current = false
      loadedRef.current = false
      cleanRef.current += 1
      const container = containerRef.current
      if (!container) return
      setLoading(true)
      setSelectionFrame(null)
      latestTableStateRef.current = null
      fitRef.current = null
      const load = createDocumentLoad()
      loadRef.current = load

      const onFrameDirty = (event: Event) => {
        if (!interactiveEditRef.current || load.lost) return
        if ((event as CustomEvent<unknown>).detail === true) {
          reportDirty()
          onDocumentEditedRef.current?.()
        }
      }
      const onFrameEdited = () => {
        if (!interactiveEditRef.current || load.lost) return
        onDocumentEditedRef.current?.()
      }
      const onFrameTableState = (event: Event) => {
        if (load.lost) return
        const detail = ((event as CustomEvent<unknown>).detail as MobileTableState | null) ?? null
        latestTableStateRef.current = detail
        if (!interactiveEditRef.current) return
        onTableStateChangeRef.current?.(detail)
      }

      /** What the app puts into the frame's document, in place of what it put into an older one. */
      const bindFrame = (editor: RhwpEditor) => {
        disposeReadOnlyGuard?.()
        disposeMenuBlock?.()
        disposePinch?.()
        boundDoc = editor.element?.contentDocument ?? null
        load.frame ??= boundDoc
        detachGate?.()
        const gated = editor.element?.contentWindow
        detachGate = gated ? inputGate.attach(gated) : null
        applyMobileStudioCanvasStyle(editor)
        disposePinch = attachStudioPinchZoom(editor, (on) => floatingRef.current.zooming(on))
        // ahead of the read-only guard, which stops a menu request in view mode
        disposeMenuBlock = attachStudioMenuBlock(editor)
        disposeReadOnlyGuard = attachStudioReadOnlyGuard(
          editor,
          () => interactiveEditRef.current,
          noteTap,
        )
        tapRef.current = null
      }
      const listenDirty = (editor: RhwpEditor) => {
        frameWindow?.removeEventListener(STUDIO_DIRTY_EVENT, onFrameDirty)
        frameWindow?.removeEventListener(PLUGIN_DIRTY_EVENT, onFrameDirty)
        frameWindow?.removeEventListener(PLUGIN_EDITED_EVENT, onFrameEdited)
        frameWindow?.removeEventListener(PLUGIN_TABLE_STATE_EVENT, onFrameTableState)
        frameWindow = editor.element?.contentWindow ?? null
        frameWindow?.addEventListener(STUDIO_DIRTY_EVENT, onFrameDirty)
        frameWindow?.addEventListener(PLUGIN_DIRTY_EVENT, onFrameDirty)
        frameWindow?.addEventListener(PLUGIN_EDITED_EVENT, onFrameEdited)
        frameWindow?.addEventListener(PLUGIN_TABLE_STATE_EVENT, onFrameTableState)
      }
      const onFrameLoad = () => {
        const editor = editorRef.current
        const doc = editor?.element?.contentDocument
        if (!editor || doc === boundDoc) return
        loseFrame(load)
        if (!doc) return
        const listening = frameWindow !== null
        bindFrame(editor)
        if (listening) listenDirty(editor)
        fitRef.current = null
        setFrameLoad((load) => load + 1)
      }

      void (async () => {
        try {
          // Force Canvas2D renderer (no canvaskit-wasm) and disable studio draft autosave.
          if (typeof localStorage !== 'undefined') {
            const current = localStorage.getItem(MOBILE_STUDIO_SETTINGS_KEY)
            localStorage.setItem(
              MOBILE_STUDIO_SETTINGS_KEY,
              seedMobileHwpStudioSettings(current, effectiveThemeRef.current),
            )
          }
          await registerMobileKoreanFonts()
          if (cancelled) return

          const studioUrl = mobileHwpStudioUrl(langRef.current)
          const editor = await createStudio(container, {
            studioUrl,
            renderer: 'canvas2d',
            chrome: MOBILE_HIDDEN_CHROME,
          })
          if (cancelled) {
            editor.destroy()
            return
          }
          editorRef.current = editor

          // Hide desktop menu/toolbar/statusbar chrome and phone centimeter rulers.
          await editor.chrome.set(MOBILE_HIDDEN_CHROME).catch(() => {})
          bindFrame(editor)
          loadedFrame = editor.element ?? null
          loadedFrame?.addEventListener('load', onFrameLoad)
          if (cancelled) return

          if (documentBytes && documentBytes.byteLength > 0) {
            await editor.loadFile(documentBytes, fileNameRef.current, { skipUnsavedGuard: true })
          } else {
            const resp = await fetch(blankHwpUrl)
            const blankBytes = new Uint8Array(await resp.arrayBuffer())
            if (cancelled) return
            await editor.loadFile(blankBytes, fileNameRef.current || 'blank.hwp', {
              skipUnsavedGuard: true,
            })
          }
          if (cancelled || load.lost) return

          // Fit the page cleanly to the narrow mobile viewport width after rulers hide.
          await editor.commands.execute('view:zoom-fit-width').catch(() => {})
          if (cancelled || load.lost) return
          noteFit()

          if (!interactiveEditRef.current) {
            syncStudioEditLock(editor, false)
            requestAnimationFrame(() => {
              if (!cancelled && !interactiveEditRef.current) syncStudioEditLock(editor, false)
            })
          }

          listenDirty(editor)
          dirtyPoll = setInterval(() => {
            // A change that was reported stays so until a save starts afresh: the answer could
            // only repeat it, so the page editor is not asked again before then.
            if (!interactiveEditRef.current || reportedRef.current) return
            void askDirty().catch(() => {})
          }, DIRTY_POLL_MS)

          loadedRef.current = true
          setLoading(false)
          setSelectionFrame(editor.element ?? null)
          load.resolve(editor)
          onReadyRef.current?.()
        } catch (err) {
          load.reject(new Error(NOT_READY))
          if (!cancelled && !load.lost) {
            setLoading(false)
            onErrorRef.current?.(err instanceof Error ? err.message : String(err))
          }
        }
      })()

      return () => {
        cancelled = true
        load.reject(new Error(NOT_READY))
        if (loadRef.current === load) loadRef.current = null
        loadedFrame?.removeEventListener('load', onFrameLoad)
        detachGate?.()
        inputGate.open()
        disposeReadOnlyGuard?.()
        disposeReadOnlyGuard = null
        disposeMenuBlock?.()
        disposeMenuBlock = null
        disposePinch?.()
        disposePinch = null
        if (dirtyPoll) clearInterval(dirtyPoll)
        frameWindow?.removeEventListener(STUDIO_DIRTY_EVENT, onFrameDirty)
        frameWindow?.removeEventListener(PLUGIN_DIRTY_EVENT, onFrameDirty)
        frameWindow?.removeEventListener(PLUGIN_EDITED_EVENT, onFrameEdited)
        frameWindow?.removeEventListener(PLUGIN_TABLE_STATE_EVENT, onFrameTableState)
        frameWindow = null
        pluginLoadedRef.current = null
        const current = editorRef.current
        editorRef.current = null
        try {
          releaseStudioFrame(current)
          current?.destroy()
        } catch {
          // Ignore teardown errors when switching documents quickly.
        }
      }
    }, [documentBytes, inputGate, loseFrame, noteFit, noteTap, askDirty, reportDirty])

    // Run frame teardown in a layout cleanup so iframe.contentDocument is still attached
    // when Canvas2D backing stores are shrunk and navigated to about:blank before React unmounts.
    useLayoutEffect(() => {
      return () => {
        releaseStudioFrame(editorRef.current)
      }
    }, [documentBytes])

    // Refit page width when rotating between portrait and landscape.
    useEffect(() => {
      if (typeof window === 'undefined') return
      window.addEventListener('orientationchange', fitToWidth)
      return () => window.removeEventListener('orientationchange', fitToWidth)
    }, [fitToWidth])

    useEffect(() => {
      const tap = tapRef.current
      tapRef.current = null
      const wanted = startAtTapRef.current
      startAtTapRef.current = false
      const doc = editorRef.current?.element?.contentDocument
      const surface = doc?.getElementById('scroll-container')
      if (!interactiveEdit || !wanted || !tap || !doc || !surface) return
      // A place that was scrolled, zoomed or resized away is not the one that was tapped.
      const now = studioView(doc, surface)
      if (now.top !== tap.top || now.left !== tap.left || now.zoom !== tap.zoom) return
      if (now.width !== tap.width) return
      let stopped = false
      let asked = false
      const stop = () => {
        if (stopped) return
        stopped = true
        // The word may still be selected. This comes before what the press or key asks for, and
        // the page editor lets go only of the selection it made for the caret itself.
        if (asked) void callPlugin('mobileTextSelection', { action: 'clear' }).catch(() => {})
      }
      const targets = [doc.defaultView, window]
      for (const target of targets)
        for (const name of CARET_STOPS) target?.addEventListener(name, stop, true)
      const release = () => {
        for (const target of targets)
          for (const name of CARET_STOPS) target?.removeEventListener(name, stop, true)
      }
      // the edit bar has taken its place by then
      const frame = requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (stopped) return
          asked = true
          void caretToTap(tap, () => stopped)
            .catch(() => {})
            .finally(() => {
              asked = false
              release()
            })
        }),
      )
      return () => {
        stop()
        cancelAnimationFrame(frame)
        release()
      }
    }, [interactiveEdit, caretToTap, callPlugin])

    // What the floating row and the page pill follow in the page editor's frame.
    useEffect(() => {
      const doc = selectionFrame?.contentDocument
      const surface = doc?.getElementById('scroll-container')
      if (!doc || !surface || hidden) return
      const fits = () =>
        fitsWidth(readStudioZoom(doc), studioFitZoom(fitRef.current, surface.clientWidth))
      const publishPlace = () => onPlaceChangeRef.current?.(readStudioPlace(doc))
      const publishFit = () => onFitChangeRef.current?.(fits())
      publishFitRef.current = publishFit
      const unwatch = floating.attach(surface, {
        selection: 'reported',
        // in view mode only links do something: cells, pictures and fields are the page
        isBlank: () => !overStudioLink(doc),
        onDoubleTap: () => {
          if (modeRef.current === 'view' && !wideRef.current && !fits()) fitToWidth()
        },
      })
      // Attached after floating.attach() so the floating visibility observer still receives
      // wheel events; plain wheels scroll this surface from here (rhwp-studio's own bubble
      // listener is kept out of the way), which is what the iPad trackpad needs.
      const disposeWheelPan = attachOwnWheelPan(surface)
      const places = new MutationObserver(publishPlace)
      const status = doc.getElementById('sb-page')
      if (status) places.observe(status, { childList: true, characterData: true, subtree: true })
      const zooms = new MutationObserver(publishFit)
      const slider = doc.getElementById('sb-zoom-range')
      if (slider) zooms.observe(slider, { attributes: true, attributeFilter: ['aria-valuetext'] })
      const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publishFit)
      sizes?.observe(surface)
      publishPlace()
      publishFit()
      return () => {
        disposeWheelPan()
        unwatch()
        places.disconnect()
        zooms.disconnect()
        sizes?.disconnect()
        publishFitRef.current = () => {}
        onPlaceChangeRef.current?.(null)
        onFitChangeRef.current?.(true)
      }
    }, [selectionFrame, frameLoad, hidden, floating, fitToWidth])

    // The frame gives its focus away in view mode, so a keyboard's keys arrive here.
    const keyScrolls = mode === 'view' && !hidden
    useEffect(() => {
      if (!keyScrolls || !selectionFrame) return
      const onKey = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.target !== document.body) return
        if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
        const doc = selectionFrame.contentDocument
        if (doc && scrollByKey(doc, event)) event.preventDefault()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [selectionFrame, keyScrolls])

    useEffect(() => {
      selectionFrame?.contentDocument?.documentElement.style.setProperty(
        '--ieum-floating-reserved',
        `${reservedPx}px`,
      )
    }, [selectionFrame, frameLoad, reservedPx])

    /** The pages' places in the scrolled content; null when they cannot be told. */
    const measurePages = useCallback(async () => {
      const heights: number[] = []
      for (;;) {
        const batch = (await callPlugin('printPageSizes', heights.length)) as {
          pageCount?: number
          sizes?: ReadonlyArray<{ height: number }>
        } | null
        const sizes = batch?.sizes ?? []
        heights.push(...sizes.map((size) => size.height))
        if (sizes.length === 0 || heights.length >= (batch?.pageCount ?? 0)) break
      }
      const doc = editorRef.current?.element?.contentDocument
      const surface = doc?.getElementById('scroll-container')
      const content = doc?.getElementById('scroll-content')
      if (!doc || !surface || !content) return null
      if (readStudioPlace(doc)?.count !== heights.length) return null
      const tops = studioPageTops(heights, content.offsetHeight, readStudioZoom(doc))
      return tops && { surface, tops }
    }, [callPlugin])

    const readTableState = useCallback(async (): Promise<MobileTableState | null> => {
      if (!interactiveEditRef.current || loadRef.current?.lost) return null
      const res = (await callPlugin('readMobileTableState')) as MobileTableState | null
      onTableStateChangeRef.current?.(res ?? null)
      return res ?? null
    }, [callPlugin])

    const runTableAction = useCallback(
      async (request: MobileTableActionRequest): Promise<MobileTableActionResult | null> => {
        if (!interactiveEditRef.current || loadRef.current?.lost) return null
        if (request.action === 'read' || request.action === 'layout') {
          const state = await readTableState()
          return { ok: true, state }
        }
        const res = (await callPlugin(
          'mobileTableAction',
          request,
        )) as MobileTableActionResult | null
        if (res && 'state' in res) {
          onTableStateChangeRef.current?.(res.state ?? null)
        }
        if (
          res?.ok &&
          request.action !== 'enterCellSelect' &&
          request.action !== 'exitCellSelect' &&
          request.action !== 'selectScope' &&
          request.action !== 'extendCellAt'
        ) {
          reportDirty()
          onDocumentEditedRef.current?.()
        }
        return res
      },
      [callPlugin, readTableState, reportDirty],
    )

    // Activate the studio plugin on first edit so its mobile table watcher publishes state via
    // events (without invoking an extra plugin RPC), and clear UI state when leaving edit mode.
    useEffect(() => {
      if (!interactiveEdit || !selectionFrame) {
        onTableStateChangeRef.current?.(null)
        return
      }
      if (latestTableStateRef.current) {
        onTableStateChangeRef.current?.(latestTableStateRef.current)
      }
      void askEditor(async (ed) => {
        if (pluginLoadedRef.current?.editor !== ed) {
          const entry = { editor: ed, ready: ed.plugins.load(AGENT_PLUGIN_ID) }
          pluginLoadedRef.current = entry
          entry.ready.catch(() => {
            if (pluginLoadedRef.current === entry) pluginLoadedRef.current = null
          })
        }
        await pluginLoadedRef.current.ready
      }).catch(() => {})
    }, [interactiveEdit, selectionFrame, askEditor])

    useImperativeHandle(
      ref,
      () => ({
        getSavePort(): MobileHwpEditorPort {
          return {
            async isPasswordProtected() {
              const ctx = (await askEditor((ed) => ed.commands.context())) as Record<
                string,
                unknown
              >
              const flag = ctx[PASSWORD_FLAG]
              if (typeof flag !== 'boolean') {
                throw new Error('the editor did not report password protection')
              }
              return flag
            },
            exportHwp: () => askEditor((ed) => ed.exportHwp()),
            exportHwpx: () => askEditor((ed) => ed.exportHwpx()),
            exportHwpVerify: () => askEditor((ed) => ed.exportHwpVerify()),
            async measureTabs() {
              return []
            },
            async getPlainText() {
              return askEditor(async (ed) => {
                const raw = ed as unknown as {
                  getText?: () => Promise<string>
                }
                return typeof raw.getText === 'function' ? raw.getText() : ''
              })
            },
            async replaceText(find, replace) {
              try {
                await askEditor((ed) => ed.commands.execute('edit:find-replace', { find, replace }))
                onDirtyRef.current()
                return true
              } catch {
                return false
              }
            },
            async notifySaved(savedName) {
              // changed since the bytes of the save were made
              if (await startClean(savedName)) reportDirty()
            },
          }
        },
        runAction(action) {
          void runQuickAction(action)
        },
        fitToWidth,
        hideKeyboard,
        startEditAtTap: () => {
          startAtTapRef.current = true
        },
        closeDialogs: () => closeStudioDialogs(editorRef.current),
        async pageOnScreen() {
          const pages = await measurePages()
          if (!pages) return null
          const { surface, tops } = pages
          return studioPageAt(tops, surface.scrollTop + surface.clientHeight / 2)
        },
        async scrollToPage(pageIndex) {
          const pages = await measurePages()
          const top = pages?.tops[pageIndex]
          if (!pages || top === undefined) return false
          floating.programScroll()
          pages.surface.scrollTop = top - pages.tops[0]
          return true
        },
        async beginSave() {
          // a change nobody had been told of: it stays unsaved when this save does not succeed
          if (await startClean()) onDirtyRef.current()
        },
        settleDirty,
        closeInput: () => inputGate.close(),
        openInput: () => inputGate.open(),
        callPlugin,
        readTableState,
        runTableAction,
        async loadBytes(bytes) {
          const name = fileNameRef.current || 'document.hwp'
          await askEditor(async (editor) => {
            await editor.loadFile(bytes, name, { skipUnsavedGuard: true })
            await editor.commands.execute('view:zoom-fit-width').catch(() => {})
          })
          noteFit()
        },
      }),
      [
        askEditor,
        callPlugin,
        fitToWidth,
        hideKeyboard,
        floating,
        inputGate,
        measurePages,
        noteFit,
        readTableState,
        reportDirty,
        runQuickAction,
        runTableAction,
        settleDirty,
        startClean,
      ],
    )

    return (
      <div
        className="mobile-hwp-viewport"
        data-editor="hwp"
        data-renderer="canvas2d"
        data-mode={mode}
      >
        {loading && (
          <div className="mobile-hwp-loading" aria-live="polite">
            <DocSkeleton active label={translateMobile(lang, 'checkRunning')} />
          </div>
        )}
        <div
          ref={containerRef}
          className="mobile-hwp-frame-host"
          style={{ touchAction: 'pan-x pan-y' }}
          aria-label={fileName}
        />
        <HwpPageSelection
          key={frameLoad}
          frame={selectionFrame}
          enabled={!hidden && !(interactiveEdit && tableState?.inCellSelectionMode)}
          editable={interactiveEdit}
          lang={lang}
          invoke={selectionCommand}
          onFormat={runQuickAction}
          onOpenFormatSheet={onOpenFormatSheet}
          formatSheetOpen={formatSheetOpen}
          onPasteAtCaret={pasteAtCaret}
        />
        <HwpCellSelection
          key={`cell-${frameLoad}`}
          frame={selectionFrame}
          enabled={!hidden}
          editable={interactiveEdit}
          state={tableState}
          sheetOpen={tableSheetOpen}
          splitOpen={cellSplitOpen}
          lang={lang}
          invoke={runTableAction}
          onMerge={() => {
            if (onTableActionRef.current) onTableActionRef.current({ action: 'mergeCells' })
            else void runTableAction({ action: 'mergeCells' })
          }}
          onOpenTools={() => onOpenTableSheet?.()}
          onOpenSplit={() => onOpenCellSplit?.()}
          onExit={() => onExitCellSelect?.()}
        />
      </div>
    )
  },
)
