import type { PointerEvent, ReactNode, Ref } from 'react'

export type SelectionEdgeName = 'start' | 'end'

/** Covers the document area without catching touches; holds highlights, handles and the menu. */
export function SelectionLayer({
  children,
  className,
  testId,
}: {
  readonly children: ReactNode
  readonly className?: string
  readonly testId?: string
}) {
  return (
    <div
      className={className ? `ds-selection-layer ${className}` : 'ds-selection-layer'}
      data-testid={testId}
    >
      {children}
    </div>
  )
}

export interface SelectionHandle {
  readonly edge: SelectionEdgeName
  /** Position of the text edge in the layer, in pixels from its left and top. */
  readonly x: number
  readonly y: number
  /** Spoken name. */
  readonly label: string
  readonly testId?: string
}

type HandleEvent = (event: PointerEvent<HTMLButtonElement>, edge: SelectionEdgeName) => void

export interface SelectionHandlesProps {
  /** Only the handles to draw; the caller decides which edges are in view. */
  readonly handles: readonly SelectionHandle[]
  /** Pointer down. Capturing the pointer is the caller's. */
  readonly onGrab: HandleEvent
  readonly onDrag: HandleEvent
  /** Pointer up, cancel and lost capture; tell them apart by `event.type`. */
  readonly onRelease: HandleEvent
}

/** Drop-shaped handles at both ends of a text selection. Looks only. */
export function SelectionHandles({ handles, onGrab, onDrag, onRelease }: SelectionHandlesProps) {
  return handles.map(({ edge, x, y, label, testId }) => (
    <button
      key={edge}
      type="button"
      className={`ds-selection-handle ds-selection-handle-${edge}`}
      aria-label={label}
      tabIndex={-1}
      style={{ left: x, top: y }}
      onPointerDown={(event) => onGrab(event, edge)}
      onPointerMove={(event) => onDrag(event, edge)}
      onPointerUp={(event) => onRelease(event, edge)}
      onPointerCancel={(event) => onRelease(event, edge)}
      onLostPointerCapture={(event) => onRelease(event, edge)}
      data-testid={testId}
    />
  ))
}

export interface SelectionMenuAction {
  readonly id: string
  readonly label: string
  readonly onPress: () => void
  readonly testId?: string
  /** Drawn instead of the label, which stays its spoken name (a [More] or [Back] glyph). */
  readonly icon?: ReactNode
}

/** An icon button of the menu's second row; the label is its spoken name. */
export interface SelectionMenuIconAction extends SelectionMenuAction {
  readonly icon: ReactNode
}

export interface SelectionMenuProps {
  /** Spoken name of the menu. */
  readonly label: string
  /** Middle of the menu and its top edge in the layer, in pixels. */
  readonly x: number
  readonly y: number
  readonly actions: readonly SelectionMenuAction[]
  /** An optional second row of icon buttons under the text buttons. */
  readonly iconActions?: readonly SelectionMenuIconAction[]
  /** For measuring the menu. */
  readonly ref?: Ref<HTMLDivElement>
  readonly testId?: string
}

/** Floating menu of a text selection. Pressing it keeps the selection. */
export function SelectionMenu({
  label,
  x,
  y,
  actions,
  iconActions = [],
  ref,
  testId,
}: SelectionMenuProps) {
  const textButtons = actions.map((action) =>
    action.icon ? (
      <button
        key={action.id}
        type="button"
        className="ds-selection-menu-btn ds-selection-menu-icon"
        aria-label={action.label}
        onClick={action.onPress}
        data-testid={action.testId}
      >
        {action.icon}
      </button>
    ) : (
      <button
        key={action.id}
        type="button"
        className="ds-selection-menu-btn"
        onClick={action.onPress}
        data-testid={action.testId}
      >
        {action.label}
      </button>
    ),
  )
  const rows = iconActions.length > 0
  return (
    <div
      ref={ref}
      className={rows ? 'ds-selection-menu ds-selection-menu-rows' : 'ds-selection-menu'}
      role="toolbar"
      aria-label={label}
      style={{ left: x, top: y }}
      onPointerDown={(event) => event.preventDefault()}
      data-testid={testId}
    >
      {rows ? (
        <>
          <div className="ds-selection-menu-row">{textButtons}</div>
          <div className="ds-selection-menu-row">
            {iconActions.map((action) => (
              <button
                key={action.id}
                type="button"
                className="ds-selection-menu-btn ds-selection-menu-icon"
                aria-label={action.label}
                onClick={action.onPress}
                data-testid={action.testId}
              >
                {action.icon}
              </button>
            ))}
          </div>
        </>
      ) : (
        textButtons
      )}
    </div>
  )
}
