import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { floatingRowLayout, type FloatingRowDecision } from './floatingRowLayout'

/**
 * Whether the floating parts are seen. 'busy-only' fades all but a tool that is working
 * (the AI circle). Faded parts let touches through but stay focusable and spoken, and
 * keyboard focus inside them shows them again.
 */
export type FloatingVisibility = 'shown' | 'hidden' | 'busy-only'

export interface FloatingRowState extends FloatingRowDecision {
  /** CSS length to keep free at the end of the document: rows, bottom inset, safe area. */
  readonly reservedBlockSize: string
  /** The same in pixels, for documents in their own frame; 0 until measured. */
  readonly reservedPx: number
  readonly visibility: FloatingVisibility
}

interface ToolsSize {
  readonly labelled: number
  readonly compact: number
}
interface PillSize {
  readonly row: 'shared' | 'own'
  readonly max: number
}
interface Registry {
  readonly wide: boolean
  readonly setTools: (id: string, size: ToolsSize | null) => void
  readonly setPill: (id: string, size: PillSize | null) => void
}

const OUTSIDE: FloatingRowState = {
  pillRaised: false,
  labelsHidden: false,
  toolsScroll: false,
  reservedRows: 0,
  reservedBlockSize: '0px',
  reservedPx: 0,
  visibility: 'shown',
}

const StateContext = createContext<FloatingRowState>(OUTSIDE)
const RegistryContext = createContext<Registry | null>(null)

/** What the floating row decided; the resting values outside a FloatingRow. */
export function useFloatingRow(): FloatingRowState {
  return useContext(StateContext)
}

const boxSize = (el: Element | null) => el?.getBoundingClientRect() ?? { width: 0, height: 0 }

/** Runs `measure` now, whenever `deps` change and whenever a watched box changes its size. */
function useMeasure(
  watched: ReadonlyArray<RefObject<HTMLElement | null>>,
  measure: () => void,
  deps: readonly unknown[],
): void {
  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    for (const ref of watched) if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
    // the callers list what their measurement reads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

// A part that is drawn counts as present even while its box has no size yet.
const present = (width: number) => Math.max(1, Math.ceil(width))

/** For FloatingTools: reports both widths of the largest set. Null outside a row. */
export function useToolsRegistration(
  full: RefObject<HTMLElement | null>,
  compact: RefObject<HTMLElement | null>,
  /** Changes whenever the measured set changes; empty when there are no tools. */
  setKey: string,
): boolean {
  const id = useId()
  const registry = useContext(RegistryContext)
  const setTools = registry?.setTools
  const wide = registry?.wide ?? false
  useMeasure(
    [full, compact],
    () => {
      if (!setTools) return
      setTools(
        id,
        setKey === ''
          ? null
          : {
              labelled: present(boxSize(full.current).width),
              compact: present(boxSize(compact.current).width),
            },
      )
    },
    // the measured boxes come and go with `wide`
    [setTools, id, setKey, wide],
  )
  useLayoutEffect(() => () => setTools?.(id, null), [setTools, id])
  return wide
}

/** For PageIndicator: reports its row and its fixed maximum width. */
export function usePillRegistration(
  sizer: RefObject<HTMLElement | null>,
  row: 'shared' | 'own',
  maxInlineSize: string,
): void {
  const id = useId()
  const setPill = useContext(RegistryContext)?.setPill
  useMeasure([sizer], () => setPill?.(id, { row, max: present(boxSize(sizer.current).width) }), [
    setPill,
    id,
    row,
    maxInlineSize,
  ])
  useLayoutEffect(() => () => setPill?.(id, null), [setPill, id])
}

type Sizes<T> = Readonly<Record<string, T>>

function withSize<T extends object>(all: Sizes<T>, id: string, size: T | null): Sizes<T> {
  const old = all[id]
  if (size === null) {
    if (!old) return all
    const rest = { ...all }
    delete rest[id]
    return rest
  }
  const same =
    old && (Object.keys(size) as Array<keyof T>).every((name) => old[name] === size[name])
  return same ? all : { ...all, [id]: size }
}

export interface FloatingRowProps {
  /** The document area and its floating parts. */
  readonly children: ReactNode
  /** 840 px and up: the view tools are in the header, only the pill floats and nothing hides. */
  readonly wide?: boolean
  readonly visibility?: FloatingVisibility
  readonly testId?: string
}

/**
 * The document area whose bottom edge FloatingTools and PageIndicator share. Wrap it around
 * the area that is left for the document (an AI panel beside it stays outside); the parts
 * may be rendered anywhere below it, and `--ds-floating-reserved` / useFloatingRow() tell
 * the document how much to keep free at its end.
 */
export function FloatingRow({
  children,
  wide = false,
  visibility = 'shown',
  testId,
}: FloatingRowProps) {
  const track = useRef<HTMLSpanElement | null>(null)
  const [tools, setToolSizes] = useState<Sizes<ToolsSize>>({})
  const [pills, setPillSizes] = useState<Sizes<PillSize>>({})
  const [area, setArea] = useState({ available: 0, gap: 0, reservedPx: 0 })

  const setTools = useCallback(
    (id: string, size: ToolsSize | null) => setToolSizes((all) => withSize(all, id, size)),
    [],
  )
  const setPill = useCallback(
    (id: string, size: PillSize | null) => setPillSizes((all) => withSize(all, id, size)),
    [],
  )
  const registry = useMemo(() => ({ wide, setTools, setPill }), [wide, setTools, setPill])

  const toolList = wide ? [] : Object.values(tools)
  const shared = Object.values(pills).filter((pill) => pill.row === 'shared')
  const { pillRaised, labelsHidden, toolsScroll, reservedRows } = floatingRowLayout({
    row: shared.length > 0 ? 'shared' : 'own',
    available: area.available,
    labelledTools: Math.max(0, ...toolList.map((size) => size.labelled)),
    compactTools: Math.max(0, ...toolList.map((size) => size.compact)),
    pillMax: Math.max(0, ...shared.map((pill) => pill.max)),
    gap: area.gap,
  })

  useMeasure(
    [track],
    () => {
      const el = track.current
      if (!el) return
      const { width, height } = boxSize(el)
      const next = {
        available: Math.floor(width),
        gap: Number.parseFloat(getComputedStyle(el).columnGap) || 0,
        reservedPx: Math.ceil(height),
      }
      setArea((old) =>
        old.available === next.available &&
        old.gap === next.gap &&
        old.reservedPx === next.reservedPx
          ? old
          : next,
      )
    },
    [reservedRows],
  )

  const seen = wide ? 'shown' : visibility
  const reservedPx = reservedRows === 0 ? 0 : area.reservedPx
  const state = useMemo<FloatingRowState>(
    () => ({
      pillRaised,
      labelsHidden,
      toolsScroll,
      reservedRows,
      reservedBlockSize: reservedRows === 0 ? '0px' : 'var(--ds-floating-reserved)',
      reservedPx,
      visibility: seen,
    }),
    [pillRaised, labelsHidden, toolsScroll, reservedRows, reservedPx, seen],
  )

  return (
    <RegistryContext.Provider value={registry}>
      <StateContext.Provider value={state}>
        <div
          className="ds-floating-row"
          data-rows={reservedRows}
          data-visibility={seen}
          data-testid={testId}
        >
          {children}
          <span ref={track} className="ds-floating-row-track" aria-hidden="true" />
        </div>
      </StateContext.Provider>
    </RegistryContext.Provider>
  )
}
