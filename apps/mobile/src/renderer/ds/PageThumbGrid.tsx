import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

export interface PageThumbGridProps {
  readonly count: number
  /** Index of the page on screen; null when it is not known. */
  readonly current: number | null
  readonly onPick: (index: number) => void
  /** The picture of a page. Making it, and making it late, is the caller's. */
  readonly renderThumb: (index: number) => ReactNode
  /** Text under the picture. */
  readonly caption: (index: number) => ReactNode
  /** Spoken name of a cell when the caption alone does not say it. */
  readonly cellLabel?: (index: number) => string
  readonly cellTestId?: (index: number) => string
  /** Fades the picture (a hidden slide); say it in the caption too. */
  readonly dimmed?: (index: number) => boolean
  /** aria-current value of the current cell. */
  readonly currentValue?: 'true' | 'page'
  /** Width / height of a picture frame, as a CSS aspect-ratio ("16 / 9"); A4 when left out. */
  readonly aspectRatio?: string
  /** Each cell's element, and null when it goes; for a caller's visibility observer or scrolling. */
  readonly onCell?: (index: number, element: HTMLElement | null) => void
  readonly testId?: string
}

interface CellProps extends Pick<PageThumbGridProps, 'onCell' | 'currentValue'> {
  readonly index: number
  readonly isCurrent: boolean
  readonly isDimmed: boolean
  readonly label?: string
  readonly testId?: string
  readonly onPick: (index: number) => void
  readonly thumb: ReactNode
  readonly caption: ReactNode
}

function Cell({
  index,
  isCurrent,
  isDimmed,
  currentValue,
  label,
  testId,
  onPick,
  onCell,
  thumb,
  caption,
}: CellProps) {
  const ref = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    onCell?.(index, ref.current)
    return () => onCell?.(index, null)
  }, [index, onCell])
  return (
    <li className="ds-thumb-item">
      <button
        ref={ref}
        type="button"
        className="ds-thumb-cell"
        data-index={index}
        data-hidden={isDimmed ? 'true' : undefined}
        aria-current={isCurrent ? currentValue : undefined}
        aria-label={label}
        onClick={() => onPick(index)}
        data-testid={testId}
      >
        <span className="ds-thumb-frame">{thumb}</span>
        <span className="ds-thumb-caption">{caption}</span>
      </button>
    </li>
  )
}

/** Grid of page or slide pictures; the current one is marked, a press goes there. */
export function PageThumbGrid({
  count,
  current,
  onPick,
  renderThumb,
  caption,
  cellLabel,
  cellTestId,
  dimmed,
  currentValue = 'true',
  aspectRatio,
  onCell,
  testId,
}: PageThumbGridProps) {
  return (
    <ul
      className="ds-thumb-grid"
      style={aspectRatio ? ({ '--ds-thumb-aspect': aspectRatio } as CSSProperties) : undefined}
      data-testid={testId}
    >
      {Array.from({ length: count }, (_, index) => (
        <Cell
          key={index}
          index={index}
          isCurrent={index === current}
          isDimmed={dimmed?.(index) ?? false}
          currentValue={currentValue}
          label={cellLabel?.(index)}
          testId={cellTestId?.(index)}
          onPick={onPick}
          onCell={onCell}
          thumb={renderThumb(index)}
          caption={caption(index)}
        />
      ))}
    </ul>
  )
}
