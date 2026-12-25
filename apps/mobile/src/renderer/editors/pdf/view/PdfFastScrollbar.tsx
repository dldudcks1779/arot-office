import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { fastScrollFraction, fastScrollPage, type PdfPageLayout } from './layout'

const HIDE_AFTER_MS = 900

interface Props {
  readonly scrollRef: RefObject<HTMLDivElement | null>
  readonly scrollId: string
  readonly layout: PdfPageLayout
  readonly viewportHeight: number
  readonly label: string
  readonly pageLabel: (page: number, count: number) => string
  readonly onScrubChange: (scrubbing: boolean) => void
}

export function PdfFastScrollbar({
  scrollRef,
  scrollId,
  layout,
  viewportHeight,
  label,
  pageLabel,
  onScrubChange,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; grabOffset: number } | null>(null)
  const [position, setPosition] = useState({ top: 0, range: 0 })
  const [shown, setShown] = useState(false)
  const [dragging, setDragging] = useState(false)
  const hideTimer = useRef<number | undefined>(undefined)

  const reveal = useCallback(() => {
    window.clearTimeout(hideTimer.current)
    setShown(true)
    hideTimer.current = window.setTimeout(() => setShown(false), HIDE_AFTER_MS)
  }, [])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const top = el.scrollTop
      const range = el.scrollHeight - el.clientHeight
      setPosition((prev) => (prev.top === top && prev.range === range ? prev : { top, range }))
    }
    const onScroll = () => {
      update()
      reveal()
    }
    update()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [layout, viewportHeight, scrollRef, reveal])

  useLayoutEffect(() => {
    return () => {
      window.clearTimeout(hideTimer.current)
      if (drag.current) onScrubChange(false)
    }
  }, [onScrubChange])

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current
    const el = scrollRef.current
    const track = trackRef.current?.getBoundingClientRect()
    if (!active || active.pointerId !== event.pointerId || !el || !track) return
    const thumbHeight = event.currentTarget.getBoundingClientRect().height
    const fraction = fastScrollFraction(
      event.clientY - track.top - active.grabOffset,
      track.height - thumbHeight,
    )
    const range = el.scrollHeight - el.clientHeight
    el.scrollTop = fraction * range
    setPosition({ top: el.scrollTop, range })
  }

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    setDragging(false)
    onScrubChange(false)
    reveal()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el || drag.current) return
    const range = el.scrollHeight - el.clientHeight
    const top = el.scrollTop
    const screen = el.clientHeight
    const targets: Record<string, number> = {
      ArrowUp: top - screen / 8,
      ArrowDown: top + screen / 8,
      PageUp: top - screen,
      PageDown: top + screen,
      Home: 0,
      End: range,
    }
    if (!Object.hasOwn(targets, event.key)) return
    event.preventDefault()
    el.scrollTop = Math.max(0, Math.min(targets[event.key]!, range))
  }

  const progress = fastScrollFraction(position.top, position.range)
  const page = fastScrollPage(layout, position.top, viewportHeight, position.range) + 1
  const count = layout.tops.length
  return (
    <div ref={trackRef} className="m-pdf-fast-scroll-track">
      <div
        className="m-pdf-fast-scroll-thumb"
        style={{ '--pdf-scroll-progress': progress } as CSSProperties}
        data-visible={shown || dragging}
        data-testid="pdf-fast-scrollbar"
        role="scrollbar"
        tabIndex={0}
        aria-label={label}
        aria-controls={scrollId}
        aria-orientation="vertical"
        aria-valuenow={Math.round(progress * 100)}
        aria-valuetext={pageLabel(page, count)}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return
          event.preventDefault()
          const thumb = event.currentTarget
          thumb.setPointerCapture(event.pointerId)
          drag.current = {
            pointerId: event.pointerId,
            grabOffset: event.clientY - thumb.getBoundingClientRect().top,
          }
          onScrubChange(true)
          setDragging(true)
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        {dragging && (
          <span className="m-pdf-fast-scroll-page" aria-hidden="true" dir="ltr">
            {page} / {count}
          </span>
        )}
      </div>
    </div>
  )
}
