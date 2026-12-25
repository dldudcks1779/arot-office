import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useFloatingRow, usePillRegistration } from './FloatingRow'
import { Icon } from './Icon'

export interface PageStep {
  /** Spoken name. */
  readonly label: string
  readonly onPress: () => void
  readonly disabled?: boolean
  readonly testId?: string
  /** Drawn instead of the arrow of this side. */
  readonly icon?: ReactNode
}

export interface PageIndicatorProps {
  /** Shown position, for example "3 / 12". */
  readonly text: ReactNode
  /** Spoken name, for example "Page 3 of 12"; never part of the shown text. */
  readonly label: string
  /** Extra text before the position (a chapter name), shown only while there is room. */
  readonly detail?: ReactNode
  /** Leading icon, for example a grid for a pill that opens the page previews. */
  readonly icon?: ReactNode
  /** Makes the centre a button. */
  readonly onPress?: () => void
  readonly previous?: PageStep
  readonly next?: PageStep
  /**
   * 'inline' (default): previous sits on the start side and follows the screen language.
   * 'physical': previous is always the left button and next the right one, whatever the
   * language (the caller maps them to the book's direction).
   */
  readonly steps?: 'inline' | 'physical'
  /**
   * Fixed maximum width as a CSS length (no percentage; use rem so it grows with the text).
   * The row is judged by it, never by the text.
   */
  readonly maxInlineSize?: string
  /** 'shared': on the view tools' row. 'own': in the flow of a row the editor keeps for it. */
  readonly row?: 'shared' | 'own'
  /** Announce text changes politely. */
  readonly live?: boolean
  /** Set on the centre button or text. */
  readonly testId?: string
}

function StepButton({ step, side }: { readonly step: PageStep; readonly side: 'prev' | 'next' }) {
  return (
    <button
      type="button"
      className={`ds-page-indicator-step ds-page-indicator-${side}`}
      aria-label={step.label}
      title={step.label}
      disabled={step.disabled}
      onClick={step.onPress}
      data-testid={step.testId}
    >
      {step.icon ?? (
        <Icon size="m">
          <path d={side === 'prev' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
        </Icon>
      )}
    </button>
  )
}

/**
 * Takes the detail out of the pill while less than a readable width is left for it: its text
 * has then wrapped below the one line that shows.
 */
function fitDetail(detail: HTMLElement | null): void {
  const name = detail?.firstElementChild
  if (!detail || !name) return
  detail.removeAttribute('data-cut')
  const box = detail.getBoundingClientRect()
  const cut = box.height > 0 && name.getBoundingClientRect().top >= box.bottom - 1
  detail.toggleAttribute('data-cut', cut)
}

const PLAIN_MAX = '8rem'
const STEPS_MAX = 'calc(8rem + 2 * var(--m-hit))'

/** Page pill at the start side of a document's bottom edge. */
export function PageIndicator({
  text,
  label,
  detail,
  icon,
  onPress,
  previous,
  next,
  steps = 'inline',
  maxInlineSize = previous || next ? STEPS_MAX : PLAIN_MAX,
  row = 'shared',
  live = false,
  testId,
}: PageIndicatorProps) {
  const sizer = useRef<HTMLSpanElement | null>(null)
  const { pillRaised } = useFloatingRow()
  usePillRegistration(sizer, row, maxInlineSize)

  const detailRef = useRef<HTMLSpanElement | null>(null)
  const hasDetail = detail !== undefined && detail !== null && detail !== ''
  // the texts beside it may have changed: before every paint
  useLayoutEffect(() => fitDetail(detailRef.current))
  useEffect(() => {
    const area = sizer.current?.parentElement?.offsetParent
    if (!hasDetail || !area || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => fitDetail(detailRef.current))
    observer.observe(area)
    return () => observer.disconnect()
  }, [hasDetail])

  const classes = ['ds-page-indicator']
  if (row === 'own') classes.push('ds-page-indicator-own')
  else if (pillRaised) classes.push('ds-page-indicator-raised')
  if (steps === 'physical') classes.push('ds-page-indicator-physical')

  const content = (
    <>
      {icon && (
        <span className="ds-page-indicator-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      {hasDetail && (
        <span ref={detailRef} className="ds-page-indicator-detail">
          <span className="ds-page-indicator-detail-text">{detail}</span>
        </span>
      )}
      {/* numbers alone read left to right in every language; words keep their own direction */}
      <span className="ds-page-indicator-text" dir="auto">
        {text}
      </span>
    </>
  )
  const centre = {
    className: 'ds-page-indicator-centre',
    'aria-label': label,
    'aria-live': live ? ('polite' as const) : undefined,
    'data-testid': testId,
  }
  return (
    <div className={classes.join(' ')} style={{ '--ds-pill-max': maxInlineSize } as CSSProperties}>
      <span ref={sizer} className="ds-page-indicator-sizer" aria-hidden="true" />
      {previous && <StepButton step={previous} side="prev" />}
      {onPress ? (
        <button type="button" onClick={onPress} {...centre}>
          {content}
        </button>
      ) : (
        <span role="img" {...centre}>
          {content}
        </span>
      )}
      {next && <StepButton step={next} side="next" />}
    </div>
  )
}
