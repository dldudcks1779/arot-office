// The opening placeholder of both readers (design system 5.12): the DocSkeleton look, with the
// wait counted from when the document started opening. The kind file shows it while the reading
// screen's code loads and the screen shows it again after, so a wait of its own (DocSkeleton)
// would start twice. Small on purpose: it is drawn before any engine code is there.
import { DocSkeleton, PROGRESS_DELAY_MS } from '../../../ds'
import './readerOpening.css'

export interface ReaderOpeningProps {
  /** When the document started opening, on the clock `now` reads. */
  readonly since: number
  readonly now: () => number
  readonly label: string
  /** Opening shorter than this shows nothing. */
  readonly delayMs?: number
  readonly shape?: 'page' | 'slide'
  readonly testId: string
}

export function ReaderOpening({
  since,
  now,
  label,
  delayMs = PROGRESS_DELAY_MS,
  shape = 'page',
  testId,
}: ReaderOpeningProps) {
  return (
    <div className="reader-opening" aria-busy="true">
      <DocSkeleton
        active
        since={since}
        now={now}
        label={label}
        delayMs={delayMs}
        shape={shape}
        testId={testId}
      />
    </div>
  )
}
