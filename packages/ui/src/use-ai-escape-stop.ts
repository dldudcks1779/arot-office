import { useEffect, useRef } from 'react'

export interface UseAiEscapeStopOptions {
  /** Whether an AI run is currently active. Listener is only mounted while true. */
  readonly busy: boolean
  /** Callback invoked to stop the active AI run. */
  readonly onStop: () => void
  /**
   * Optional editor-specific guard (e.g. inline cell/body editing, presentation
   * mode, or armed tool mode). Return true to let the editor handle Escape.
   */
  readonly isBlocked?: (() => boolean) | undefined
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

const OVERLAY_SELECTOR = '[role="dialog"], dialog[open], [role="menu"], [role="listbox"]'

const AI_COMPOSER_SELECTOR = '[data-ai-composer="true"], .ai-input-box'

const handledEscapeEvents = new WeakSet<Event>()

/**
 * Mark a native Escape keyboard event as already handled by the AI panel so
 * global Escape-to-stop listeners do not trigger a second stop on the same key.
 */
export function markAiEscapeHandled(event: Event): void {
  handledEscapeEvents.add(event)
}

/** Whether this native Escape event was already handled by the AI panel. */
export function isAiEscapeHandled(event: Event): boolean {
  return handledEscapeEvents.has(event)
}

function isDomElement(node: EventTarget | null | undefined): node is Element {
  return typeof Element !== 'undefined' && node instanceof Element
}

function isVisibleOverlay(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false
  if (typeof HTMLElement !== 'undefined' && el instanceof HTMLElement) {
    if (el.style.display === 'none' || el.style.visibility === 'hidden') return false
  }
  return true
}

function hasBlockingEscapeOverlay(doc: Document): boolean {
  if (doc.documentElement?.classList.contains('genoffice-popover-open')) return true
  const overlays = doc.querySelectorAll(OVERLAY_SELECTOR)
  for (const el of overlays) {
    if (isVisibleOverlay(el)) return true
  }
  return false
}

function isContentEditableElement(el: Element): boolean {
  if (typeof HTMLElement !== 'undefined' && el instanceof HTMLElement && el.isContentEditable) {
    return true
  }
  const host = el.closest('[contenteditable]')
  if (!host) return false
  const raw = host.getAttribute('contenteditable')
  if (raw === null) return false
  const normalized = raw.trim().toLowerCase()
  return normalized === '' || normalized === 'true' || normalized === 'plaintext-only'
}

function isEditableOutsideAiComposer(node: EventTarget | null | undefined): boolean {
  if (!isDomElement(node)) return false
  if (node.closest(AI_COMPOSER_SELECTOR) !== null) return false
  const tag = node.tagName.toUpperCase()
  if (tag === 'TEXTAREA') return true
  if (tag === 'INPUT') {
    const type = (node.getAttribute('type') ?? 'text').trim().toLowerCase()
    return !NON_TEXT_INPUT_TYPES.has(type)
  }
  return isContentEditableElement(node)
}

/**
 * Pure predicate deciding whether a window-level Escape keydown should stop
 * the currently running AI execution, respecting existing Escape precedence
 * (prevented events, editor guards, modals, menus/popovers, and external text
 * inputs).
 */
export function shouldAiEscapeStop(
  event: KeyboardEvent,
  isBlocked?: (() => boolean) | undefined,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (event.key !== 'Escape') return false
  if (event.repeat || event.isComposing) return false
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
  if (event.defaultPrevented || isAiEscapeHandled(event)) return false
  if (isBlocked?.() === true) return false
  if (doc) {
    if (hasBlockingEscapeOverlay(doc)) return false
    if (isEditableOutsideAiComposer(event.target)) return false
    if (isEditableOutsideAiComposer(doc.activeElement)) return false
  }
  return true
}

/**
 * Stop an active AI run when Escape is pressed anywhere in the editor window,
 * while preserving Escape priority for dialogs, menus, popovers, external text
 * inputs, and editor-specific editing or presentation modes.
 */
export function useAiEscapeStop({ busy, onStop, isBlocked }: UseAiEscapeStopOptions): void {
  const onStopRef = useRef(onStop)
  onStopRef.current = onStop
  const isBlockedRef = useRef(isBlocked)
  isBlockedRef.current = isBlocked

  useEffect(() => {
    if (!busy || typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!shouldAiEscapeStop(event, isBlockedRef.current, document)) return
      event.preventDefault()
      markAiEscapeHandled(event)
      onStopRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy])
}
