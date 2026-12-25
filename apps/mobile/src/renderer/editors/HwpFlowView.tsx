import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { Lang } from '@genoffice/i18n'
import { DocSkeleton, useFloatingReporter, useFloatingRow } from '../ds'
import { translateMobile } from '../i18n'
import {
  createFlowEditor,
  type FlowEditDocument,
  type FlowEditor,
  type HwpFontSelection,
  type FlowFormatAction,
  type BlockAddress,
  type FlowMemo,
  type FlowPicture,
} from './flowEditing'
import { buildFlowDocument, buildFlowHtml } from './hwpFlow'
import { createInputGate, type ClosedInput } from './inputGate'
import { findInRenderedText, paintFindHighlights } from './markdownFind'
import { pickFlowMatchIndex } from './hwpSearchJump'
import { attachPinchZoom } from './pinchZoom'
import { attachWheelPan } from './wheelScroll'
import { captureFlowZoomAnchor, type FlowZoomAnchor } from './flowZoomAnchor'
import type { FlowEngineDocument } from './rhwpEngine'

export interface HwpFlowViewHandle {
  runFormat(action: FlowFormatAction): void
  fontSelection(): HwpFontSelection | null
  /** Puts a picture in line at the caret; false when there is no caret in text. */
  insertPicture(picture: FlowPicture): boolean
  memos(): FlowMemo[]
  addMemo(text: string, author: string): boolean
  replyMemo(parentId: number, text: string, author: string): boolean
  editMemo(id: number, text: string): boolean
  removeMemo(id: number): boolean
  revealMemo(id: number): void
  reveal(at: BlockAddress): void
  /**
   * Locates and highlights the `sectionOccurrence`-th match of `query` inside `section` (or the
   * `occurrence`-th match across the full flow view) across body paragraphs and table cells.
   */
  revealText(
    query: string,
    opts?: { section?: number; sectionOccurrence?: number; occurrence?: number },
  ): boolean
  undo(): void
  redo(): void
  /** Refuses input from now on, until it is released; null when a composition does not end. */
  closeInput(): Promise<ClosedInput | null>
  /** Opens input, whoever closed it. */
  openInput(): void
  /** True when the flow holds edits the page editor has not received yet. */
  hasPendingEdits(): boolean
  /** Exports the flow's document and marks it as handed over. */
  takeBytes(format: 'hwp' | 'hwpx'): Uint8Array | null
  /** What was taken did not arrive: the page editor has not received it. */
  keepPending(): void
}

export interface HwpFlowViewProps {
  readonly bytes: Uint8Array | null
  readonly title: string
  readonly lang: Lang
  /** Text scale; document sizes are in pt, so the whole frame is zoomed. */
  readonly zoom: number
  readonly minZoom?: number
  readonly maxZoom?: number
  /** Called when a two-finger pinch inside the document frame changes zoom. */
  readonly onZoomChange?: (next: number) => void
  /** Typing in the flow (body paragraphs; tables and pictures stay read-only). */
  readonly editable?: boolean
  /** Opens bytes with the rhwp engine; injectable for tests. */
  readonly openDocument: (bytes: Uint8Array) => Promise<FlowEngineDocument>
  /** Called when the engine cannot build a flow (the caller falls back to the page view). */
  readonly onUnavailable?: (message: string) => void
  /** Called after each edit that reached the engine. */
  readonly onEdit?: () => void
  /** Called when the engine refused an edit (it is undone on screen). */
  readonly onEditRefused?: () => void
  /** Called when the flow frame finishes rendering the current document bytes. */
  readonly onReady?: () => void
}

type EngineDocument = FlowEngineDocument &
  FlowEditDocument & {
    exportHwp(): Uint8Array
    exportHwpx(): Uint8Array
  }

/** Space after the text, before the safe area or the floating row. */
const END_SPACE_PX = 32

/** Room at the end of the document in its frame; `reservedPx` covers the safe area as well. */
function flowBottomPadPx(reservedPx: number): number {
  const rawSafe = getComputedStyle(document.documentElement)
    .getPropertyValue('--m-safe-bottom')
    .trim()
  const safeBottom = Number.parseFloat(rawSafe)
  const safePx = Number.isFinite(safeBottom) && safeBottom > 0 ? safeBottom : 0
  return Math.round(END_SPACE_PX + Math.max(safePx, reservedPx))
}

/**
 * Reading view that reflows an HWP document to the screen width, and edits it
 * in place (flowEditing.ts). The HTML comes from the document, so it is shown
 * in a frame that may not run scripts; this component drives it from outside.
 */
export const HwpFlowView = forwardRef<HwpFlowViewHandle, HwpFlowViewProps>(function HwpFlowView(
  {
    bytes,
    title,
    lang,
    zoom,
    minZoom = 0.8,
    maxZoom = 2.4,
    onZoomChange,
    editable = false,
    openDocument,
    onUnavailable,
    onEdit,
    onEditRefused,
    onReady,
  },
  ref,
) {
  const [body, setBody] = useState<{ html: string; version: number } | null>(null)
  // A new engine document needs a frame load even when its rendered HTML is identical.
  const bodyVersion = useRef(0)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const docRef = useRef<EngineDocument | null>(null)
  const editorRef = useRef<FlowEditor | null>(null)
  const pinchDisposeRef = useRef<(() => void) | null>(null)
  const wheelPanRef = useRef<(() => void) | null>(null)
  const unwatchRef = useRef<(() => void) | null>(null)
  const floating = useFloatingReporter()
  const { reservedPx } = useFloatingRow()
  const reservedRef = useRef(reservedPx)
  reservedRef.current = reservedPx
  const [inputGate] = useState(createInputGate)
  const detachGateRef = useRef<(() => void) | null>(null)
  const bytesRef = useRef(bytes)
  bytesRef.current = bytes
  /** The bytes the frame is built from. */
  const builtFromRef = useRef<Uint8Array | null>(null)
  const pendingRef = useRef(false)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const langRef = useRef(lang)
  langRef.current = lang
  const minZoomRef = useRef(minZoom)
  minZoomRef.current = minZoom
  const maxZoomRef = useRef(maxZoom)
  maxZoomRef.current = maxZoom
  const onZoomChangeRef = useRef(onZoomChange)
  onZoomChangeRef.current = onZoomChange
  const editableRef = useRef(editable)
  editableRef.current = editable
  const onEditRef = useRef(onEdit)
  onEditRef.current = onEdit
  const onEditRefusedRef = useRef(onEditRefused)
  onEditRefusedRef.current = onEditRefused
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  useEffect(() => {
    if (!bytes || bytes.byteLength === 0) {
      setBody({ html: '', version: ++bodyVersion.current })
      return
    }
    let cancelled = false
    let opened: EngineDocument | null = null
    setBody(null)
    void (async () => {
      try {
        const doc = (await openDocument(bytes)) as EngineDocument
        if (cancelled) {
          doc.free()
          return
        }
        opened = doc
        docRef.current = doc
        pendingRef.current = false
        setBody({ html: buildFlowHtml(doc), version: ++bodyVersion.current })
        builtFromRef.current = bytes
      } catch (err) {
        if (!cancelled) onUnavailable?.(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      cancelled = true
      unwatchRef.current?.()
      unwatchRef.current = null
      wheelPanRef.current?.()
      wheelPanRef.current = null
      pinchDisposeRef.current?.()
      pinchDisposeRef.current = null
      // input closed for this stays so until the next frame is there
      editorRef.current?.dispose()
      editorRef.current = null
      if (opened && docRef.current === opened) docRef.current = null
      opened?.free()
    }
    // onUnavailable is a notification only; rebuilding on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes, openDocument])

  // The frame is rebuilt only when the document changes; zoom, bottom clearance, language,
  // and editing are applied in place so the edits, the reading position and the caret stay put.
  const srcDoc = useMemo(
    () =>
      body === null
        ? ''
        : buildFlowDocument(
            body.html,
            zoomRef.current,
            langRef.current,
            flowBottomPadPx(reservedRef.current),
          ) + `<!-- ${body.version} -->`,
    [body],
  )

  const syncBottomPad = () => {
    const frameDoc = frameRef.current?.contentDocument
    if (!frameDoc) return
    frameDoc.documentElement.style.setProperty(
      '--flow-bottom-pad',
      `${flowBottomPadPx(reservedRef.current)}px`,
    )
  }

  const onFrameLoad = () => {
    const frameDoc = frameRef.current?.contentDocument
    if (!frameDoc) return
    frameDoc.documentElement.style.setProperty('--flow-zoom', String(zoomRef.current))
    frameDoc.documentElement.lang = langRef.current
    syncBottomPad()
    unwatchRef.current?.()
    unwatchRef.current = floating.attach(frameDoc)
    // The reading view scrolls inside this frame's own viewport; WebKit on iPad does not always
    // hand a two-finger vertical gesture to it, so the frame's wheels are panned here.
    wheelPanRef.current?.()
    wheelPanRef.current = attachWheelPan(frameDoc)
    pinchDisposeRef.current?.()
    // The text under the fingers when the pinch began, kept there as the text re-flows.
    let anchor: FlowZoomAnchor | null = null
    let anchorZoom = zoomRef.current
    pinchDisposeRef.current = attachPinchZoom(frameDoc, {
      getScale: () => zoomRef.current,
      min: minZoomRef.current,
      max: maxZoomRef.current,
      onPreview: (next) => {
        frameDoc.documentElement.style.setProperty('--flow-zoom', String(next))
        anchor?.restore(next / anchorZoom)
      },
      onCommit: (next) => {
        zoomRef.current = next
        frameDoc.documentElement.style.setProperty('--flow-zoom', String(next))
        anchor?.restore(next / anchorZoom)
        onZoomChangeRef.current?.(next)
      },
      onGestureStart: (focus) => {
        anchorZoom = zoomRef.current
        anchor = captureFlowZoomAnchor(frameDoc, focus)
        floating.zooming(true)
      },
      onGestureEnd: () => {
        anchor = null
        floating.zooming(false)
      },
    })
    editorRef.current?.dispose()
    editorRef.current = null
    detachGateRef.current?.()
    detachGateRef.current = frameDoc.defaultView ? inputGate.attach(frameDoc.defaultView) : null
    if (builtFromRef.current === bytesRef.current) inputGate.loaded()
    const doc = docRef.current
    if (!doc) return
    editorRef.current = createFlowEditor({
      doc,
      frameDocument: frameDoc,
      onChange: () => {
        pendingRef.current = true
        onEditRef.current?.()
      },
      onRefused: () => onEditRefusedRef.current?.(),
    })
    editorRef.current.setEditable(editableRef.current)
    onReadyRef.current?.()
  }

  useEffect(
    () => () => {
      unwatchRef.current?.()
      unwatchRef.current = null
      wheelPanRef.current?.()
      wheelPanRef.current = null
      detachGateRef.current?.()
      detachGateRef.current = null
      pinchDisposeRef.current?.()
      pinchDisposeRef.current = null
      const iframe = frameRef.current
      if (iframe) {
        try {
          iframe.srcdoc = ''
          iframe.src = 'about:blank'
        } catch {
          // Ignore detach errors during unmount.
        }
      }
    },
    [],
  )

  useEffect(() => {
    frameRef.current?.contentDocument?.documentElement.style.setProperty(
      '--flow-zoom',
      String(zoom),
    )
  }, [zoom])

  useEffect(() => {
    const frameDoc = frameRef.current?.contentDocument
    if (frameDoc) frameDoc.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    editorRef.current?.setEditable(editable)
  }, [editable])

  useEffect(syncBottomPad, [reservedPx])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onResize = () => syncBottomPad()
    window.addEventListener('resize', onResize)
    window.visualViewport?.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.visualViewport?.removeEventListener('resize', onResize)
    }
  }, [])

  /** The editor, unless its input is closed. */
  const changeable = useCallback(
    () => (inputGate.isClosed() ? null : editorRef.current),
    [inputGate],
  )
  useImperativeHandle(
    ref,
    () => ({
      runFormat: (action) => changeable()?.runFormat(action),
      fontSelection: () => {
        if (!changeable()) return null
        const editor = editorRef.current
        const selection = editor?.fontSelection()
        return selection
          ? {
              families: selection.families,
              apply: (family) => (changeable() === editor ? selection.apply(family) : false),
            }
          : null
      },
      insertPicture: (picture) => changeable()?.insertPicture(picture) ?? false,
      memos: () => editorRef.current?.memos() ?? [],
      addMemo: (text, author) => changeable()?.addMemo(text, author) ?? false,
      replyMemo: (parentId, text, author) =>
        changeable()?.replyMemo(parentId, text, author) ?? false,
      editMemo: (id, text) => changeable()?.editMemo(id, text) ?? false,
      removeMemo: (id) => changeable()?.removeMemo(id) ?? false,
      revealMemo(id) {
        floating.programScroll()
        editorRef.current?.revealMemo(id)
      },
      reveal(at) {
        floating.programScroll()
        editorRef.current?.reveal(at)
      },
      revealText(query, opts) {
        const frameDoc = frameRef.current?.contentDocument
        const needle = query.trim()
        if (!frameDoc?.body || !needle) return false
        const allRanges = findInRenderedText(frameDoc.body, needle)
        if (allRanges.length === 0) return false
        const targetIndex = pickFlowMatchIndex(allRanges, opts)
        const targetRange = allRanges[targetIndex] ?? allRanges[0]
        if (!targetRange) return false
        floating.programScroll()
        const win = frameDoc.defaultView
        if (win) paintFindHighlights(win, allRanges, targetIndex)
        const el =
          targetRange.startContainer.nodeType === Node.ELEMENT_NODE
            ? (targetRange.startContainer as Element)
            : targetRange.startContainer.parentElement
        el?.scrollIntoView?.({ block: 'center' })
        return true
      },
      undo: () => changeable()?.undo(),
      redo: () => changeable()?.redo(),
      closeInput: () => inputGate.close(),
      openInput: () => inputGate.open(),
      hasPendingEdits: () => pendingRef.current,
      takeBytes(format) {
        const doc = docRef.current
        if (!doc) return null
        const out = format === 'hwpx' ? doc.exportHwpx() : doc.exportHwp()
        pendingRef.current = false
        return out
      },
      keepPending: () => {
        if (docRef.current) pendingRef.current = true
      },
    }),
    [changeable, floating, inputGate],
  )

  return (
    <div
      className="mobile-hwp-flow"
      data-editor="hwp-flow"
      data-mode={editable ? 'edit' : 'view'}
      data-testid="hwp-flow-view"
    >
      {body === null ? (
        <div className="mobile-hwp-loading" aria-live="polite">
          <DocSkeleton active label={translateMobile(lang, 'checkRunning')} />
        </div>
      ) : (
        <iframe
          className="mobile-hwp-flow-frame"
          title={title}
          ref={frameRef}
          sandbox="allow-same-origin"
          srcDoc={srcDoc}
          onLoad={onFrameLoad}
        />
      )}
    </div>
  )
})
