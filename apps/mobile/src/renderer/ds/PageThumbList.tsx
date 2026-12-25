// The page pictures of a long document (PageThumbGrid's look): only the cells near what the list
// shows are mounted, so a document of thousands of pages opens it at once and a page change
// touches two cells. The list lives in a scroller of the caller's (a docked panel, a sheet).
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

export interface PageThumbListProps {
  readonly count: number
  /** Index of the page on screen; null when it is not known. The list keeps it in sight. */
  readonly current: number | null
  readonly onPick: (index: number) => void
  /** Identity of a cell's page, so a page that moves takes its picture along. */
  readonly cellKey: (index: number) => string | number
  /** The picture of a page. Making it, and making it late, is the caller's. */
  readonly renderThumb: (index: number) => ReactNode
  /** Text under the picture, one line. */
  readonly caption: (index: number) => string
  /** Spoken name of a cell. */
  readonly cellLabel: (index: number) => string
  /** A short remark laid over the picture (a page about to go or to move); part of the name. */
  readonly note?: (index: number) => string | undefined
  /** Fades the picture; say why in the note. */
  readonly dimmed?: (index: number) => boolean
  /** Spoken name of the list. */
  readonly label: string
  /** Selector of the element around the list that scrolls it. */
  readonly scroller: string
  readonly testId?: string
}

/** Rows mounted above and below what shows. */
const EXTRA_ROWS = 1
/** A row's height and the scroller's until they are measured (CSS px). */
const ROW_GUESS_PX = 220
const VIEW_GUESS_PX = 880
/** How long the page must rest before the list follows it. */
const FOLLOW_MS = 120
/** The person's own scrolling counts as going on this long after its last step. */
const OWN_SCROLL_MS = 500

interface Range {
  readonly first: number
  readonly last: number
}

interface Shape {
  readonly columns: number
  /** From one row's top to the next. */
  readonly pitch: number
}

interface CellProps {
  readonly index: number
  readonly count: number
  readonly isCurrent: boolean
  readonly tabStop: boolean
  /** Kept only because it holds the focus: laid out of the flow at its own place. */
  readonly keptAt: number | null
  readonly isDimmed: boolean
  readonly caption: string
  readonly label: string
  readonly note: string | undefined
  readonly onPick: (index: number) => void
  readonly renderThumb: (index: number) => ReactNode
}

const Cell = memo(function Cell(props: CellProps) {
  const { index, note, keptAt } = props
  return (
    <li
      className="ds-thumb-item"
      aria-setsize={props.count}
      aria-posinset={index + 1}
      data-kept={keptAt === null ? undefined : 'true'}
      style={keptAt === null ? undefined : { top: `calc(var(--m-space-2) + ${keptAt}px)` }}
    >
      <button
        type="button"
        className="ds-thumb-cell"
        data-index={index}
        data-hidden={props.isDimmed ? 'true' : undefined}
        aria-current={props.isCurrent ? 'page' : undefined}
        aria-label={note ? `${props.label}, ${note}` : props.label}
        tabIndex={props.tabStop ? 0 : -1}
        onClick={() => props.onPick(index)}
      >
        <span className="ds-thumb-frame">{props.renderThumb(index)}</span>
        {note && <span className="ds-thumb-note">{note}</span>}
        <span className="ds-thumb-caption">{props.caption}</span>
      </button>
    </li>
  )
})

export function PageThumbList({
  count,
  current,
  onPick,
  cellKey,
  renderThumb,
  caption,
  cellLabel,
  note,
  dimmed,
  label,
  scroller,
  testId,
}: PageThumbListProps) {
  const listRef = useRef<HTMLUListElement | null>(null)
  const [shape, setShape] = useState<Shape>({ columns: 1, pitch: ROW_GUESS_PX })
  const shapeRef = useRef(shape)
  const [range, setRange] = useState<Range>(() => {
    const at = current ?? 0
    return { first: Math.max(0, at - 1), last: at + 1 }
  })
  /** The cell with the keyboard's focus; it stays mounted wherever the list scrolls. */
  const [focused, setFocused] = useState<number | null>(null)
  const wantFocus = useRef<number | null>(null)
  const countRef = useRef(count)
  countRef.current = count
  /** The person's hand on the list: a finger down, or a scroll the list did not make. */
  const hand = useRef({
    touched: new Set<EventTarget>(),
    liftedAt: -Infinity,
    scrolledAt: -Infinity,
    ownTop: -1,
  })
  /** Where the list goes once its height is right: it opens with the current page in the middle. */
  const place = useRef<{ index: number; centre: boolean } | null>(
    current === null ? null : { index: current, centre: true },
  )

  const scrollerOf = useCallback(
    () => listRef.current?.closest<HTMLElement>(scroller) ?? null,
    [scroller],
  )

  /** Where the first row starts in the scroller's content. */
  const listTop = useCallback((box: HTMLElement) => {
    const list = listRef.current
    if (!list) return 0
    return list.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
  }, [])

  const updateRange = useCallback(() => {
    const box = scrollerOf()
    if (!box) return
    const { columns, pitch } = shapeRef.current
    const from = box.scrollTop - listTop(box)
    const rows = Math.ceil(countRef.current / columns)
    const topRow = Math.min(Math.max(0, Math.floor(from / pitch)), Math.max(0, rows - 1))
    const endRow = Math.floor((from + (box.clientHeight || VIEW_GUESS_PX)) / pitch)
    const first = Math.max(0, topRow - EXTRA_ROWS) * columns
    const last = (Math.max(topRow, endRow) + EXTRA_ROWS + 1) * columns - 1
    setRange((prev) => (prev.first === first && prev.last === last ? prev : { first, last }))
  }, [listTop, scrollerOf])

  const scrollBox = useCallback(
    (box: HTMLElement, top: number) => {
      box.scrollTop = Math.max(0, top)
      hand.current.ownTop = box.scrollTop
      updateRange()
    },
    [updateRange],
  )

  /** Brings a cell into sight, with the row next to it when there is room. */
  const reveal = useCallback(
    (index: number, centre = false) => {
      const box = scrollerOf()
      if (!box) return
      const { columns, pitch } = shapeRef.current
      const view = box.clientHeight || VIEW_GUESS_PX
      const top = listTop(box) + Math.floor(index / columns) * pitch
      const room = Math.max(0, (view - pitch) / 2)
      const margin = centre ? room : Math.min(room, pitch / 2)
      if (centre || top - margin < box.scrollTop) scrollBox(box, top - margin)
      else if (top + pitch + margin > box.scrollTop + view)
        scrollBox(box, top + pitch + margin - view)
    },
    [listTop, scrollBox, scrollerOf],
  )

  /** Reads the columns and the row height from the page; true when they changed. */
  const measure = useCallback((): boolean => {
    const list = listRef.current
    const cell = list?.querySelector<HTMLElement>('.ds-thumb-item:not([data-kept])')
    if (!list || !cell || cell.offsetHeight === 0) return false
    const style = getComputedStyle(list)
    const columns = style.gridTemplateColumns.split(' ').filter((track) => /\d/.test(track)).length
    const next: Shape = {
      columns: Math.max(1, columns),
      pitch: cell.offsetHeight + (parseFloat(style.rowGap) || 0),
    }
    const old = shapeRef.current
    if (old.columns === next.columns && Math.abs(old.pitch - next.pitch) < 0.5) return false
    shapeRef.current = next
    setShape(next)
    return true
  }, [])

  // a new row height is drawn first: the list cannot scroll further than it is high
  useLayoutEffect(() => {
    if (measure()) return
    const box = scrollerOf()
    const at = place.current
    place.current = null
    if (!at || !box) updateRange()
    else if (at.centre) reveal(at.index, true)
    else scrollBox(box, listTop(box) + Math.floor(at.index / shape.columns) * shape.pitch)
  }, [listTop, measure, reveal, scrollBox, scrollerOf, shape, updateRange])

  // the scroller moved or changed its size
  useEffect(() => {
    const box = scrollerOf()
    if (!box) return
    const state = hand.current
    const onScroll = () => {
      if (Math.abs(box.scrollTop - state.ownTop) > 1) {
        state.scrolledAt = performance.now()
        state.ownTop = -1
      }
      updateRange()
    }
    // a cell can leave the list under the finger that scrolls it: its end reaches only the cell
    const onTouchEnd = (e: Event) => {
      const cell = e.currentTarget!
      if ((e as TouchEvent).targetTouches.length > 0) return
      state.touched.delete(cell)
      state.liftedAt = performance.now()
      cell.removeEventListener('touchend', onTouchEnd)
      cell.removeEventListener('touchcancel', onTouchEnd)
    }
    const onTouchStart = (e: TouchEvent) => {
      if (!e.target) return
      state.touched.add(e.target)
      e.target.addEventListener('touchend', onTouchEnd)
      e.target.addEventListener('touchcancel', onTouchEnd)
    }
    const onResize = () => {
      const { columns, pitch } = shapeRef.current
      const topRow = Math.max(0, Math.round((box.scrollTop - listTop(box)) / pitch))
      if (measure()) place.current ??= { index: topRow * columns, centre: false }
      else updateRange()
    }
    const passive = { passive: true } as const
    box.addEventListener('scroll', onScroll, passive)
    box.addEventListener('touchstart', onTouchStart, passive)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    observer?.observe(box)
    return () => {
      box.removeEventListener('scroll', onScroll)
      box.removeEventListener('touchstart', onTouchStart)
      observer?.disconnect()
    }
  }, [listTop, measure, scrollerOf, updateRange])

  useLayoutEffect(() => updateRange(), [count, updateRange])

  // follows the page on screen: once the person's hand has gone from the list, and not away from
  // where they scrolled it since
  const followed = useRef(current)
  useEffect(() => {
    if (current === null || current === followed.current) return
    const changedAt = performance.now()
    let waited = false
    const follow = () => {
      const { touched, liftedAt, scrolledAt } = hand.current
      if (scrolledAt > changedAt) {
        followed.current = current
        return
      }
      const lastAt = waited ? Math.max(liftedAt, scrolledAt) : scrolledAt
      const rest = touched.size > 0 ? OWN_SCROLL_MS : lastAt + OWN_SCROLL_MS - performance.now()
      if (rest > 0) {
        waited = true
        timer = setTimeout(follow, rest)
        return
      }
      followed.current = current
      reveal(current)
    }
    let timer = setTimeout(follow, FOLLOW_MS)
    return () => clearTimeout(timer)
  }, [current, reveal])

  useLayoutEffect(() => {
    const index = wantFocus.current
    if (index === null) return
    const cell = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    if (!cell) return
    wantFocus.current = null
    cell.focus({ preventScroll: true })
  })

  // one Tab stop for the whole list; the arrows go from cell to cell
  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const at = Number((e.target as HTMLElement).closest<HTMLElement>('[data-index]')?.dataset.index)
    if (!Number.isInteger(at) || e.ctrlKey || e.altKey || e.metaKey) return
    const { columns } = shapeRef.current
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const side = rtl ? -1 : 1
    const step: Partial<Record<string, number>> = {
      ArrowDown: at + columns,
      ArrowUp: at - columns,
      ArrowRight: at + side,
      ArrowLeft: at - side,
      Home: 0,
      End: count - 1,
    }
    const wanted = step[e.key]
    if (wanted === undefined) return
    e.preventDefault()
    const next = Math.min(Math.max(0, wanted), count - 1)
    wantFocus.current = next
    setFocused(next)
    reveal(next)
  }

  const { columns, pitch } = shape
  const first = Math.min(range.first, Math.max(0, count - 1))
  const last = Math.min(range.last, count - 1)
  const shown = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i)
  const kept = focused !== null && focused < count && (focused < first || focused > last)
  // in page order, so the cell with the focus is never moved in the document (that drops it)
  const mounted = !kept ? shown : focused < first ? [focused, ...shown] : [...shown, focused]
  const tabStop =
    focused !== null && focused < count
      ? focused
      : current !== null && current >= first && current <= last
        ? current
        : Math.min(first + (first > 0 ? EXTRA_ROWS * columns : 0), last)
  const before = Math.floor(first / columns) * pitch
  const after =
    Math.max(0, Math.ceil(count / columns) - 1 - Math.floor(Math.max(0, last) / columns)) * pitch

  return (
    <ul
      ref={listRef}
      // a list without markers is no list to some screen readers unless it says so
      role="list"
      className="ds-thumb-grid ds-thumb-window"
      style={
        { '--ds-thumb-before': `${before}px`, '--ds-thumb-after': `${after}px` } as CSSProperties
      }
      aria-label={label}
      data-testid={testId}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const at = (e.target as HTMLElement).closest<HTMLElement>('[data-index]')?.dataset.index
        if (at !== undefined) setFocused(Number(at))
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null)
      }}
    >
      {mounted.map((index) => (
        <Cell
          key={cellKey(index)}
          index={index}
          count={count}
          isCurrent={index === current}
          tabStop={index === tabStop}
          keptAt={index < first || index > last ? Math.floor(index / columns) * pitch : null}
          isDimmed={dimmed?.(index) ?? false}
          caption={caption(index)}
          label={cellLabel(index)}
          note={note?.(index)}
          onPick={onPick}
          renderThumb={renderThumb}
        />
      ))}
    </ul>
  )
}
