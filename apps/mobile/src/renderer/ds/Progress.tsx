import { useEffect, useState } from 'react'
import { PROGRESS_DELAY_MS } from './sizes'

/** When a wait began, for a wait that several parts draw one after another. */
export interface WaitStart {
  readonly since: number
  /** The clock `since` was read from. */
  readonly now: () => number
}

/**
 * True once `delayMs` has passed while `active` stays true; false again when it ends. The
 * time counts from `start`, or from the first render when left out.
 */
export function useDelayedVisible(
  active: boolean,
  delayMs: number = PROGRESS_DELAY_MS,
  start?: WaitStart,
): boolean {
  const since = start?.since
  const now = start?.now
  const left = () => (since === undefined || !now ? delayMs : Math.max(0, since + delayMs - now()))
  const [visible, setVisible] = useState(() => active && left() === 0)
  useEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }
    const timer = setTimeout(() => setVisible(true), left())
    return () => clearTimeout(timer)
    // `left` only reads the values listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, delayMs, since, now])
  return active && visible
}

export interface SpinnerProps {
  /** Spoken name of what is loading. */
  readonly label: string
  /** Show without the 300 ms delay (inside a button that is already busy). */
  readonly immediate?: boolean
  readonly size?: 's' | 'm'
}

/** Turning circle, shown only when the wait lasts longer than 300 ms. */
export function Spinner({ label, immediate = false, size = 'm' }: SpinnerProps) {
  const delayed = useDelayedVisible(!immediate)
  if (!immediate && !delayed) return null
  return (
    <span
      className={`mobile-spinner ds-spinner ds-spinner-${size}`}
      role="progressbar"
      aria-busy="true"
      aria-label={label}
      data-testid="ds-spinner"
    />
  )
}

export interface LinearProgressProps {
  /** Spoken name of the work. */
  readonly label: string
  /** 0 to 1; leave out when the amount is unknown (flowing bar). */
  readonly value?: number
}

/** Progress bar for work inside a sheet or a step screen (pair it with a Stop button). */
export function LinearProgress({ label, value }: LinearProgressProps) {
  const known = typeof value === 'number' && Number.isFinite(value)
  const ratio = known ? Math.min(1, Math.max(0, value as number)) : 0
  return (
    <div
      className={known ? 'ds-progress' : 'ds-progress ds-progress-flowing'}
      role="progressbar"
      aria-label={label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(ratio * 100) : undefined}
      data-testid="ds-progress"
    >
      <span className="ds-progress-fill" style={known ? { width: `${ratio * 100}%` } : undefined} />
    </div>
  )
}

export interface DocSkeletonProps {
  /** Spoken and shown progress text ("Opening…"), given by the caller's strings. */
  readonly label: string
  /** Keep showing while the document opens. */
  readonly active: boolean
  /**
   * When opening began, on the clock of `now`: placeholders drawn one after another (code
   * loading, reading, laying out) then show as one.
   */
  readonly since?: number
  readonly now?: () => number
  readonly delayMs?: number
  readonly shape?: 'page' | 'slide'
  readonly testId?: string
}

const wallClock = () => Date.now()

/** Page-shaped placeholder where the document will be, after 300 ms of opening. */
export function DocSkeleton({
  label,
  active,
  since,
  now = wallClock,
  delayMs = PROGRESS_DELAY_MS,
  shape = 'page',
  testId = 'ds-doc-skeleton',
}: DocSkeletonProps) {
  const visible = useDelayedVisible(
    active,
    delayMs,
    since === undefined ? undefined : { since, now },
  )
  if (!visible) return null
  return (
    <div className="ds-doc-skeleton" data-shape={shape} role="status" data-testid={testId}>
      <div className="ds-doc-skeleton-page" aria-hidden="true">
        <span className="ds-doc-skeleton-line ds-doc-skeleton-title" />
        <span className="ds-doc-skeleton-line" />
        <span className="ds-doc-skeleton-line" />
        <span className="ds-doc-skeleton-line ds-doc-skeleton-short" />
      </div>
      <p className="mobile-muted">{label}</p>
    </div>
  )
}
