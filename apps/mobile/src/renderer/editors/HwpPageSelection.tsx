import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { createTauriMobileTransport } from '@genoffice/mobile-bridge/transport'
import type { Lang } from '@genoffice/i18n'
import {
  iconPx,
  SelectionHandles,
  SelectionLayer,
  SelectionMenu,
  useFloatingReporter,
  type SelectionEdgeName,
} from '../ds'
import { IconBold, IconItalic, IconTextFormat, IconUnderline } from '../components/MobileIcons'
import { translateMobile } from '../i18n'
import { hwpSelectionLabels } from '../i18n/hwpSelection'
import {
  attachPageSelectionGestures,
  caretMenuAnchor,
  caretSelectionActions,
  PAGE_DOCUMENT_EDITED_EVENT,
  pageSelectionActions,
  pageSelectionFormats,
  pointOnStudioPage,
  readStudioCaretEdge,
  selectionAutoScrollSpeed,
  selectionMenuAnchor,
  visibleSelectionEdge,
  type PageSelectionAction,
  type PageSelectionFormat,
  type PageSelectionFormatItem,
  type PageSelectionLayout,
  type PageSelectionRequest,
  type SelectionEdge,
} from './hwpPageSelectionModel'
import { studioLinkAt } from './hwpStudioView'

const transport = createTauriMobileTransport()
const clipboardText = (text?: string) =>
  transport.invoke<string>('mobile_clipboard_text', { text: text ?? null })

interface Props {
  frame: HTMLIFrameElement | null
  editable: boolean
  enabled: boolean
  lang: Lang
  invoke(request: PageSelectionRequest): Promise<unknown>
  /**
   * Toggles a character format over the block with the floating row's command; resolves
   * whether it ran. Without it the block menu has no format buttons.
   */
  onFormat?: (format: PageSelectionFormat) => Promise<boolean>
  /** Opens the format sheet ([Aa]) over the block. */
  onOpenFormatSheet?: () => void
  /** The format sheet is open: the block stays, its menu waits until the sheet closes. */
  formatSheetOpen?: boolean
  /** Pastes plain text at the active collapsed caret in edit mode; resolves whether it ran. */
  onPasteAtCaret?: (text: string) => Promise<boolean>
}

const FORMAT_ICONS = {
  bold: IconBold,
  italic: IconItalic,
  underline: IconUnderline,
  format: IconTextFormat,
} as const
const FORMAT_LABELS = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  format: 'formatPanel',
} as const

interface HandleDrag {
  id: number
  edge: SelectionEdgeName
  dx: number
  dy: number
  clientX: number
  clientY: number
  surface: HTMLElement
  lastFrame: number
  scrollRemainder: number
  needsHit: boolean
  pending: boolean
}

const CARET_DISMISS_EVENTS = ['keydown', 'beforeinput', 'compositionstart', 'input'] as const

export function HwpPageSelection({
  frame,
  editable,
  enabled,
  lang,
  invoke,
  onFormat,
  onOpenFormatSheet,
  formatSheetOpen = false,
  onPasteAtCaret,
}: Props) {
  const [layout, setLayout] = useState<PageSelectionLayout | null>(null)
  const [caretEdge, setCaretEdge] = useState<SelectionEdge | null>(null)
  const [menuVisible, setMenuVisible] = useState(false)
  const [menuSize, setMenuSize] = useState({ width: 0, height: 48 })
  const menuRef = useRef<HTMLDivElement>(null)
  const current = useRef<PageSelectionLayout | null>(null)
  const caretRef = useRef<SelectionEdge | null>(null)
  const placingCaret = useRef(false)
  const pasteAtCaretRef = useRef(onPasteAtCaret)
  pasteAtCaretRef.current = onPasteAtCaret
  const allAnchor = useRef<SelectionEdge | null>(null)
  const ownsSelection = useRef(false)
  const sequence = useRef(0)
  const drag = useRef<HandleDrag | null>(null)
  const dragFrame = useRef(0)
  /**
   * Counts the frame's loads: the page to take hold of may come, or change, with one. The editor
   * also remounts this component on a reload (); this counter covers the first
   * load, when the page is not there yet on the first pass.
   */
  const [loads, setLoads] = useState(0)
  /** The document whose page the gestures hold, or null while they hold none. */
  const heldDoc = useRef<Document | null>(null)
  /** Formats from the block menu still running: the document changes under the block. */
  const pendingFormats = useRef(0)
  const sheetOpen = useRef(formatSheetOpen)

  useEffect(() => {
    if (!frame) return
    const loaded = () => {
      if (frame.contentDocument !== heldDoc.current) setLoads((n) => n + 1)
    }
    frame.addEventListener('load', loaded)
    return () => frame.removeEventListener('load', loaded)
  }, [frame])

  const publishCaret = useCallback((next: SelectionEdge | null) => {
    caretRef.current = next
    setCaretEdge(next)
    if (next) setMenuVisible(true)
  }, [])
  const clearCaret = useCallback(() => {
    if (!caretRef.current) return false
    sequence.current += 1
    caretRef.current = null
    setCaretEdge(null)
    return true
  }, [])
  const publish = useCallback((next: PageSelectionLayout | null) => {
    current.current = next
    ownsSelection.current = next !== null
    if (next) {
      caretRef.current = null
      setCaretEdge(null)
    }
    // The block is gone: a menu waiting to show would come back over the next one too early.
    if (!next && !caretRef.current) setMenuVisible(false)
    setLayout(next)
  }, [])
  const update = useCallback(
    (request: PageSelectionRequest) => {
      const id = ++sequence.current
      return invoke(request)
        .then((result) => {
          if (id === sequence.current) publish(result as PageSelectionLayout | null)
        })
        .catch(() => {
          if (id === sequence.current) publish(null)
        })
    },
    [invoke, publish],
  )
  const clear = useCallback(() => {
    const hadSelection = ownsSelection.current
    const hadCaret = clearCaret()
    if (hadSelection) update({ action: 'clear' })
    ownsSelection.current = false
    setMenuVisible(false)
    allAnchor.current = null
    publish(null)
    return hadSelection || hadCaret
  }, [clearCaret, publish, update])

  const placeStudioCaret = useCallback(
    (doc: Document, surface: HTMLElement, x: number, y: number): boolean => {
      if (!pointOnStudioPage(surface, x, y)) return false
      const hit = doc.elementFromPoint?.(x, y)
      const target =
        hit && surface.contains(hit)
          ? hit
          : (surface.querySelector('.document-page-canvas') ?? surface)
      if (studioLinkAt(doc, target, x, y)) return false
      const view = doc.defaultView
      const Mouse = view?.MouseEvent ?? MouseEvent
      placingCaret.current = true
      try {
        target.dispatchEvent(
          new Mouse('mousedown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: x,
            clientY: y,
          }),
        )
        target.dispatchEvent(
          new Mouse('mouseup', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: x,
            clientY: y,
          }),
        )
      } finally {
        placingCaret.current = false
      }
      return true
    },
    [],
  )

  useEffect(() => {
    const doc = frame?.contentDocument
    const surface = doc?.getElementById('scroll-container')
    const content = doc?.getElementById('scroll-content')
    if (!doc || !surface || !enabled) return
    doc.documentElement.dataset.ieumMobileTextSelection = editable ? 'edit' : 'view'
    heldDoc.current = doc

    let refreshFrame = 0
    const refresh = () => {
      if (!current.current || drag.current || refreshFrame) return
      refreshFrame = requestAnimationFrame(() => {
        refreshFrame = 0
        const held = current.current
        if (!held || drag.current) return
        // While formats are applied over the block, the changed document keeps it.
        update(
          pendingFormats.current > 0 || sheetOpen.current
            ? { action: 'formatted', version: held.version }
            : { action: 'layout' },
        )
      })
    }
    const dismissCaret = () => {
      if (clearCaret()) setMenuVisible(false)
    }
    const onResize = () => {
      refresh()
      if (!caretRef.current) return
      const fresh = readStudioCaretEdge(doc)
      if (fresh) publishCaret(fresh)
      else dismissCaret()
    }
    const onDocumentEdited = () => {
      dismissCaret()
      refresh()
    }
    const motion = () => {
      clearCaret()
      setMenuVisible(false)
    }
    const dispose = attachPageSelectionGestures(surface, {
      begin(x, y) {
        ownsSelection.current = true
        allAnchor.current = null
        caretRef.current = null
        setCaretEdge(null)
        setMenuVisible(true)
        const id = ++sequence.current
        void invoke({ action: 'begin', x, y })
          .then((result) => {
            if (id !== sequence.current) return
            const next = result as PageSelectionLayout | null
            if (next) {
              publish(next)
              return
            }
            publish(null)
            if (!editable || !pasteAtCaretRef.current) return
            if (!placeStudioCaret(doc, surface, x, y)) return
            const caret = readStudioCaretEdge(doc)
            if (caret) publishCaret(caret)
          })
          .catch(() => {
            if (id === sequence.current) publish(null)
          })
      },
      clear,
      motion,
      caretEdge() {
        if (!editable || !pasteAtCaretRef.current || current.current || caretRef.current) {
          return null
        }
        return readStudioCaretEdge(doc)
      },
      tapCaret(caret) {
        if (!editable || !pasteAtCaretRef.current || current.current) return
        sequence.current += 1
        publishCaret(caret)
      },
      isPlacingCaret: () => placingCaret.current,
    })
    const scroll = () => {
      if (drag.current) {
        drag.current.needsHit = true
        return
      }
      motion()
      refresh()
    }
    // Undo, redo, typing or an AI edit may take the range out of the page editor without the
    // page moving: ask again, so handles and menu never stay for a selection it no longer holds.
    const view = doc.defaultView
    view?.addEventListener(PAGE_DOCUMENT_EDITED_EVENT, onDocumentEdited)
    for (const name of CARET_DISMISS_EVENTS) doc.addEventListener(name, dismissCaret, true)
    surface.addEventListener('scroll', scroll, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    observer?.observe(surface)
    if (content) observer?.observe(content)
    return () => {
      heldDoc.current = null
      doc.documentElement.dataset.ieumMobileTextSelection = 'view'
      dispose()
      view?.removeEventListener(PAGE_DOCUMENT_EDITED_EVENT, onDocumentEdited)
      for (const name of CARET_DISMISS_EVENTS) doc.removeEventListener(name, dismissCaret, true)
      surface.removeEventListener('scroll', scroll)
      observer?.disconnect()
      cancelAnimationFrame(refreshFrame)
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = 0
      drag.current = null
      clear()
      sequence.current += 1
    }
  }, [
    clear,
    clearCaret,
    editable,
    enabled,
    frame,
    invoke,
    loads,
    placeStudioCaret,
    publish,
    publishCaret,
    update,
  ])

  const floating = useFloatingReporter()
  const selecting = enabled && (layout !== null || caretEdge !== null)
  useEffect(() => {
    if (!selecting) return
    floating.selecting(true)
    return () => floating.selecting(false)
  }, [selecting, floating])

  // The format sheet closed: the block comes back with its menu, painted over the new formats.
  useEffect(() => {
    const was = sheetOpen.current
    sheetOpen.current = formatSheetOpen
    const held = current.current
    if (!was || formatSheetOpen || !held) return
    setMenuVisible(true)
    void update({ action: 'formatted', version: held.version })
  }, [formatSheetOpen, update])

  const caretMode = Boolean(editable && !layout && caretEdge && onPasteAtCaret)
  const showMenu = Boolean((layout || caretMode) && menuVisible && !formatSheetOpen)
  useEffect(() => {
    const menu = menuRef.current
    if (!showMenu || !menu) return
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = menu
      setMenuSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      )
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(menu)
    return () => observer?.disconnect()
  }, [showMenu, lang, editable, caretMode])

  if (!frame || !enabled || (!layout && !caretMode)) return null
  const labels = hwpSelectionLabels(lang)
  const { clientWidth: width, clientHeight: height } = frame
  const menu =
    menuVisible && !formatSheetOpen
      ? layout
        ? selectionMenuAnchor(layout, width, height, menuSize.height, allAnchor.current)
        : caretEdge
          ? caretMenuAnchor(caretEdge, width, height, menuSize.height)
          : null
      : null
  const fallbackWidth = layout ? Math.min(width - 16, 360) : Math.min(width - 16, 120)
  const menuInset = 8 + (menuSize.width || fallbackWidth) / 2

  const startDrag = (event: PointerEvent<HTMLButtonElement>, edge: SelectionEdgeName) => {
    const surface = frame.contentDocument?.getElementById('scroll-container')
    if (!layout || drag.current || !surface) return
    event.preventDefault()
    const rect = frame.getBoundingClientRect()
    const target = layout[edge]
    drag.current = {
      id: event.pointerId,
      edge,
      dx: event.clientX - rect.left - target.x,
      dy: event.clientY - rect.top - (target.top + target.bottom) / 2,
      clientX: event.clientX,
      clientY: event.clientY,
      surface,
      lastFrame: performance.now(),
      scrollRemainder: 0,
      needsHit: false,
      pending: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setMenuVisible(false)
  }
  const sendDrag = (offset: HandleDrag) => {
    const rect = frame.getBoundingClientRect()
    return update({
      action: 'move',
      edge: offset.edge,
      x: Math.max(0, Math.min(frame.clientWidth - 1, offset.clientX - rect.left - offset.dx)),
      y: Math.max(0, Math.min(frame.clientHeight - 1, offset.clientY - rect.top - offset.dy)),
    })
  }
  const tickDrag = (now: number) => {
    dragFrame.current = 0
    const active = drag.current
    if (!active) return
    const { surface } = active
    const y =
      active.clientY - frame.getBoundingClientRect().top - surface.getBoundingClientRect().top
    const speed = selectionAutoScrollSpeed(y, surface.clientHeight)
    const elapsed = Math.min(now - active.lastFrame, 32)
    active.lastFrame = now
    if (speed) {
      const before = surface.scrollTop
      const delta = active.scrollRemainder + (speed * elapsed) / 1000
      const pixels = Math.trunc(delta)
      active.scrollRemainder = delta - pixels
      if (pixels) surface.scrollTop = before + pixels
      if (surface.scrollTop !== before) active.needsHit = true
    } else {
      active.scrollRemainder = 0
    }
    if (active.needsHit && !active.pending) {
      active.needsHit = false
      active.pending = true
      void sendDrag(active).finally(() => {
        active.pending = false
      })
    }
    if (speed || active.needsHit) dragFrame.current = requestAnimationFrame(tickDrag)
  }
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const offset = drag.current
    if (!offset || offset.id !== event.pointerId) return
    offset.clientX = event.clientX
    offset.clientY = event.clientY
    offset.needsHit = true
    if (!dragFrame.current) dragFrame.current = requestAnimationFrame(tickDrag)
  }
  const finishDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const offset = drag.current
    if (!offset || offset.id !== event.pointerId) return
    drag.current = null
    cancelAnimationFrame(dragFrame.current)
    dragFrame.current = 0
    if (event.type === 'pointerup') {
      if (offset.clientX !== event.clientX || offset.clientY !== event.clientY || offset.needsHit) {
        offset.clientX = event.clientX
        offset.clientY = event.clientY
        void sendDrag(offset)
      }
      setMenuVisible(true)
    }
  }
  const runAction = async (action: PageSelectionAction) => {
    if (!layout) return
    const { version } = layout
    if (action === 'all') {
      allAnchor.current = visibleSelectionEdge(layout.start, width, height)
        ? layout.start
        : layout.end
      update({ action: 'all' })
      return
    }
    try {
      if (action === 'paste') {
        const text = await clipboardText()
        if (!text || current.current?.version !== version) return
        if ((await invoke({ action, version, text })) !== true) return
      } else {
        const text = await invoke({ action: 'text', version })
        if (typeof text !== 'string' || !text || current.current?.version !== version) return
        await clipboardText(text)
        if (action === 'cut' && current.current?.version === version) {
          if ((await invoke({ action, version })) !== true) return
        }
      }
      if (current.current?.version !== version) return
      if (action !== 'copy') publish(null)
      setMenuVisible(false)
    } catch {
      // Leave the range available for retry if a clipboard operation is denied.
    }
  }

  const runCaretPaste = async () => {
    const paste = pasteAtCaretRef.current
    const edge = caretRef.current
    if (!editable || !paste || !edge) return
    const token = sequence.current
    try {
      const text = await clipboardText()
      if (!text || sequence.current !== token) return
      let ok = await paste(text)
      if (!ok && sequence.current === token && frame.contentDocument) {
        const doc = frame.contentDocument
        const surface = doc.getElementById('scroll-container')
        if (surface) {
          placeStudioCaret(doc, surface, edge.x, (edge.top + edge.bottom) / 2)
          ok = await paste(text)
        }
      }
      if (sequence.current !== token) return
      if (ok) {
        clearCaret()
        setMenuVisible(false)
      }
    } catch {
      // Leave the caret menu available for retry if a clipboard read is denied.
    }
  }

  const runFormat = async (format: PageSelectionFormat) => {
    if (!onFormat || !layout) return
    const { version } = layout
    pendingFormats.current += 1
    try {
      if (!(await onFormat(format)) || current.current?.version !== version) return
      await update({ action: 'formatted', version })
    } catch {
      // The block stays as it was when the format did not run.
    } finally {
      pendingFormats.current -= 1
    }
  }
  const pressFormat = (item: PageSelectionFormatItem) => {
    if (item === 'format') onOpenFormatSheet?.()
    else void runFormat(item)
  }
  const formatItems = layout
    ? pageSelectionFormats(editable && layout.canEditRange).filter((item) =>
        item === 'format' ? Boolean(onOpenFormatSheet) : Boolean(onFormat),
      )
    : []
  const menuActions = layout
    ? pageSelectionActions(editable && layout.canEditRange).map((action) => ({
        id: action,
        label: labels[action],
        onPress: () => void runAction(action),
        testId: `hwp-selection-${action}`,
      }))
    : caretSelectionActions(editable).map((action) => ({
        id: action,
        label: labels[action],
        onPress: () => void runCaretPaste(),
        testId: `hwp-selection-${action}`,
      }))

  const handles = layout?.adjustable
    ? (['start', 'end'] as const)
        .filter(
          (edge) =>
            visibleSelectionEdge(layout[edge], width, height) || drag.current?.edge === edge,
        )
        .map((edge) => ({
          edge,
          x: layout[edge].x,
          y: layout[edge].bottom,
          label: labels[edge],
          testId: `hwp-selection-${edge}`,
        }))
    : []

  return (
    <SelectionLayer testId="hwp-page-selection">
      <SelectionHandles
        handles={handles}
        onGrab={startDrag}
        onDrag={moveDrag}
        onRelease={finishDrag}
      />
      {menu && menuActions.length > 0 && (
        <SelectionMenu
          ref={menuRef}
          label={labels.selection}
          x={Math.max(menuInset, Math.min(width - menuInset, menu.x))}
          y={menu.top}
          actions={menuActions}
          iconActions={formatItems.map((item) => {
            const FormatIcon = FORMAT_ICONS[item]
            return {
              id: item,
              label: translateMobile(lang, FORMAT_LABELS[item]),
              icon: <FormatIcon size={iconPx('m')} />,
              onPress: () => pressFormat(item),
              testId: `hwp-selection-${item}`,
            }
          })}
          testId="hwp-selection-menu"
        />
      )}
    </SelectionLayer>
  )
}
