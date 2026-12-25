import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import type { Lang } from '@genoffice/i18n'
import { createTauriMobileTransport } from '@genoffice/mobile-bridge/transport'
import type { PDFPageProxy } from 'pdfjs-dist'
import {
  geomDispSize,
  pdfRectToCss,
  quadToRect,
} from '../../../../../../pdf/src/renderer/annotations'
import { IconMore } from '../../../components/MobileIcons'
import { IconChevronPrevious } from '../../../components/icons/sheets'
import {
  iconPx,
  SelectionLayer,
  SelectionHandles,
  SelectionMenu,
  useFloatingRow,
  useFloatingReporter,
  type SelectionMenuAction,
} from '../../../ds'
import { hwpSelectionLabels } from '../../../i18n/hwpSelection'
import { translateMobile } from '../../../i18n/strings'
import { useBackLayer } from '../../../shell/backStack'
import {
  selectionMenuAnchor,
  visibleSelectionEdge,
  type PageSelectionLayout,
} from '../../hwpPageSelectionModel'
import { selectionQuads, textRunsOf, type TextRun } from '../features/annot/textRuns'
import type { PdfPageLayout } from './layout'
import type { PageGeom, PdfOpenedDocument } from './model'
import { pageTouches } from './pagePresses'
import {
  allTextRange,
  clientToPdf,
  extendWord,
  moveSelectionEdge,
  rangeText,
  selectionCaret,
  selectionEdge,
  selectionMenuTop,
  wordAt,
  type PdfSelectionAction,
  type PdfTextRange,
} from './textSelectionModel'

const HOLD_MS = 460
/** How long a still press waits before it selects a word (writing from view mode waits as long). */
export const PDF_TEXT_HOLD_MS = HOLD_MS
const MOVE_SLOP = 10
const transport = createTauriMobileTransport()

export interface PdfSelectionOptions {
  readonly lang: Lang
  readonly enabled: boolean
  readonly modeKey: string
  /**
   * Without `moreActions`: the menu is [Copy][Select all] then these. With them: one
   * line [Copy], these, [More]; [More] turns it in place into [Back][Select all] and
   * `moreActions`.
   */
  readonly actions?: readonly PdfSelectionAction[]
  readonly moreActions?: readonly PdfSelectionAction[]
  /** Called when a long-press lands on a page that has no selectable text layer. */
  readonly onNoTextAtHold?: () => void
  /** A pen's long press selects too (view mode: a pen held on text picks it, spec S4). */
  readonly pen?: boolean
  /** A pen's long press found a word (true) or none (false). */
  readonly onPenHold?: (pointerId: number, word: boolean) => void
}

interface Selection {
  readonly pageIndex: number
  readonly runs: readonly TextRun[]
  readonly range: PdfTextRange
  readonly all?: ReadonlyMap<number, Pick<Selection, 'runs' | 'range'>>
}

interface Props {
  scrollRef: RefObject<HTMLDivElement | null>
  model: PdfOpenedDocument
  layout: PdfPageLayout
  /** The viewer's own page geometry (unsaved rotation and margin included). */
  geomOf: (pageIndex: number) => PageGeom
  options: PdfSelectionOptions
}

function pageElement(scroll: HTMLElement, pageIndex: number): HTMLElement | null {
  return scroll.querySelector(`.m-pdf-page[data-page="${pageIndex}"][data-rendered="true"]`)
}

async function readPageTextRuns(page: PDFPageProxy): Promise<TextRun[]> {
  if (Symbol.asyncIterator in ReadableStream.prototype) {
    const { items, styles } = await page.getTextContent()
    return textRunsOf(items, styles)
  }

  // PDF.js getTextContent async-iterates the stream, which some WKWebViews cannot do.
  type Content = Awaited<ReturnType<PDFPageProxy['getTextContent']>>
  const items: Content['items'] = []
  const styles: Content['styles'] = Object.create(null)
  const reader = (page.streamTextContent() as ReadableStream<Content>).getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      items.push(...value.items)
      Object.assign(styles, value.styles)
    }
  } finally {
    reader.releaseLock()
  }
  return textRunsOf(items, styles)
}

export function PdfTextSelection({ scrollRef, model, layout, geomOf, options }: Props) {
  const { enabled, modeKey, lang } = options
  const [selection, setSelection] = useState<Selection | null>(null)
  const [menuVisible, setMenuVisible] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [revision, setRevision] = useState(0)
  const [dragging, setDragging] = useState<'start' | 'end' | null>(null)
  const [visual, setVisual] = useState<{
    readonly layout: PageSelectionLayout | null
    readonly width: number
    readonly height: number
    readonly highlights: CSSProperties[]
  } | null>(null)
  const [menuSize, setMenuSize] = useState({ width: 0, height: 48 })
  const menuRef = useRef<HTMLDivElement>(null)
  const current = useRef<Selection | null>(null)
  const generation = useRef(0)
  const runCache = useRef(new Map<number, Promise<readonly TextRun[]>>())
  const grip = useRef<{ id: number; edge: 'start' | 'end'; dx: number; dy: number } | null>(null)
  const geometry = useRef(geomOf)
  geometry.current = geomOf
  const noTextRef = useRef(options.onNoTextAtHold)
  noTextRef.current = options.onNoTextAtHold
  const penRef = useRef({ on: options.pen === true, onHold: options.onPenHold })
  penRef.current = { on: options.pen === true, onHold: options.onPenHold }

  const publish = useCallback((next: Selection | null) => {
    current.current = next
    setSelection(next)
    // a new selection, or none, starts on the menu's first line
    setExpanded(false)
  }, [])
  const clear = useCallback(() => {
    generation.current += 1
    grip.current = null
    setDragging(null)
    setMenuVisible(false)
    publish(null)
  }, [publish])
  useBackLayer(enabled && selection !== null, clear)
  const floating = useFloatingReporter()
  const { visibility, reservedPx } = useFloatingRow()
  const selecting = enabled && selection !== null
  useEffect(() => {
    if (!selecting) return
    floating.selecting(true)
    return () => floating.selecting(false)
  }, [floating, selecting])

  const readRuns = useCallback(
    async (pageIndex: number): Promise<readonly TextRun[]> => {
      if (model.failedPages.has(pageIndex + 1)) return []
      try {
        return await readPageTextRuns(await model.proxy.getPage(pageIndex + 1))
      } catch {
        return []
      }
    },
    [model],
  )
  const loadRuns = useCallback(
    (pageIndex: number) => {
      const cache = runCache.current
      const loaded = cache.get(pageIndex)
      if (loaded) return loaded
      const oldest = cache.keys().next().value
      if (cache.size >= 5 && oldest !== undefined) cache.delete(oldest)
      const next = readRuns(pageIndex)
      cache.set(pageIndex, next)
      return next
    },
    [readRuns],
  )

  useLayoutEffect(() => {
    clear()
  }, [clear, enabled, modeKey])

  useEffect(() => {
    const surface = scrollRef.current
    if (!enabled || !surface) return
    interface Press {
      id: number
      pageIndex: number
      x: number
      y: number
      latestX: number
      latestY: number
      startedAt: number
      held: boolean
      word: PdfTextRange | null
    }
    let press: Press | null = null
    let timer: ReturnType<typeof setTimeout>
    let suppressUntil = 0
    let frame = 0
    const cancel = () => {
      clearTimeout(timer)
      press = null
    }
    const extend = (p: Press) => {
      const active = current.current
      const page = pageElement(surface, p.pageIndex)
      if (!p.word || !active || !page) return
      const geom = geometry.current(p.pageIndex)
      const at = clientToPdf(geom, page.getBoundingClientRect(), p.latestX, p.latestY)
      const caret = selectionCaret(active.runs, ...at)
      if (caret) publish({ ...active, range: extendWord(p.word, caret) })
    }
    const down = (event: PointerEvent) => {
      suppressUntil = 0
      if (press?.held && event.isPrimary === false) clear()
      cancel()
      generation.current += 1
      const target = event.target as HTMLElement
      const pen = event.pointerType === 'pen' && penRef.current.on
      if ((event.pointerType !== 'touch' && !pen) || event.isPrimary === false) return
      if (
        target.closest(
          'button:not(.m-pdf-link), input, textarea, [contenteditable], .m-pdf-text-insert-preview, .m-pdf-text-edit-preview',
        )
      )
        return
      const page = target.closest<HTMLElement>('.m-pdf-page[data-rendered="true"]')
      if (!page) return
      if (current.current && target.closest('.m-pdf-annot-surface[data-mode="select"]')) clear()
      const pageIndex = Number(page.dataset.page)
      const p: Press = {
        id: event.pointerId,
        pageIndex,
        x: event.clientX,
        y: event.clientY,
        latestX: event.clientX,
        latestY: event.clientY,
        startedAt: event.timeStamp,
        held: false,
        word: null,
      }
      press = p
      const runs = loadRuns(pageIndex)
      timer = setTimeout(() => {
        p.held = true
        setMenuVisible(false)
        const request = ++generation.current
        const geom = geometry.current(pageIndex)
        const at = clientToPdf(geom, page.getBoundingClientRect(), p.x, p.y)
        void runs.then((list) => {
          if (request !== generation.current || page !== pageElement(surface, pageIndex)) return
          p.word = wordAt(list, ...at)
          if (pen) penRef.current.onHold?.(p.id, p.word !== null)
          if (!p.word) {
            if (list.length === 0) noTextRef.current?.()
            clear()
            return
          }
          publish({ pageIndex, runs: list, range: p.word })
          if (p.latestX !== p.x || p.latestY !== p.y) extend(p)
          setMenuVisible(press !== p)
        })
      }, HOLD_MS)
    }
    const move = (event: PointerEvent) => {
      const p = press
      if (!p || event.pointerId !== p.id) return
      const coalesced = event.getCoalescedEvents?.()
      const samples = coalesced?.length ? coalesced : [event]
      const firstMove = samples.find(
        (sample) => Math.hypot(sample.clientX - p.x, sample.clientY - p.y) > MOVE_SLOP,
      )
      if (firstMove && firstMove.timeStamp - p.startedAt < HOLD_MS) {
        if (p.held) clear()
        cancel()
        return
      }
      p.latestX = event.clientX
      p.latestY = event.clientY
      if (p.held) event.preventDefault()
      if (p.word) extend(p)
    }
    const up = (event: PointerEvent) => {
      const p = press
      if (p && event.pointerId !== p.id) return
      cancel()
      if (event.type === 'pointercancel') {
        if (p?.held) clear()
        return
      }
      if (p?.held && event.timeStamp - p.startedAt >= HOLD_MS) {
        event.preventDefault()
        suppressUntil = Date.now() + 550
        if (p.word) {
          extend(p)
          setMenuVisible(true)
        }
      } else if (p) {
        clear()
      }
    }
    const blockHeldClick = (event: MouseEvent) => {
      if (Date.now() >= suppressUntil) {
        if (event.type === 'click' && current.current) clear()
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const onContextMenu = (event: Event) => {
      if (!(event.target as HTMLElement).closest('textarea, input, [contenteditable]')) {
        event.preventDefault()
      }
    }
    const pinch = (event: TouchEvent) => {
      if (pageTouches(event).length < 2) return
      if (press?.held) clear()
      generation.current += 1
      cancel()
      setMenuVisible(false)
    }
    const holdScroll = (event: TouchEvent) => {
      if (press?.word && pageTouches(event).length === 1 && event.cancelable) event.preventDefault()
    }
    const scroll = () => {
      setMenuVisible(false)
      if (frame || !current.current) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setRevision((n) => n + 1)
      })
    }
    surface.addEventListener('pointerdown', down, true)
    surface.addEventListener('pointermove', move, true)
    surface.addEventListener('pointerup', up, true)
    surface.addEventListener('pointercancel', up, true)
    surface.addEventListener('click', blockHeldClick, true)
    surface.addEventListener('contextmenu', onContextMenu, true)
    surface.addEventListener('touchstart', pinch, { capture: true, passive: true })
    surface.addEventListener('touchmove', holdScroll, { passive: false })
    surface.addEventListener('scroll', scroll, { passive: true })
    const blockNativeDrag = (event: DragEvent) => {
      if (press?.held) event.preventDefault()
    }
    surface.addEventListener('dragstart', blockNativeDrag, true)
    return () => {
      generation.current += 1
      cancel()
      cancelAnimationFrame(frame)
      surface.removeEventListener('pointerdown', down, true)
      surface.removeEventListener('pointermove', move, true)
      surface.removeEventListener('pointerup', up, true)
      surface.removeEventListener('pointercancel', up, true)
      surface.removeEventListener('click', blockHeldClick, true)
      surface.removeEventListener('contextmenu', onContextMenu, true)
      surface.removeEventListener('touchstart', pinch, true)
      surface.removeEventListener('touchmove', holdScroll)
      surface.removeEventListener('scroll', scroll)
      surface.removeEventListener('dragstart', blockNativeDrag, true)
    }
  }, [clear, enabled, loadRuns, modeKey, model, publish, scrollRef])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!selection || !scroll) {
      setVisual(null)
      return
    }
    const { left, top, width, height } = scroll.getBoundingClientRect()
    const highlights: CSSProperties[] = []
    let edges: PageSelectionLayout | null = null
    for (const page of scroll.querySelectorAll<HTMLElement>('.m-pdf-page[data-rendered="true"]')) {
      const pageIndex = Number(page.dataset.page)
      const selected = selection.all
        ? selection.all.get(pageIndex)
        : pageIndex === selection.pageIndex
          ? selection
          : null
      if (!selected) continue
      const { range, runs } = selected
      const box = page.getBoundingClientRect()
      const geom = geomOf(pageIndex)
      const scale = box.width / geomDispSize(geom).width
      const offsetX = box.left - left
      const offsetY = box.top - top
      for (const quad of selectionQuads(runs, range.start, range.end)) {
        const rect = pdfRectToCss(geom, quadToRect(quad), scale)
        highlights.push({ ...rect, left: rect.left + offsetX, top: rect.top + offsetY })
      }
      if (pageIndex !== selection.pageIndex) continue
      const edgeOf = (which: 'start' | 'end') => {
        const edge = selectionEdge(selection.runs, selection.range[which], geom, box)
        return { x: edge.x - left, top: edge.top - top, bottom: edge.bottom - top }
      }
      edges = {
        start: edgeOf('start'),
        end: edgeOf('end'),
        version: 0,
        adjustable: !selection.all,
        // Only the HWP menu reads this; PDF decides its edit actions from the edit mode.
        canEditRange: true,
      }
    }
    setVisual({ layout: edges, width, height, highlights })
  }, [geomOf, layout, revision, scrollRef, selection])

  const showMenu = enabled && menuVisible && !!visual?.layout
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!showMenu || !menu) return
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = menu
      setMenuSize((size) =>
        width === size.width && height === size.height ? size : { width, height },
      )
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(menu)
    return () => observer?.disconnect()
  }, [lang, showMenu])

  async function selectAll(active: Selection) {
    const request = ++generation.current
    const all = new Map<number, Pick<Selection, 'runs' | 'range'>>()
    for (let index = 0; index < model.pages.length; index++) {
      const runs = index === active.pageIndex ? active.runs : await readRuns(index)
      if (generation.current !== request) return
      const range = allTextRange(runs)
      if (range) all.set(index, { runs, range })
    }
    publish({ ...active, all })
  }

  async function copy(active: Selection) {
    const entries = active.all?.values() ?? [active]
    const text = Array.from(entries, ({ runs, range }) => rangeText(runs, range)).join('\n\n')
    if (!text.trim()) return
    try {
      await transport.invoke<string>('mobile_clipboard_text', { text })
      if (current.current === active) setMenuVisible(false)
    } catch {
      // Keep the selection available if the system clipboard denies the write.
    }
  }

  if (!enabled || !selection || !visual) return null
  const labels = hwpSelectionLabels(lang)
  const { layout: edges, width, height } = visual
  const menu = showMenu && edges && selectionMenuAnchor(edges, width, height, menuSize.height, null)
  const shownEdges = edges
    ? [edges.start, edges.end].filter((edge) => visibleSelectionEdge(edge, width, height))
    : []
  const menuTop =
    menu && shownEdges.length > 0
      ? selectionMenuTop(
          {
            top: Math.min(...shownEdges.map((edge) => edge.top)),
            bottom: Math.max(...shownEdges.map((edge) => edge.bottom)),
          },
          height,
          menuSize.height,
          visibility === 'shown' ? reservedPx : 0,
        )
      : 8
  const menuInset = 8 + (menuSize.width || Math.min(width - 16, 360)) / 2
  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, edge: 'start' | 'end') => {
    const scroll = scrollRef.current
    if (!scroll || !edges || grip.current) return
    event.preventDefault()
    generation.current += 1
    const box = scroll.getBoundingClientRect()
    grip.current = {
      id: event.pointerId,
      edge,
      dx: event.clientX - box.left - edges[edge].x,
      dy: event.clientY - box.top - (edges[edge].top + edges[edge].bottom) / 2,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(edge)
    setMenuVisible(false)
  }
  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = grip.current
    const active = current.current
    const scroll = scrollRef.current
    if (!drag || drag.id !== event.pointerId || !active || !scroll) return
    const page = pageElement(scroll, active.pageIndex)
    if (!page) return
    const geom = geomOf(active.pageIndex)
    const at = clientToPdf(
      geom,
      page.getBoundingClientRect(),
      event.clientX - drag.dx,
      event.clientY - drag.dy,
    )
    const caret = selectionCaret(active.runs, ...at)
    if (caret) publish({ ...active, range: moveSelectionEdge(active.range, drag.edge, caret) })
  }
  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (grip.current?.id !== event.pointerId) return
    if (event.type === 'pointerup') moveDrag(event)
    grip.current = null
    setDragging(null)
    setMenuVisible(event.type === 'pointerup')
  }
  const runAction = (action: PdfSelectionAction) => {
    const { pageIndex, range, runs } = selection
    const quads = selectionQuads(runs, range.start, range.end)
    const first = quads[0]
    if (!first) return
    const [left, bottom, right, top] = quadToRect(first)
    const at = [(left + right) / 2, (bottom + top) / 2] as const
    const text = rangeText(runs, range)
    clear()
    void action.run({ pageIndex, at, text, quads })
  }
  const toMenu = (action: PdfSelectionAction): SelectionMenuAction => ({
    id: action.id,
    label: action.label,
    testId: `pdf-selection-${action.id}`,
    onPress: () => runAction(action),
  })
  const copyItem: SelectionMenuAction = {
    id: 'copy',
    label: labels.copy,
    testId: 'pdf-selection-copy',
    onPress: () => void copy(selection),
  }
  const allItem: SelectionMenuAction = {
    id: 'all',
    label: labels.all,
    testId: 'pdf-selection-all',
    onPress: () => void selectAll(selection),
  }
  const actions = options.actions ?? []
  const menuActions: SelectionMenuAction[] = selection.all
    ? [copyItem, allItem]
    : !options.moreActions
      ? [copyItem, allItem, ...actions.map(toMenu)]
      : expanded
        ? [
            {
              id: 'back',
              label: translateMobile(lang, 'back'),
              icon: <IconChevronPrevious size={iconPx('s')} />,
              testId: 'pdf-selection-back',
              onPress: () => setExpanded(false),
            },
            allItem,
            ...options.moreActions.map(toMenu),
          ]
        : [
            copyItem,
            ...actions.map(toMenu),
            {
              id: 'more',
              label: translateMobile(lang, 'more'),
              icon: <IconMore size={iconPx('s')} />,
              testId: 'pdf-selection-more',
              onPress: () => setExpanded(true),
            },
          ]

  return (
    <SelectionLayer className="m-pdf-selection" testId="pdf-text-selection">
      {visual.highlights.map((style, index) => (
        <div key={index} className="m-pdf-annot-selection" style={style} aria-hidden="true" />
      ))}
      {edges?.adjustable && (
        <SelectionHandles
          handles={(['start', 'end'] as const)
            .filter((edge) => visibleSelectionEdge(edges[edge], width, height) || dragging === edge)
            .map((edge) => ({
              edge,
              x: edges[edge].x,
              y: edges[edge].bottom,
              label: labels[edge],
              testId: `pdf-selection-${edge}`,
            }))}
          onGrab={startDrag}
          onDrag={moveDrag}
          onRelease={finishDrag}
        />
      )}
      {menu && (
        <SelectionMenu
          ref={menuRef}
          label={labels.selection}
          testId="pdf-selection-menu"
          x={Math.max(menuInset, Math.min(width - menuInset, menu.x))}
          y={menuTop}
          actions={menuActions}
        />
      )}
    </SelectionLayer>
  )
}
