import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { iconPx } from '../ds/sizes'
import { useBackLayer } from '../shell/backStack'
import { useEditorCovered } from '../shell/EditorLayer'
import { IconClose } from './MobileIcons'

export type SheetDetent = 'auto' | 'medium' | 'large'

export interface SheetProps {
  readonly open: boolean
  readonly title: string
  readonly onClose: () => void
  readonly closeLabel: string
  /** Modal sheets dim and block the page behind; non-modal ones let the document stay usable. */
  readonly modal?: boolean
  readonly initialDetent?: SheetDetent
  /** Id of the dialog, for `aria-controls` of the button that opens it. */
  readonly id?: string
  readonly testId?: string
  /**
   * false: closing leaves the focus out of where it was. For a sheet that closes to show the
   * document: focus back in its text would bring the keyboard over what is shown.
   */
  readonly returnFocus?: boolean
  /** Between the title and the close button; a press there does not drag the sheet. */
  readonly headerContent?: ReactNode
  /** Folds the title row away (the handle stays) when the room is short. */
  readonly headerHidden?: boolean
  readonly children: ReactNode
}

/** Drag distance (px) that changes the stop or closes the sheet. */
const DRAG_STEP_PX = 72

/**
 * Bottom sheet of the design system (5.5): two stops (medium, large), drag the
 * handle to resize, drag down to close, Back closes it, focus moves in on open
 * and back to the opener on close. It rides above the on-screen keyboard.
 */
export function Sheet({
  open,
  title,
  onClose,
  closeLabel,
  modal = true,
  initialDetent = 'medium',
  id,
  testId = 'mobile-bottom-sheet',
  returnFocus = true,
  headerContent,
  headerHidden = false,
  children,
}: SheetProps) {
  const [detent, setDetent] = useState<SheetDetent>(initialDetent)
  const [dragY, setDragY] = useState(0)
  const dragStartRef = useRef<number | null>(null)
  const surfaceRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // read when the sheet closes: whoever closes it says so in the same update
  const returnFocusRef = useRef(returnFocus)
  returnFocusRef.current = returnFocus

  const coveredRef = useRef(false)
  coveredRef.current = useEditorCovered()

  useBackLayer(open, onClose)

  useEffect(() => {
    if (open) setDetent(initialDetent)
  }, [open, initialDetent])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    // Modal sheets take focus; a non-modal sheet (format panel) leaves it in the
    // document so the keyboard and the caret stay where they are.
    const opener =
      modal && document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (modal) surfaceRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !coveredRef.current) onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (opener?.isConnected && returnFocusRef.current) opener.focus()
    }
  }, [open, modal])

  if (!open) return null

  const onHandleDown = (e: PointerEvent<HTMLElement>) => {
    dragStartRef.current = e.clientY
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onHandleMove = (e: PointerEvent<HTMLElement>) => {
    if (dragStartRef.current === null) return
    setDragY(e.clientY - dragStartRef.current)
  }
  const onHandleUp = () => {
    if (dragStartRef.current === null) return
    dragStartRef.current = null
    const moved = dragY
    setDragY(0)
    if (moved > DRAG_STEP_PX) {
      if (detent === 'large') setDetent(initialDetent === 'auto' ? 'auto' : 'medium')
      else onClose()
    } else if (moved < -DRAG_STEP_PX && detent !== 'large') {
      setDetent('large')
    }
  }

  const surface = (
    <section
      ref={surfaceRef}
      id={id}
      className="mobile-sheet-surface"
      role="dialog"
      aria-modal={modal}
      aria-label={title}
      tabIndex={-1}
      data-detent={detent}
      data-dragging={dragY !== 0 ? 'true' : undefined}
      style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="mobile-sheet-grip"
        onPointerDown={onHandleDown}
        onPointerMove={onHandleMove}
        onPointerUp={onHandleUp}
        onPointerCancel={onHandleUp}
      >
        <div className="mobile-sheet-handle" aria-hidden="true" />
        <header className="mobile-sheet-header" hidden={headerHidden}>
          <h2 className="mobile-sheet-title">{title}</h2>
          {headerContent && (
            <div className="mobile-sheet-header-content" onPointerDown={(e) => e.stopPropagation()}>
              {headerContent}
            </div>
          )}
          <button
            type="button"
            className="mobile-icon-btn"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
          >
            <IconClose size={iconPx('m')} />
          </button>
        </header>
      </div>
      <div className="mobile-sheet-body">{children}</div>
    </section>
  )

  if (!modal) {
    return (
      <div className="mobile-sheet-layer mobile-sheet-layer-nonmodal" data-testid={testId}>
        {surface}
      </div>
    )
  }
  return (
    <div
      className="mobile-sheet-backdrop mobile-sheet-layer"
      onClick={onClose}
      data-testid={testId}
    >
      {surface}
    </div>
  )
}
