// What the EPUB reading screen has on the floating row (design system 5.4, 5.8). The screen
// draws the shell itself, so these parts below the shell are its way to the row.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import {
  PageIndicator,
  useFloatingReporter,
  useFloatingRow,
  type FloatingReporter,
  type PageStep,
} from '../../../ds'
import { scrollProgress, type ScrollAxis } from './scrollAxis'

export function EpubFloating({
  reporterRef,
  scrolled,
  axis,
  onEndRoom,
}: {
  readonly reporterRef: RefObject<FloatingReporter | null>
  /** The chapter in the scroll mode; null where pages are turned. */
  readonly scrolled: Document | null
  readonly axis: ScrollAxis
  /** Pixels to keep free at the end of a scrolled chapter. */
  readonly onEndRoom: (px: number) => void
}): null {
  const reporter = useFloatingReporter()
  const { reservedPx } = useFloatingRow()
  useLayoutEffect(() => {
    reporterRef.current = reporter
  }, [reporter, reporterRef])
  const roomRef = useRef(reservedPx)
  useLayoutEffect(() => {
    roomRef.current = reservedPx
    onEndRoom(reservedPx)
    reporter.refresh()
  }, [onEndRoom, reporter, reservedPx])
  // turned pages attach nothing: their middle tap shows and hides
  useEffect(() => {
    if (!scrolled) return
    return reporter.attach(scrolled, {
      // the screen tells a selection from a search hit
      selection: 'reported',
      // a chapter that scrolls only into the room has nothing more to read
      progress: (scroller) => scrollProgress(scroller, axis, roomRef.current),
      isBlank: (target) => !target.closest('a, area, [href]'),
    })
  }, [axis, reporter, scrolled])
  return null
}

/** The page pill: the arrows follow the book, the middle opens the contents. */
export function EpubPositionLine({
  tappedAway,
  chapterName,
  chapterShown,
  where,
  maxInlineSize,
  left,
  right,
  onContents,
}: {
  /** Hidden by the middle tap in a wide window, where the row itself never hides. */
  readonly tappedAway: boolean
  readonly chapterName: string
  /** Phones have no room for the name; it is spoken there all the same. */
  readonly chapterShown: boolean
  readonly where: string
  readonly maxInlineSize: string | undefined
  readonly left: PageStep
  readonly right: PageStep
  readonly onContents: () => void
}) {
  const hidden = useFloatingRow().visibility !== 'shown' || tappedAway
  return (
    <div
      className="epub-reader-line"
      data-hidden={hidden ? 'true' : undefined}
      data-testid="epub-position-line"
    >
      <PageIndicator
        text={<span data-testid="epub-where">{where}</span>}
        detail={
          chapterShown ? <span data-testid="epub-chapter-name">{chapterName}</span> : undefined
        }
        label={`${chapterName}, ${where}`}
        maxInlineSize={maxInlineSize}
        onPress={onContents}
        steps="physical"
        previous={left}
        next={right}
        live
        testId="epub-position"
      />
    </div>
  )
}
