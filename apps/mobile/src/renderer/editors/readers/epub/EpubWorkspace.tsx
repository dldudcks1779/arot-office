/**
 * The EPUB reading screen: the shell with the chapter frame, the position
 * line and the contents / search / settings sheets.
 *
 * A chapter is drawn in a sandboxed frame (`allow-same-origin`, never
 * `allow-scripts`) from the adapter's drawing copy; every handler is attached
 * from this page. In the paged mode the chapter is cut into pages with the PC
 * preview's CSS columns and a page turns by shifting the body with
 * `transform` (the frame never scrolls, as in the PC preview); the scroll mode
 * scrolls the chapter and moves on past its ends (PC `navigation.ts`). A
 * pre-paginated chapter is one page fitted into the screen.
 *
 * Everything the document keeps (the book, the chapter on screen, the place,
 * the settings, the last search) lives in the `EpubReader`; this screen only
 * holds what it lays out.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Params } from '@genoffice/i18n'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import type { EpubRefusalReason } from '@genoffice/epub-engine/core'
import {
  IconReaderSearch,
  IconReaderSettings,
  IconReaderToc,
} from '../../../components/icons/readers'
import { translateMobile } from '../../../i18n'
import type { MobileStringKey } from '../../../i18n/strings'
import { Button, EmptyState, iconPx, type FloatingReporter, type PageStep } from '../../../ds'
import { useEditorKeys } from '../../../shell/EditorLayer'
import { EditorShell, type EditorQuickActionItem } from '../../../shell/EditorShell'
import { useInputAccess } from '../../../shell/useInputAccess'
import { useViewportLayout, type MobileWindowClass } from '../../../shell/useViewportLayout'
import { readNativeSystemDark, subscribeNativeSystemDark } from '../../../theme'
import type { EditorWorkspaceProps } from '../../editorKind'
import { attachPinchZoom } from '../../pinchZoom'
import {
  WHEEL_IDLE_RESET_MS,
  WHEEL_TURN_COOLDOWN_MS,
  WHEEL_TURN_THRESHOLD_PX,
  createWheelTurnAccumulator,
  dominantTurnDelta,
  normalizeWheelDelta,
} from '../../wheelScroll'
import { useReaderKeepScreenOn } from '../shared/keepScreenOn'
import {
  applyViewCss,
  blockElement,
  clearHit,
  fragmentElement,
} from '../../../../../../epub/src/renderer/reader/frame-dom'
import {
  OVERSCROLL_IDLE,
  overscroll,
  type OverscrollState,
} from '../../../../../../epub/src/renderer/reader/navigation'
import {
  fixedPageCss,
  pageCount,
  pageGeometry,
  pageOfBox,
  viewCount,
  viewOfPage,
  viewOffset,
  type PageFlow,
  type PageGeometry,
  type Size,
} from '../../../../../../epub/src/renderer/reader/preview-pages'
import { FIND_HIGHLIGHT, frameColors } from '../../../../../../epub/src/renderer/reader/view-prefs'
import { nextChapter } from './book'
import { BLOCK_ATTR, VIEW_STYLE_ID } from './chapterView'
import { EpubFloating, EpubPositionLine } from './EpubFloating'
import { EpubOpening } from './EpubOpening'
import { epubDisplayFontCss, loadEpubDisplayFont } from './epubDisplayFont'
import { createEpubReader, type EpubReader, type LoadedChapter } from './epubReader'
import { EpubLinkSheet, EpubSearchSheet, EpubSettingsSheet, EpubTocSheet } from './EpubSheets'
import {
  FONT_SCALES,
  OVERSCROLL_DRAG,
  classifyGesture,
  nearestFontScale,
  pagedCss,
  readingFlow,
  resolveReadingTheme,
  scrollCss,
  sideStep,
  swipeStep,
  tapZone,
  turnWithin,
  type GestureSample,
  type ReadingTheme,
  type ScreenSide,
} from './epubView'
import { routeBookLink } from './links'
import {
  boxStart,
  chapterAxis,
  chapterScroller,
  pushAlong,
  scrolledBlockId,
  scrollEdges,
  scrollLength,
  scrollOffset,
  scrollProgress,
  scrollViewSize,
  setEndRoom,
  setScrollOffset,
  type ScrollAxis,
} from './scrollAxis'
import { buildTextIndex, normalizeQuery, rangeOf, type BookSearchHit } from './search'

export { createEpubReader }

export const EPUB_REFUSAL_TEXT: Record<EpubRefusalReason, MobileStringKey> = {
  damaged: 'readersErrEpubDamaged',
  'too-large': 'readersErrEpubTooLarge',
  'not-epub': 'readersErrEpubNotEpub',
  drm: 'readersErrEpubDrm',
}

export interface EpubWorkspaceProps extends EditorWorkspaceProps {
  readonly reader: EpubReader
  /** when the document started opening (Date.now()) */
  readonly since: number
  /** Optional jump target from multi-document search. */
  readonly initialLocation?: DocumentJumpTarget
}

const noop = () => {}

/** The stage size where nothing is laid out (tests): a phone screen. */
const FALLBACK_STAGE: Size = { width: 390, height: 640 }

/** Mouse events this soon after a touch are the touch's compatibility events. */
const TOUCH_MOUSE_MS = 800

const XLINK_NS = 'http://www.w3.org/1999/xlink'

/** The `href` as written (no `<base>` in the copy: never the resolved property). */
function linkHref(anchor: Element): string | null {
  return anchor.getAttribute('href') ?? anchor.getAttributeNS(XLINK_NS, 'href')
}

const samePlace = (a: Range, b: Range): boolean =>
  a.startContainer === b.startContainer &&
  a.startOffset === b.startOffset &&
  a.endContainer === b.endContainer &&
  a.endOffset === b.endOffset

type Target =
  | { kind: 'start' }
  | { kind: 'end' }
  | { kind: 'block'; id: string }
  | { kind: 'fragment'; id: string }
  | { kind: 'hit'; start: number; length: number }
  | { kind: 'view'; view: number }
  /** the found word, already marked */
  | { kind: 'marked' }

type LaidMode = 'paged' | 'scroll' | 'fixed'

interface Shown {
  chapter: LoadedChapter
  /** remounts the frame for every chapter drawn */
  key: number
}

interface Layout {
  pages: number
  views: number
  view: number
}

interface HighlightWindow {
  Highlight?: new (...ranges: Range[]) => unknown
  CSS?: { highlights?: Map<string, unknown> }
}

function measure(el: HTMLElement | null): Size {
  const width = el?.clientWidth ?? 0
  const height = el?.clientHeight ?? 0
  return width > 0 && height > 0 ? { width, height } : FALLBACK_STAGE
}

/** DSN Q5: wide single-column reading screens (>= 840px) cap line measure around 40rem/720px. */
const WIDE_SINGLE_COL_MIN = 840
const WIDE_SINGLE_COL_MAX = 720

/** The screen pages are laid out on: even widths, so two pages side by side are whole pixels. */
function screenOf(stage: Size, capSingleColumn = false): Size {
  const capped =
    capSingleColumn && stage.width >= WIDE_SINGLE_COL_MIN && stage.width <= stage.height
      ? Math.min(stage.width, WIDE_SINGLE_COL_MAX)
      : stage.width
  return { width: Math.max(2, Math.floor(capped / 2) * 2), height: Math.floor(stage.height) }
}

function hasSelection(doc: Document): boolean {
  const selection = doc.getSelection()
  return !!selection && !selection.isCollapsed && selection.toString() !== ''
}

/** Marks a search hit without touching the chapter's DOM: a custom highlight, else the selection. */
function markHit(doc: Document, start: number, length: number): Range | null {
  if (!doc.body) return null
  const range = rangeOf(doc, buildTextIndex(doc.body), start, length)
  if (!range) return null
  const win = doc.defaultView as (Window & HighlightWindow) | null
  const highlights = win?.CSS?.highlights
  if (win?.Highlight && highlights) {
    highlights.set(FIND_HIGHLIGHT, new win.Highlight(range))
  } else {
    const selection = doc.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }
  return range
}

/** The first box of an element or range; a range without boxes of its own (some engines) is measured by its element. */
function boxOf(item: Element | Range): { left: number; right: number; top: number } {
  const measured =
    typeof item.getClientRects === 'function'
      ? item
      : ((item as Range).startContainer?.parentElement ?? null)
  if (!measured) return { left: 0, right: 0, top: 0 }
  return measured.getClientRects()[0] ?? measured.getBoundingClientRect()
}

const darkQuery = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null

function subscribeSystemDark(listener: () => void): () => void {
  const query = darkQuery()
  query?.addEventListener?.('change', listener)
  const unsubNative = subscribeNativeSystemDark(listener)
  return () => {
    query?.removeEventListener?.('change', listener)
    unsubNative()
  }
}

function useSystemDark(): boolean {
  return useSyncExternalStore(
    subscribeSystemDark,
    () => {
      const nativeDark = readNativeSystemDark()
      if (typeof nativeDark === 'boolean') return nativeDark
      return darkQuery()?.matches ?? false
    },
    () => false,
  )
}

export function EpubWorkspace(props: EpubWorkspaceProps) {
  const { frame, lang, reader, since } = props
  const state = useSyncExternalStore(reader.subscribe, reader.getState)
  const reading = state.status === 'ready' && reader.book !== null
  useReaderKeepScreenOn(reader.client, reading)

  useEffect(() => {
    if (state.status !== 'refused' || reader.refusalShown) return
    reader.refusalShown = true
    reader.host.showToast(reader.host.translate(EPUB_REFUSAL_TEXT[state.reason ?? 'damaged']))
    frame.onBack()
  }, [state.status, state.reason, reader, frame])

  if (reading) return <ReadingScreen {...props} />
  return (
    <EditorShell {...frame} quickActions={[]} viewTools={[]} onFitToWidth={noop}>
      {state.status === 'opening' && (
        <EpubOpening since={since} label={translateMobile(lang, 'readersOpening')} />
      )}
    </EditorShell>
  )
}

type SheetName = 'toc' | 'search' | 'settings'

/**
 * The most the position pill takes in the paged mode. On phones just the two arrows and
 * "123 / 456", so that it stays beside the three view tools from 390px; wider windows have
 * room for the chapter name.
 */
const PILL_MAX: Record<MobileWindowClass, string> = {
  compact: 'calc(5.75rem + 2 * var(--m-hit))',
  medium: '20rem',
  expanded: '28rem',
  large: '28rem',
}

function ReadingScreen({ frame, lang, theme, reader, initialLocation }: EpubWorkspaceProps) {
  const book = reader.book!
  const facts = book.facts
  const state = useSyncExternalStore(reader.subscribe, reader.getState)
  const settings = state.settings
  const t = (key: MobileStringKey, params?: Params) => translateMobile(lang, key, params)
  const systemDark = useSystemDark()
  const readingTheme: ReadingTheme = resolveReadingTheme(settings.theme, theme, systemDark)

  const [sheet, setSheet] = useState<SheetName | null>(null)
  const [linkUrl, setLinkUrl] = useState<string | null>(null)
  const { windowClass, isTablet } = useViewportLayout()
  // from 840px the view tools are in the header and the middle tap hides the pill alone
  const [lineHidden, setLineHidden] = useState(false)
  const access = useInputAccess(reader.client)
  const assisted = access.screenReader === true || access.hardwareKeyboard === true
  useEffect(() => {
    if (assisted) setLineHidden(false)
  }, [assisted])
  const [chapterDoc, setChapterDoc] = useState<Document | null>(null)
  const [axis, setAxis] = useState<ScrollAxis>('down')
  const [endRoomPx, setEndRoomPx] = useState(0)
  const [stage, setStage] = useState<Size>(FALLBACK_STAGE)
  const [flow, setFlow] = useState<PageFlow>(() => readingFlow(facts))
  const [shown, setShown] = useState<Shown | null>(null)
  const [failed, setFailed] = useState<number | null>(null)
  const [layout, setLayout] = useState<Layout>({ pages: 1, views: 1, view: 0 })
  const [progress, setProgress] = useState(0)
  const [fixedPinchZoom, setFixedPinchZoom] = useState(1)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const docRef = useRef<Document | null>(null)
  const displayFaceRef = useRef<{ doc: Document; face: FontFace } | null>(null)
  const pinchDisposeRef = useRef<(() => void) | null>(null)
  const floatingRef = useRef<FloatingReporter | null>(null)
  const wideRef = useRef(isTablet)
  wideRef.current = isTablet
  const assistedRef = useRef(assisted)
  assistedRef.current = assisted
  const axisRef = useRef(axis)
  const endRoomRef = useRef(endRoomPx)
  endRoomRef.current = endRoomPx
  /** the search hit, which may have to be marked as a selection the reader did not make */
  const hitRef = useRef<Range | null>(null)
  const fixedPinchZoomRef = useRef(fixedPinchZoom)
  fixedPinchZoomRef.current = fixedPinchZoom
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const themeRef = useRef(readingTheme)
  themeRef.current = readingTheme
  const stageSizeRef = useRef(stage)
  stageSizeRef.current = stage
  const flowRef = useRef(flow)
  const shownRef = useRef<Shown | null>(null)
  const failedRef = useRef<number | null>(null)
  const layoutRef = useRef(layout)
  const laidModeRef = useRef<LaidMode>('paged')
  const targetRef = useRef<Target>({ kind: 'start' })
  /** how far the body is shifted to show the current view */
  const offsetRef = useRef({ left: 0, top: 0 })
  const tokenRef = useRef(0)
  const loadingRef = useRef(false)
  const overscrollRef = useRef<OverscrollState>(OVERSCROLL_IDLE)
  const wheelTurnRef = useRef(
    createWheelTurnAccumulator({
      threshold: WHEEL_TURN_THRESHOLD_PX,
      idleResetMs: WHEEL_IDLE_RESET_MS,
      cooldownMs: WHEEL_TURN_COOLDOWN_MS,
    }),
  )
  const timersRef = useRef<{ relayout: number | null; scroll: number | null }>({
    relayout: null,
    scroll: null,
  })
  const keysAreMine = useEditorKeys()
  const blockingRef = useRef(false)
  blockingRef.current = sheet !== null || linkUrl !== null

  const screen = screenOf(stage, settings.layout === 'paged')
  const geom = pageGeometry(screen, flow.axis)

  // ---- geometry and CSS (handlers run between renders: everything from refs) ----

  const currentGeometry = (): PageGeometry =>
    pageGeometry(
      screenOf(stageSizeRef.current, settingsRef.current.layout === 'paged'),
      flowRef.current.axis,
    )

  const modeFor = (fixed: Size | null): LaidMode =>
    fixed ? 'fixed' : settingsRef.current.layout === 'scroll' ? 'scroll' : 'paged'

  const cssFor = (fixed: Size | null, g: PageGeometry): string => {
    const mode = modeFor(fixed)
    if (fixed) return fixedPageCss(fixed)
    const css =
      mode === 'scroll'
        ? scrollCss(settingsRef.current, themeRef.current, frameColors())
        : pagedCss(g, settingsRef.current, themeRef.current, frameColors())
    const display = displayFaceRef.current
    return display && display.doc === docRef.current ? css + epubDisplayFontCss(display.face) : css
  }

  const spineNow = (): number =>
    shownRef.current?.chapter.view.spineIndex ?? failedRef.current ?? reader.place.spineIndex

  const setLayoutNow = (next: Layout) => {
    layoutRef.current = next
    setLayout(next)
  }

  /** Shifts the body so view `view` shows (the frame itself never scrolls in this mode). */
  const showView = (view: number) => {
    const doc = docRef.current
    if (!doc) return
    const at = viewOffset(currentGeometry(), flowRef.current, view)
    offsetRef.current = at
    const shift = at.left === 0 && at.top === 0 ? 'none' : `translate(${-at.left}px, ${-at.top}px)`
    doc.body?.style.setProperty('transform', shift, 'important')
  }

  const pageOf = (item: Element | Range): number =>
    pageOfBox(currentGeometry(), flowRef.current, boxOf(item), offsetRef.current)

  /** The first block on screen (or running into it from the page before). */
  const blockInView = (): string | null => {
    const doc = docRef.current
    if (!doc) return null
    if (laidModeRef.current !== 'paged') return scrolledBlockId(doc, axisRef.current)
    const g = currentGeometry()
    const first = layoutRef.current.view * g.columns
    let last: string | null = null
    for (const el of Array.from(doc.querySelectorAll(`[${BLOCK_ATTR}]`))) {
      const page = pageOf(el)
      if (page > first + g.columns - 1) break
      last = el.getAttribute(BLOCK_ATTR)
      if (page >= first) return last
    }
    return last
  }

  /** Whether the found word is on screen, so that laying out again goes back to it. */
  const hitInView = (): boolean => {
    const hit = hitRef.current
    const doc = docRef.current
    if (!hit || !doc || laidModeRef.current === 'fixed') return false
    if (laidModeRef.current === 'scroll') {
      const el = chapterScroller(doc)
      const start = boxStart(boxOf(hit), el, axisRef.current)
      return start >= 0 && start < scrollViewSize(el, axisRef.current)
    }
    return viewOfPage(currentGeometry(), pageOf(hit)) === layoutRef.current.view
  }

  const recordNow = () => {
    if (!shownRef.current) return
    reader.record({ spineIndex: spineNow(), blockId: blockInView() })
  }

  const updateProgress = () => {
    const doc = docRef.current
    if (!doc) return
    const read = scrollProgress(chapterScroller(doc), axisRef.current, endRoomRef.current)
    const share = read.max <= 0 ? 1 : Math.min(1, Math.max(0, read.offset / read.max))
    setProgress(Math.round(share * 100))
  }

  /** Counts the pages (or scrolls) and puts the reader at `target`. */
  const lay = (target: Target, again = false) => {
    const doc = docRef.current
    const current = shownRef.current
    if (!doc || !current) return
    // laying the same chapter out again (the keyboard went, a picture came) keeps the found word
    if (!again) {
      clearHit(doc)
      hitRef.current = target.kind === 'hit' ? markHit(doc, target.start, target.length) : null
    }
    const hit = target.kind === 'hit' || target.kind === 'marked' ? hitRef.current : null
    const mode = modeFor(current.chapter.fixed)
    laidModeRef.current = mode
    // before anything is measured: places near the end need the room to scroll to
    const room = mode === 'scroll' ? endRoomRef.current : 0
    setEndRoom(doc, axisRef.current, room, settingsRef.current.fontScale)
    if (mode === 'fixed') {
      setLayoutNow({ pages: 1, views: 1, view: 0 })
      recordNow()
      return
    }
    const el = chapterScroller(doc)
    if (mode === 'scroll') {
      doc.body?.style.removeProperty('transform')
      offsetRef.current = { left: 0, top: 0 }
      floatingRef.current?.programScroll()
      const way = axisRef.current
      const moveBy = (px: number) => setScrollOffset(el, way, scrollOffset(el, way) + px)
      if (target.kind === 'start') setScrollOffset(el, way, 0)
      else if (target.kind === 'end') setScrollOffset(el, way, scrollLength(el, way))
      else if (target.kind === 'block' || target.kind === 'fragment') {
        const found =
          target.kind === 'block' ? blockElement(doc, target.id) : fragmentElement(doc, target.id)
        if (found) moveBy(boxStart(found.getBoundingClientRect(), el, way))
        else setScrollOffset(el, way, 0)
      } else if (hit) {
        moveBy(boxStart(boxOf(hit), el, way) - scrollViewSize(el, way) / 3)
      }
      setLayoutNow({ pages: 1, views: 1, view: 0 })
      updateProgress()
      recordNow()
      return
    }
    const g = currentGeometry()
    // counted unshifted (a shift changes the scroll range), so places are measured the same way
    showView(0)
    el.scrollLeft = 0
    el.scrollTop = 0
    const pages = pageCount(g, { scrollWidth: el.scrollWidth, scrollHeight: el.scrollHeight })
    const views = viewCount(g, pages)
    let view = 0
    if (target.kind === 'end') view = views - 1
    else if (target.kind === 'view') view = target.view
    else if (target.kind === 'block' || target.kind === 'fragment') {
      const found =
        target.kind === 'block' ? blockElement(doc, target.id) : fragmentElement(doc, target.id)
      if (found) view = viewOfPage(g, pageOf(found))
    } else if (hit) view = viewOfPage(g, pageOf(hit))
    view = Math.min(Math.max(0, view), views - 1)
    setLayoutNow({ pages, views, view })
    showView(view)
    recordNow()
  }

  /** Lays the chapter out again where the reader is (settings, screen size, pictures arrived). */
  const relayout = () => {
    const doc = docRef.current
    const current = shownRef.current
    if (!doc || !current) return
    const marked = hitInView()
    const anchor = marked ? null : blockInView()
    applyViewCss(doc, cssFor(current.chapter.fixed, currentGeometry()))
    lay(
      marked
        ? { kind: 'marked' }
        : anchor
          ? { kind: 'block', id: anchor }
          : { kind: 'view', view: layoutRef.current.view },
      true,
    )
  }

  const applyDisplayFace = (doc: Document, face: FontFace | null) => {
    if (
      doc !== docRef.current ||
      !doc.fonts ||
      loadingRef.current ||
      shownRef.current?.chapter.fixed
    )
      return
    const previous = displayFaceRef.current
    if (!face && !previous) return
    if (face) doc.fonts.add(face)
    displayFaceRef.current = face ? { doc, face } : null
    relayout()
    previous?.doc.fonts.delete(previous.face)
  }

  // ---- chapters ----

  const load = async (spineIndex: number, target: Target) => {
    const token = ++tokenRef.current
    loadingRef.current = true
    let chapter: LoadedChapter | null = null
    let error = false
    try {
      chapter = await reader.loadChapter(spineIndex, (fixed) => cssFor(fixed, currentGeometry()))
    } catch {
      error = true
    }
    if (token !== tokenRef.current) {
      chapter?.view.release()
      return
    }
    loadingRef.current = false
    if (!chapter) {
      if (!error) return
      docRef.current = null
      shownRef.current = null
      setShown(null)
      setChapterDoc(null)
      // without a chapter there is nothing to tap: the arrows must be seen
      floatingRef.current?.reset()
      setLineHidden(false)
      reader.clearShown()
      failedRef.current = spineIndex
      setFailed(spineIndex)
      reader.record({ spineIndex, blockId: null })
      return
    }
    targetRef.current = target
    docRef.current = null
    setChapterDoc(null)
    failedRef.current = null
    setFailed(null)
    const next = { chapter, key: token }
    shownRef.current = next
    reader.showChapter(chapter)
    setShown(next)
    reader.record({ spineIndex, blockId: target.kind === 'block' ? target.id : null })
  }

  const chapterTurn = (from: number, dir: 1 | -1) => {
    const next = nextChapter(book, from, dir)
    if (next !== null) void load(next, { kind: dir > 0 ? 'start' : 'end' })
  }

  const turn = (step: 1 | -1) => {
    if (loadingRef.current) return
    const current = shownRef.current
    if (!current) {
      if (failedRef.current !== null) chapterTurn(failedRef.current, step)
      return
    }
    if (laidModeRef.current === 'scroll') {
      chapterTurn(current.chapter.view.spineIndex, step)
      return
    }
    const result = turnWithin(layoutRef.current.view, layoutRef.current.views, step)
    if (result.kind === 'chapter') {
      chapterTurn(current.chapter.view.spineIndex, result.dir)
      return
    }
    setLayoutNow({ ...layoutRef.current, view: result.view })
    showView(result.view)
    recordNow()
  }

  const goTo = (spineIndex: number, target: Target) => {
    if (shownRef.current?.chapter.view.spineIndex === spineIndex && docRef.current) lay(target)
    else void load(spineIndex, target)
  }

  const onLink = (href: string | null) => {
    const route = routeBookLink(book, spineNow(), href)
    if (route.kind === 'chapter') {
      goTo(
        route.spineIndex,
        route.fragment ? { kind: 'fragment', id: route.fragment } : { kind: 'start' },
      )
    } else if (route.kind === 'outside') {
      setLinkUrl(route.url)
    }
  }

  const frameWidth = (): number =>
    shownRef.current?.chapter.fixed?.width ?? screenOf(stageSizeRef.current).width

  /** The middle tap. The scroll mode hides by scrolling; there a tap only shows. */
  const onMiddleTap = () => {
    if (wideRef.current) setLineHidden((hidden) => !hidden && !assistedRef.current)
    else if (laidModeRef.current !== 'scroll') floatingRef.current?.toggle()
  }

  const onSelection = (doc: Document) => {
    const selection = doc.getSelection()
    const range = hasSelection(doc) && selection?.rangeCount ? selection.getRangeAt(0) : null
    const marked = range !== null && hitRef.current !== null && samePlace(range, hitRef.current)
    floatingRef.current?.selecting(range !== null && !marked)
  }

  const onGesture = (
    sample: GestureSample,
    x: number,
    edges: { atStart: boolean; atEnd: boolean },
  ) => {
    const doc = docRef.current
    const scrollMode = laidModeRef.current === 'scroll'
    const push = pushAlong(sample, axisRef.current)
    if (
      scrollMode &&
      doc &&
      !sample.onLink &&
      !sample.selectedAfter &&
      Math.abs(push.on) > OVERSCROLL_DRAG &&
      Math.abs(push.on) > Math.abs(push.across)
    ) {
      // pushed on past an edge the chapter had already reached
      const now = scrollEdges(chapterScroller(doc), axisRef.current)
      if (push.on > 0 && edges.atEnd && now.atEnd) turn(1)
      else if (push.on < 0 && edges.atStart && now.atStart) turn(-1)
      return
    }
    const gesture = classifyGesture(sample)
    if (gesture === 'tap') {
      const zone = tapZone(x, frameWidth())
      if (zone === 'middle') onMiddleTap()
      else if (!scrollMode) turn(sideStep(zone, flowRef.current.rtl))
    } else if (gesture === 'swipe' && !scrollMode) {
      turn(swipeStep(sample.dx, flowRef.current.rtl))
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (!keysAreMine()) return
    if (blockingRef.current || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    const field = (e.target as Element | null)?.closest?.('input, textarea, select, button')
    if (field || laidModeRef.current === 'scroll') return
    const rtl = flowRef.current.rtl
    let step: 1 | -1
    switch (e.key) {
      case 'ArrowRight':
        step = rtl ? -1 : 1
        break
      case 'ArrowLeft':
        step = rtl ? 1 : -1
        break
      case 'PageDown':
      case ' ':
        step = 1
        break
      case 'PageUp':
        step = -1
        break
      default:
        return
    }
    e.preventDefault()
    turn(step)
  }

  const onWheel = (e: WheelEvent) => {
    const doc = docRef.current
    if (!doc) return
    // Trackpad pinch-to-zoom emits ctrlKey/metaKey wheel events; never turn pages on zoom.
    if (e.ctrlKey || e.metaKey) return
    const now = performance.now()
    const { dx, dy } = normalizeWheelDelta(e, stageSizeRef.current)
    if (laidModeRef.current === 'scroll') {
      const edges = scrollEdges(chapterScroller(doc), axisRef.current)
      // a wheel goes the other way than a finger; one that only turns up and down reads on too
      const { on } = pushAlong({ dx: -dx, dy: -dy }, axisRef.current)
      const step = overscroll(overscrollRef.current, {
        deltaY: on || dy,
        atStart: edges.atStart,
        atEnd: edges.atEnd,
        time: now,
      })
      overscrollRef.current = step.state
      if (step.turn !== null) turn(step.turn)
      return
    }
    e.preventDefault()
    const delta = dominantTurnDelta(dx, dy, flowRef.current.rtl)
    const dir = wheelTurnRef.current.feed(delta, now)
    if (dir !== 0) turn(dir)
  }

  const onFrameScroll = () => {
    const doc = docRef.current
    if (!doc) return
    if (laidModeRef.current !== 'scroll') {
      // a selection dragged past the page edge must not carry the page away
      const el = chapterScroller(doc)
      if (el.scrollLeft !== 0) el.scrollLeft = 0
      if (el.scrollTop !== 0) el.scrollTop = 0
      return
    }
    const timers = timersRef.current
    if (timers.scroll !== null) return
    timers.scroll = window.setTimeout(() => {
      timers.scroll = null
      updateProgress()
      recordNow()
    }, 150)
  }

  const relayoutSoon = () => {
    const timers = timersRef.current
    if (timers.relayout !== null) window.clearTimeout(timers.relayout)
    timers.relayout = window.setTimeout(() => {
      timers.relayout = null
      apiRef.current.relayout()
    }, 60)
  }

  /** Wires a chapter document: links, touches, keys, wheel, scroll, late resources. */
  const wire = (doc: Document) => {
    const api = () => apiRef.current
    const targetElement = (target: EventTarget | null): Element | null => {
      if (!target) return null
      const node = target as Node
      return node.nodeType === 1 ? (target as Element) : (node.parentElement ?? null)
    }
    const onClick = (e: MouseEvent) => {
      const anchor = targetElement(e.target)?.closest?.('a, area, [href]')
      if (!anchor) return
      e.preventDefault()
      if (e.type === 'click') api().onLink(linkHref(anchor))
    }
    doc.addEventListener('click', onClick, true)
    doc.addEventListener('auxclick', onClick, true)
    doc.addEventListener('submit', (e) => e.preventDefault(), true)
    doc.addEventListener('keydown', (e) => api().onKey(e))
    doc.addEventListener('scroll', () => api().onFrameScroll(), { passive: true })
    doc.addEventListener('selectionchange', () => api().onSelection(doc))
    doc.addEventListener('load', () => api().relayoutSoon(), true)
    void doc.fonts?.ready.then(() => api().relayoutSoon())

    let start: {
      x: number
      y: number
      at: number
      selected: boolean
      onLink: boolean
      edges: { atStart: boolean; atEnd: boolean }
    } | null = null
    let lastTouch = 0
    const begin = (x: number, y: number, target: EventTarget | null) => {
      start = {
        x,
        y,
        at: Date.now(),
        selected: hasSelection(doc),
        onLink: !!targetElement(target)?.closest?.('a, area'),
        edges: scrollEdges(chapterScroller(doc), axisRef.current),
      }
    }
    const finish = (x: number, y: number) => {
      const began = start
      start = null
      if (!began) return
      api().onGesture(
        {
          dx: x - began.x,
          dy: y - began.y,
          ms: Date.now() - began.at,
          selectedBefore: began.selected,
          selectedAfter: hasSelection(doc),
          onLink: began.onLink,
        },
        x,
        began.edges,
      )
    }
    doc.addEventListener(
      'touchstart',
      (e) => {
        lastTouch = Date.now()
        const touch = e.touches[0]
        if (e.touches.length !== 1 || !touch) start = null
        else begin(touch.clientX, touch.clientY, e.target)
      },
      { passive: true },
    )
    doc.addEventListener(
      'touchmove',
      (e) => {
        // two fingers: zooming, not a turn
        if (e.touches.length > 1) start = null
      },
      { passive: true },
    )
    doc.addEventListener('touchend', (e) => {
      lastTouch = Date.now()
      const touch = e.changedTouches[0]
      if (touch) finish(touch.clientX, touch.clientY)
    })
    doc.addEventListener('touchcancel', () => {
      start = null
    })
    doc.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || Date.now() - lastTouch < TOUCH_MOUSE_MS) return
      begin(e.clientX, e.clientY, e.target)
    })
    doc.addEventListener('mouseup', (e) => {
      if (e.button !== 0 || Date.now() - lastTouch < TOUCH_MOUSE_MS) return
      finish(e.clientX, e.clientY)
    })

    // Two-finger pinch adjusts font size on reflowable chapters, or zooms fixed-layout pages.
    pinchDisposeRef.current?.()
    const isFixed = shownRef.current?.chapter.fixed !== null
    const minFont = FONT_SCALES[0]!
    const maxFont = FONT_SCALES[FONT_SCALES.length - 1]!
    const applyReflowScale = (scale: number) => {
      const snapped = nearestFontScale(scale)
      if (snapped !== settingsRef.current.fontScale) {
        reader.updateSettings({ fontScale: snapped })
      }
    }
    pinchDisposeRef.current = attachPinchZoom(doc, {
      getScale: () => (isFixed ? fixedPinchZoomRef.current : settingsRef.current.fontScale),
      min: isFixed ? 1 : minFont,
      max: isFixed ? 4 : maxFont,
      onGestureStart: () => floatingRef.current?.zooming(true),
      onGestureEnd: () => floatingRef.current?.zooming(false),
      onPreview: (scale) => {
        if (isFixed) {
          setFixedPinchZoom(scale)
        } else {
          applyReflowScale(scale)
        }
      },
      onCommit: (scale) => {
        if (isFixed) {
          setFixedPinchZoom(scale)
        } else {
          applyReflowScale(scale)
        }
      },
    })
  }

  const onFrameLoad = () => {
    const frameEl = frameRef.current
    const current = shownRef.current
    const doc = frameEl?.contentDocument
    // the first, empty document of a new frame carries no view style
    if (!doc || !current || !doc.getElementById(VIEW_STYLE_ID) || docRef.current === doc) return
    const previousFace = displayFaceRef.current
    if (previousFace) {
      previousFace.doc.fonts.delete(previousFace.face)
      displayFaceRef.current = null
    }
    docRef.current = doc
    wire(doc)
    const style = doc.body ? doc.defaultView?.getComputedStyle(doc.body) : null
    const found = readingFlow(
      facts,
      style && style.writingMode
        ? { writingMode: style.writingMode, direction: style.direction ?? '' }
        : null,
    )
    const before = flowRef.current
    flowRef.current = found
    if (found.axis !== before.axis || found.rtl !== before.rtl) setFlow(found)
    axisRef.current = chapterAxis(doc)
    setAxis(axisRef.current)
    // a chapter kept from before (the screen was away) may carry older settings
    applyViewCss(doc, cssFor(current.chapter.fixed, currentGeometry()))
    lay(targetRef.current)
    setChapterDoc(doc)
  }

  const apiRef = useRef({
    applyDisplayFace,
    relayout,
    relayoutSoon,
    onLink,
    onKey,
    onWheel,
    onFrameScroll,
    onGesture,
    onSelection,
    onFrameLoad,
  })
  apiRef.current = {
    applyDisplayFace,
    relayout,
    relayoutSoon,
    onLink,
    onKey,
    onWheel,
    onFrameScroll,
    onGesture,
    onSelection,
    onFrameLoad,
  }

  const apiLoad = useRef(load)
  apiLoad.current = load

  const initialJumpDoneRef = useRef(false)
  // the place the document is at: the chapter kept on screen, else drawn now
  useEffect(() => {
    const jump =
      !initialJumpDoneRef.current && initialLocation?.kind === 'epub' ? initialLocation : null
    if (jump) initialJumpDoneRef.current = true
    const place = reader.place
    const targetSpine = jump
      ? Math.max(0, Math.min(Math.max(0, facts.chapterCount - 1), jump.spineIndex))
      : place.spineIndex
    const target: Target = jump
      ? {
          kind: 'hit',
          start: Math.max(0, jump.charOffset),
          length: Math.max(1, jump.charLength),
        }
      : place.blockId
        ? { kind: 'block', id: place.blockId }
        : { kind: 'start' }
    const kept = reader.shown
    if (!jump && kept && kept.view.spineIndex === targetSpine) {
      const next = { chapter: kept, key: ++tokenRef.current }
      targetRef.current = target
      shownRef.current = next
      reader.showChapter(kept)
      setShown(next)
    } else {
      void apiLoad.current(targetSpine, target)
    }
    const timers = timersRef.current
    const tokens = tokenRef
    return () => {
      // a chapter still being drawn for this screen is dropped
      tokens.current++
      if (timers.relayout !== null) window.clearTimeout(timers.relayout)
      if (timers.scroll !== null) window.clearTimeout(timers.scroll)
      timers.relayout = null
      timers.scroll = null
    }
  }, [reader, initialLocation, facts.chapterCount])

  // a new chapter frame: wire it once its document is there
  useEffect(() => {
    setFixedPinchZoom(1)
    const frameEl = frameRef.current
    if (!frameEl || !shown) return
    // the same one for the life of the screen
    const floating = floatingRef.current
    const handler = () => apiRef.current.onFrameLoad()
    frameEl.addEventListener('load', handler)
    handler()
    return () => {
      frameEl.removeEventListener('load', handler)
      pinchDisposeRef.current?.()
      pinchDisposeRef.current = null
      // the document with the selection is gone
      hitRef.current = null
      floating?.selecting(false)
    }
  }, [shown])

  // the stage's size
  useEffect(() => {
    const el = stageRef.current
    const update = () => setStage(measure(el))
    update()
    window.addEventListener('resize', update)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    if (el) observer?.observe(el)
    return () => {
      window.removeEventListener('resize', update)
      observer?.disconnect()
    }
  }, [])

  // keys from the page (a keyboard on a tablet or DeX)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => apiRef.current.onKey(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // the floating row took another height: laying out again sets the room
  useEffect(() => {
    if (docRef.current && laidModeRef.current === 'scroll') apiRef.current.relayout()
  }, [endRoomPx])

  useEffect(() => {
    if (!chapterDoc || shown?.chapter.fixed || loadingRef.current) return
    let current = true
    const token = tokenRef.current
    const family = settings.epubFontFamily
    if (family) {
      void loadEpubDisplayFont(family)
        .catch(() => null)
        .then((face) => {
          if (
            current &&
            token === tokenRef.current &&
            family === settingsRef.current.epubFontFamily
          )
            apiRef.current.applyDisplayFace(chapterDoc, face)
        })
    } else apiRef.current.applyDisplayFace(chapterDoc, null)
    return () => {
      current = false
    }
  }, [chapterDoc, shown?.chapter.fixed, settings.epubFontFamily])

  // settings and the screen size lay the chapter out again, keeping the block on screen
  useEffect(() => {
    if (docRef.current) apiRef.current.relayout()
  }, [
    settings.fontScale,
    settings.lineHeight,
    settings.layout,
    readingTheme,
    screen.width,
    screen.height,
    flow.axis,
  ])

  // ---- what is drawn ----

  const spine = shown?.chapter.view.spineIndex ?? failed ?? reader.place.spineIndex
  const fixed = shown?.chapter.fixed ?? null
  const scrollMode = !fixed && settings.layout === 'scroll'

  // Attach wheel listener with `{ passive: true }` in scroll mode so WebKit never blocks native
  // trackpad scrolling on the main thread, and `{ passive: false }` only in paged/fixed mode where
  // wheel turns pages. Also listen on the parent stage for margin/chained wheel events.
  useEffect(() => {
    wheelTurnRef.current.reset({ keepCooldown: true })
    const handler = (e: WheelEvent) => apiRef.current.onWheel(e)
    const passive = scrollMode
    const doc = chapterDoc
    const stageEl = stageRef.current
    doc?.addEventListener('wheel', handler, { passive })
    if (!scrollMode) stageEl?.addEventListener('wheel', handler, { passive: false })
    return () => {
      doc?.removeEventListener('wheel', handler)
      if (!scrollMode) stageEl?.removeEventListener('wheel', handler)
    }
  }, [chapterDoc, scrollMode])
  const where = fixed
    ? t('readersPosition', { current: spine + 1, total: facts.chapterCount })
    : scrollMode
      ? t('readersEpubChapterProgress', { percent: progress })
      : t('readersPosition', {
          current: Math.min(layout.view * geom.columns + 1, layout.pages),
          total: layout.pages,
        })
  const chapterName = reader.chapterName(spine)
  const leftStep = sideStep('left', flow.rtl)
  const rightStep = sideStep('right', flow.rtl)
  const stepLabel = (step: 1 | -1) => t(step > 0 ? 'readersA11yNextPage' : 'readersA11yPrevPage')
  const fixedScale = fixed
    ? Math.min(stage.width / fixed.width, stage.height / fixed.height) * fixedPinchZoom
    : 1
  const failedNext = failed !== null ? nextChapter(book, failed, 1) : null

  const toolIcon = iconPx(isTablet ? 'm' : 'l')
  const turnStep = (side: ScreenSide, step: 1 | -1): PageStep => ({
    label: stepLabel(step),
    onPress: () => turn(step),
    testId: `epub-turn-${side}`,
  })

  const viewTools: EditorQuickActionItem[] = [
    {
      id: 'epubToc',
      label: t('readersA11yToc'),
      icon: <IconReaderToc size={toolIcon} />,
      onPress: () => setSheet('toc'),
    },
    {
      id: 'epubSearch',
      label: t('readersA11ySearch'),
      icon: <IconReaderSearch size={toolIcon} />,
      onPress: () => setSheet('search'),
    },
    {
      id: 'epubSettings',
      label: t('readersA11ySettings'),
      icon: <IconReaderSettings size={toolIcon} />,
      onPress: () => setSheet('settings'),
    },
  ]

  const closeSheet = () => setSheet(null)

  /** Takes the mark off the found word: the reader erased the search or closed it. */
  const dropHit = () => {
    const doc = docRef.current
    const hit = hitRef.current
    hitRef.current = null
    if (!doc) return
    clearHit(doc)
    // where custom highlights are missing the mark is a selection; one the reader made stays
    const selection = doc.getSelection()
    if (hit && selection?.rangeCount && samePlace(selection.getRangeAt(0), hit)) {
      selection.removeAllRanges()
    }
  }

  return (
    <EditorShell
      {...frame}
      docTitle={facts.title.trim() || frame.docTitle}
      quickActions={[]}
      viewTools={viewTools}
      moreItems={[]}
      onFitToWidth={noop}
    >
      <div
        className="epub-reader"
        data-paper={readingTheme}
        data-mode={fixed ? 'fixed' : settings.layout}
        data-testid="epub-reader"
      >
        <div ref={stageRef} className="epub-reader-stage">
          {shown ? (
            <iframe
              key={shown.key}
              ref={frameRef}
              className="epub-reader-frame"
              title={chapterName}
              sandbox="allow-same-origin"
              srcDoc={shown.chapter.view.html}
              data-fixed={fixed ? 'true' : undefined}
              style={
                fixed
                  ? {
                      width: fixed.width,
                      height: fixed.height,
                      transform: `translate(-50%, -50%) scale(${fixedScale})`,
                    }
                  : { width: screen.width, height: screen.height }
              }
              data-testid="epub-chapter-frame"
            />
          ) : failed !== null ? (
            <div className="epub-reader-failed" role="alert" data-testid="epub-chapter-failed">
              <EmptyState
                plain
                icon={<IconReaderToc size={iconPx('xl')} />}
                title={t('readersEpubChapterFailed')}
                action={
                  failedNext !== null && (
                    <Button
                      onClick={() => void load(failedNext, { kind: 'start' })}
                      data-testid="epub-next-chapter"
                    >
                      {t('readersEpubNextChapter')}
                    </Button>
                  )
                }
              />
            </div>
          ) : null}
        </div>
        <EpubFloating
          reporterRef={floatingRef}
          scrolled={scrollMode ? chapterDoc : null}
          axis={axis}
          onEndRoom={setEndRoomPx}
        />
        <EpubPositionLine
          tappedAway={isTablet && lineHidden && !assisted}
          chapterName={chapterName}
          chapterShown={windowClass !== 'compact'}
          where={where}
          maxInlineSize={scrollMode && !isTablet ? undefined : PILL_MAX[windowClass]}
          left={turnStep('left', leftStep)}
          right={turnStep('right', rightStep)}
          onContents={() => setSheet('toc')}
        />
      </div>

      <EpubTocSheet
        open={sheet === 'toc'}
        entries={reader.tocEntries}
        currentIndex={reader.currentTocIndex(spine)}
        onPick={(entry) => {
          if (entry.spineIndex === null) return
          closeSheet()
          goTo(
            entry.spineIndex,
            entry.fragment ? { kind: 'fragment', id: entry.fragment } : { kind: 'start' },
          )
        }}
        onClose={closeSheet}
        t={t}
      />
      <EpubSearchSheet
        open={sheet === 'search'}
        search={state.search}
        onQuery={(query) => {
          if (normalizeQuery(query) === '') dropHit()
          reader.search(query)
        }}
        onPick={(hit: BookSearchHit) => {
          closeSheet()
          goTo(hit.spineIndex, { kind: 'hit', start: hit.start, length: hit.length })
        }}
        chapterName={(index) => reader.chapterName(index)}
        // picking a result closes the sheet too, but not through here: its mark stays
        onClose={() => {
          dropHit()
          closeSheet()
        }}
        t={t}
      />
      <EpubSettingsSheet
        open={sheet === 'settings'}
        settings={settings}
        lang={lang}
        fixedLayout={facts.fixedLayout || fixed !== null}
        onChange={(patch) => reader.updateSettings(patch)}
        onClose={closeSheet}
        t={t}
      />
      <EpubLinkSheet
        url={linkUrl}
        client={reader.client}
        showToast={reader.host.showToast}
        onClose={() => setLinkUrl(null)}
        t={t}
      />
    </EditorShell>
  )
}
