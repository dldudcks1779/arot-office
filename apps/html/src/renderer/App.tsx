import { loadDocDefaultZoom } from '@genoffice/ui/doc-zoom-pref'
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Dropdown,
  FindPanel,
  type FindFocusRequest,
  type AiScopeQuoteData,
  useAutoSavePref,
  type FindPanelStrings,
  type FindTarget,
  aiPanelInitiallyOpen,
  effectiveAiPanelOpen,
  onAiRailClick,
  presentationKeyOf,
  rememberAiPanelOpen,
  shortcutLetterOf,
  skillTemplateText,
  templateDocumentOf,
  useAiSidebarEnabled,
  useSplitPaneFocusPing,
  useSplitPaneRole,
  createZoomWheelClassifier,
  wheelZoomStepPercent,
  printLayoutText,
  VersionTimelineDrawer,
  tweaksText,
  versionTimelineText,
  type DrawerVersionEntry,
  type TemplateDocument,
} from '@genoffice/ui'
import '@genoffice/ui/tweaks-panel.css'
import { createDefaultOptions } from '@genoffice/print-layout/plan'
import {
  VERSION_TIMELINE_BRIDGE_KEY,
  type VersionTimelineBridge,
} from '@genoffice/electron-utils/version-timeline-channels'
import {
  DEFAULT_HTML_TWEAKS,
  buildHtmlTweaksPatch,
  buildHtmlTweaksResetPatch,
  type HtmlTweaksState,
} from './tweaks/html-tweaks'
import { HtmlTweaksPanel } from './tweaks/HtmlTweaksPanel'
import { HtmlTimelineAdapter } from './timeline/html-timeline-adapter'
import {
  pollUntilReady,
  runHeadlessRendererExport,
} from '@genoffice/electron-utils/headless-export'
import { useI18n } from './i18n/locale'
import { htmlDeckText } from './i18n/strings-deck'
import { htmlTemplatesText } from './i18n/strings-templates'
import {
  findPracticalHtmlTemplate,
  type PracticalHtmlTemplateId,
} from './templates/practical-templates'
import { BlankTemplatesOverlay } from './components/BlankTemplatesOverlay'
import { parseDocText, serializeDocText, type Envelope } from './document/envelope'
import {
  SourceEditor,
  type CursorInfo,
  type SourceRange,
  type SourceEditorHandle,
} from './source/SourceEditor'
import { PreviewFrame, type PreviewFrameHandle } from './preview/PreviewFrame'
import { instrumentForPreview } from './preview/instrument'
import { probePages } from './preview/page-probe'
import { PageRail, usePageThumbs } from './preview/PageRail'
import { SlideRail } from './preview/SlideRail'
import { deckScale, nextDeckCanvas, type DeckCanvas } from './preview/deck-canvas'
import { useStagePan } from './preview/use-stage-pan'
import {
  readExtraSids,
  readPanMessage,
  readPaperReport,
  readSlideReport,
  type ComputedSnapshot,
  type ElementRect,
  type FromInspector,
  type PaperReport,
  type SlideReport,
} from './preview/inspector-protocol'
import inspectorSource from './preview/inspector.js?raw'
import { AiPanel, type AiPreset, type HtmlAiDeps } from './ai/AiPanel'
import { AiAskPopover, type AnchorRect, type AskMode } from './components/AiAskPopover'
import {
  EDIT_QUEUE_MAX,
  buildSelectionInstruction,
  resolveQueueItem,
  type EditQueueItem,
} from './ai/edit-queue'
import { buildProjection } from './ai/redact'
import { changedElements } from './ai/change-marks'
import { ALT_KEY, Breadcrumb, type NodeState } from './components/Breadcrumb'
import {
  Ribbon,
  type PresentKind,
  VIEW_MODES,
  type CanvasMode,
  type ViewMode,
} from './components/Ribbon'
import { AiMark, CropDialog, CutoutDialog, type ImageDialogLabels } from '@genoffice/ui'
import { FloatToolbar } from './components/FloatToolbar'
import { RedactDialog } from './components/RedactDialog'
import { useAiVisible } from './ai-visibility'
import { useMathExtension } from './extensions/math/useMathExtension'
import { redactClearPlan, redactMarkPlan, type RedactPlan } from './document/redact-edit'
import {
  insertOp,
  insertPresetHtml,
  type InsertOptions,
  TEXT_INSERT_KINDS,
  type InsertKind,
} from './document/insert-presets'
import { isDocEmpty } from './document/blank'
import { changedAt, slideAtOffset, slideIndexOf } from './document/deck'
import { ELEMENT_CLIP_MARK, elementClip, pasteHtml, pasteOp } from './document/element-clipboard'
import { documentSkeleton } from './document/skeleton'
import { pageAtScroll, readPageSetup, sheetPeriod } from './document/page-setup'
import { moveTarget } from './document/move-target'
import { StylePanel, type PanelDrafts } from './components/StylePanel'
import { StyleDock } from './components/StyleDock'
import { SlideNotes } from './components/SlideNotes'
import { floatPosition, parseDeclarations } from './document/float-position'
import { readSlideNote, writeSlideNoteOps, type SlideNote } from './document/slide-notes'
import {
  buildParseMap,
  childrenOf,
  elementCovering,
  sourceText,
  type ParseMap,
} from './document/parse-map'
import { compileOps, type HtmlOp, type OpError } from './document/ops'
import { injectBrief, parseBrief, type Brief } from './document/brief'
import { applyPatches } from './document/patch'
import { withPendingEdits } from './document/pending-edits'
import { adoptImageRewrites } from './document/image-rewrites'
import { deriveAutoFileName, deriveNameFromPrompt, derivePageTitleName } from './document/auto-name'
import { runGuardedPrint } from './print-guard'
import { HtmlPrintDialog } from './PrintDialog'
import { buildHtmlCursorProbe } from './print-cursor'
import { startRecoveryCopies } from './recovery-copy'
import type { ExportFormat, SaveMode } from '../shared/ipc'

type LoadStatus = 'loading' | 'ready' | 'error'
type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

interface TextSel {
  sid: number
  textNodeIndex: number
  start: number
  end: number
}

const MIN_ZOOM = 50
const MAX_ZOOM = 200
const ZOOM_STEP = 10
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
const wheelZoomed = (z: number, intent: 'zoom-in' | 'zoom-out') =>
  wheelZoomStepPercent(z, intent === 'zoom-in' ? 1 : -1, MIN_ZOOM, MAX_ZOOM)
const inTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  !!target.closest(
    '.cm-editor, input, textarea, math-field, [contenteditable=""], [contenteditable="true"]',
  )
const PREVIEW_DEBOUNCE_MS = 150
const DEFAULT_ENVELOPE: Envelope = { bom: false, eol: '\n', trailingNewline: true }
/** live style pokes are written to the source as one set_style op this long after the last change */
const STYLE_COMMIT_MS = 600
/** paper: the page laid out on the sheets it prints on */
type Device = 'desktop' | 'tablet' | 'mobile' | 'paper'
const DEVICES: Device[] = ['desktop', 'tablet', 'mobile', 'paper']
const DEVICE_LABELS = {
  desktop: 'devDesktop',
  tablet: 'devTablet',
  mobile: 'devPhone',
  paper: 'devPaper',
} as const
/** desk showing between two sheets of the paper view, frame px */
const PAPER_GAP = 24
/** document scaffolding: selectable in the source, never a target for element ops */
const STRUCTURAL = new Set(['html', 'head', 'body'])
const IS_MAC = /Mac/i.test(navigator.platform)

function readViewMode(): ViewMode {
  const stored = localStorage.getItem('htmlapp.viewMode')
  return VIEW_MODES.includes(stored as ViewMode) ? (stored as ViewMode) : 'preview'
}

function isDarkTheme(): boolean {
  const explicit = document.documentElement.getAttribute('data-theme')
  if (explicit === 'dark') return true
  if (explicit === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** picture bytes as a data URL: inline data, a remote URL through the main-process fetcher, or a file next to the document */
async function loadImageDataUrl(src: string): Promise<string | null> {
  if (/^data:image\//i.test(src)) return src
  if (/^https?:/i.test(src)) {
    const r = await window.htmlApi.fetchImage(src)
    return r ? `data:${r.mime};base64,${r.base64}` : null
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return null
  const r = await window.htmlApi.readImage(src)
  return r ? `data:${r.mime};base64,${r.base64}` : null
}

type SlideKey = 'slidePrev' | 'slideNext' | 'slideFirst' | 'slideLast'

function slideTarget(command: SlideKey, current: number, count: number): number {
  if (command === 'slideFirst') return 0
  if (command === 'slideLast') return count - 1
  if (command === 'slidePrev') return Math.max(0, current - 1)
  return Math.min(count - 1, current + 1)
}

/** the slide keys a deck answers when the page body has focus; arrows only while nothing is selected */
function slideKeyCommand(key: string, nothingSelected: boolean): SlideKey | null {
  if (key === 'PageUp') return 'slidePrev'
  if (key === 'PageDown') return 'slideNext'
  if (key === 'Home') return 'slideFirst'
  if (key === 'End') return 'slideLast'
  if (!nothingSelected) return null
  if (key === 'ArrowUp' || key === 'ArrowLeft') return 'slidePrev'
  if (key === 'ArrowDown' || key === 'ArrowRight') return 'slideNext'
  return null
}

/** write element html + plain text to the system clipboard; false when neither clipboard path works */
async function writeClip(clip: { html: string; text: string }): Promise<boolean> {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([clip.html], { type: 'text/html' }),
          'text/plain': new Blob([clip.text], { type: 'text/plain' }),
        }),
      ])
      return true
    }
  } catch {
    // fall through to the copy-event path
  }
  let wrote = false
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return
    event.clipboardData.setData('text/html', clip.html)
    event.clipboardData.setData('text/plain', clip.text)
    event.preventDefault()
    wrote = true
  }
  document.addEventListener('copy', onCopy)
  try {
    document.execCommand('copy')
  } catch {
    // the copy-event path is unavailable too
  } finally {
    document.removeEventListener('copy', onCopy)
  }
  return wrote
}

export default function App() {
  const { lang, t } = useI18n()
  const tRef = useRef(t)
  tRef.current = t
  // Fallback focus ping: the shell is told whenever this window gains focus
  useSplitPaneFocusPing()
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [path, setPath] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [savedText, setSavedText] = useState('')
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [view, setView] = useState<ViewMode>(readViewMode)
  const [canvasMode, setCanvasModeState] = useState<CanvasMode>('edit')
  /** Present → Fullscreen: the presenting view also takes the whole screen */
  const [presentFull, setPresentFull] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [autoSave, setAutoSave] = useAutoSavePref('htmlapp.autoSave', window.htmlApi)
  const [findTarget, setFindTarget] = useState<FindTarget | null>(null)
  const [findFocus, setFindFocus] = useState<FindFocusRequest>({ field: 'find', nonce: 0 })
  // Settings → General "Default document zoom": start there unless the user
  // already changed the zoom before the answer came back.
  useEffect(() => {
    let alive = true
    void loadDocDefaultZoom(window.htmlApi.getDocDefaultZoom).then((percent) => {
      if (alive) setZoom((current) => (current === 100 ? clampZoom(percent) : current))
    })
    return () => {
      alive = false
    }
  }, [])
  const [cursor, setCursor] = useState<CursorInfo>({ line: 1, col: 1, pos: 0 })
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [draftHtml, setDraftHtml] = useState<string | null>(null)
  const [historyState, setHistoryState] = useState({ undo: false, redo: false })
  const [aiOpen, setAiOpen] = useState(() => aiPanelInitiallyOpen('htmlapp.showAi'))
  // In a split, a secondary pane's panel is forced to the rail; the focus pane keeps its own state
  const { role: paneRole, requestFocus } = useSplitPaneRole()
  const aiPanelOpen = effectiveAiPanelOpen(aiOpen, paneRole)
  // the sidebar switch is a soft hide; it closes the panel when it turns off
  const aiSidebarEnabled = useAiSidebarEnabled(setAiOpen)
  // Settings › Editors and AI: while AI is off no AI part of this editor is drawn
  // (panel, ribbon entries, Ask AI, withholding); turning it back on brings them back
  const aiOn = useAiVisible()
  const aiOnRef = useRef(aiOn)
  aiOnRef.current = aiOn
  const [aiPreset, setAiPreset] = useState<AiPreset | null>(null)
  const [editQueue, setEditQueue] = useState<EditQueueItem[]>([])
  const [askMode, setAskMode] = useState<AskMode | null>(null)
  // AI turned off: the queued AI edits go with the panel, and so does an open Ask AI
  useEffect(() => {
    if (aiOn) return
    setEditQueue((queue) => (queue.length ? [] : queue))
    setAskMode(null)
  }, [aiOn])
  const [selectedSid, setSelectedSid] = useState<number | null>(null)
  const [selectedState, setSelectedState] = useState<NodeState>('static')
  /** elements selected alongside selectedSid (shift / ctrl+click, rubber band): delete,
   * duplicate, style edits and AI requests reach the whole selection */
  const [extraSids, setExtraSids] = useState<number[]>([])
  const extraSidsRef = useRef<number[]>([])
  const setExtras = useCallback((sids: number[]) => {
    // the ref moves with the call: a flush right after must not write to the old selection
    extraSidsRef.current = sids
    setExtraSids(sids)
  }, [])
  const [textSel, setTextSel] = useState<TextSel | null>(null)
  const wrapSelectionRef = useRef<(tag: string) => void>(() => {})
  const moveSelectedRef = useRef<(dir: -1 | 1) => void>(() => {})
  // selected element as the preview sees it: drives the floating toolbar and the style panel
  const [selRect, setSelRect] = useState<ElementRect | null>(null)
  const [selComputed, setSelComputed] = useState<ComputedSnapshot | null>(null)
  const [selText, setSelText] = useState<{
    run: string | null
    index: number
    /** the element edits inline (single run or rich phrasing content) */
    editable: boolean
  }>({
    run: null,
    index: -1,
    editable: false,
  })
  const [pendingCount, setPendingCount] = useState(0)
  const [barSize, setBarSize] = useState({ w: 440, h: 32 })
  const [stageTick, setStageTick] = useState(0)
  const [device, setDevice] = useState<Device>(() => {
    const stored = localStorage.getItem('htmlapp.device')
    return DEVICES.includes(stored as Device) ? (stored as Device) : 'desktop'
  })
  /** the paper the document declares, while the preview shows it on paper */
  const pageSetup = useMemo(() => (device === 'paper' ? readPageSetup(text) : null), [device, text])
  const pageSetupKey = pageSetup ? JSON.stringify(pageSetup) : ''
  const pageSetupRef = useRef(pageSetup)
  pageSetupRef.current = pageSetup
  /** sheets the frame laid the page out on; null until it reports (and outside the paper view) */
  const [paperReport, setPaperReport] = useState<PaperReport | null>(null)
  const paperPagesRef = useRef(1)
  paperPagesRef.current = paperReport?.pages ?? 1
  /** page at the reader's eye in the paper view, 0-based: the thumbnail rail marks it */
  const [paperPage, setPaperPage] = useState(0)
  /** the slides the preview found (two or more): the slide rail lists them */
  const [deck, setDeck] = useState<SlideReport | null>(null)
  /** parse-map version the slide report (and its sids) belong to */
  const [deckVersion, setDeckVersion] = useState(-1)
  /** fixed size the deck slides are laid out at; null for a page that scrolls instead of paging */
  const [deckCanvas, setDeckCanvas] = useState<DeckCanvas | null>(null)
  const deckRef = useRef<SlideReport | null>(null)
  const deckCanvasRef = useRef<DeckCanvas | null>(null)
  /** deckVersion readable from callbacks that outlive a render */
  const deckVersionRef = useRef(-1)
  deckVersionRef.current = deckVersion
  /** speaker notes as last read while the report's sids matched the map, kept across a reload */
  const notesCacheRef = useRef<{
    version: number
    bySlide: Array<{ sid: number | null; note: SlideNote | null }>
  }>({ version: -1, bySlide: [] })
  /** the slide a rail pick / key / reload is waiting to land on; other slide reports are stale */
  const landingTargetRef = useRef<number | null>(null)
  const landingTimerRef = useRef<number | null>(null)
  /** the same target as state, for PreviewFrame's hold-until-landed cover */
  const [landing, setLanding] = useState<number | null>(null)
  /** slide in view; a reload after an edit comes back to it instead of the first one */
  const deckSlideRef = useRef(0)
  /** the last copy/cut of elements: exact source for pasting back while the clip still carries our mark */
  const internalClipRef = useRef<{ html: string; text: string } | null>(null)
  /** the view find switched to split from, to put back on close unless the user changed the view */
  const findViewRestoreRef = useRef<ViewMode | null>(null)
  const findViewAppliedRef = useRef<ViewMode | null>(null)
  /** parse-map version of the served copy: the slide thumbnails load it */
  const [servedVersion, setServedVersion] = useState(-1)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const deviceRef = useRef(device)
  deviceRef.current = device
  /** effective css scale of the frame as rendered, for anchoring a zoom to the point under the pointer */
  const scaleDisplayedRef = useRef(1)
  const zoomAnchorRef = useRef<{
    clientX: number
    clientY: number
    /** point in frame coordinates that must stay under (clientX, clientY) */
    cx: number
    cy: number
  } | null>(null)
  /** Ctrl/⌘+wheel on the stage and inside the frame share one classifier, so a pinch
   * that crosses the frame edge stays one stream. Five points per notch, onto the 5% grid. */
  const zoomWheelRef = useRef<ReturnType<typeof createZoomWheelClassifier> | null>(null)
  const [panelOpen, setPanelOpen] = useState(
    () => localStorage.getItem('htmlapp.stylePanel') !== '0',
  )
  /** the deck style dock is its own remembered choice: closed by default so the slide gets the width */
  const [deckDockOpen, setDeckDockOpen] = useState(
    () => localStorage.getItem('htmlapp.deckDock') === '1',
  )
  const [panelDismissedSid, setPanelDismissedSid] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** a resize / reorder drag is in progress inside the frame: the floating chrome would only get in the way */
  const [dragging, setDragging] = useState(false)
  /** freshly inserted text element: opens for typing once the reloaded frame reports ready */
  const editAfterLoadRef = useRef<number | null>(null)
  const insertedSidRef = useRef<number | null>(null)
  const previewStyleRef = useRef<(styles: Record<string, string | null>) => void>(() => {})
  // a release over the host chrome (or a window switch) never reaches the frame's listeners
  useEffect(() => {
    if (!dragging) return
    const end = () => previewRef.current?.post({ type: 'gx:endDrag' })
    window.addEventListener('mouseup', end, true)
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('mouseup', end, true)
      window.removeEventListener('blur', end)
    }
  }, [dragging])
  const [pictureDialog, setPictureDialog] = useState<{
    kind: 'crop' | 'cutout'
    sid: number
    /** authored src at open time: the result only lands on an <img> that still carries it */
    src: string
    image: string
  } | null>(null)
  /** the range awaiting a label, with the selection text it was opened on */
  const [redactDialog, setRedactDialog] = useState<(SourceRange & { seed: string }) | null>(null)

  const editorRef = useRef<SourceEditorHandle>(null)
  const previewRef = useRef<PreviewFrameHandle>(null)
  const envelopeRef = useRef<Envelope>(DEFAULT_ENVELOPE)
  const printHtml = useMemo(
    () => (pageSetup ? serializeDocText({ text, envelope: envelopeRef.current }) : null),
    [pageSetup, text],
  )
  const { thumbs } = usePageThumbs(printHtml)
  const textRef = useRef('')
  const savedTextRef = useRef('')
  const savingRef = useRef(false)
  const statusRef = useRef<LoadStatus>('loading')
  const pushedTextRef = useRef<string | null>(null)
  const previewTimerRef = useRef<number | null>(null)
  /** parse-map version of the copy currently served to the preview; messages from older copies are ignored */
  const pushedVersionRef = useRef(-1)
  /** versions whose sids the running frame still describes: the loaded copy plus every in-place commit since
   * (style / text edits the frame already showed; they leave the element structure, and so the sids, alone) */
  const frameVersionsRef = useRef<Set<number>>(new Set())
  /** window scroll of the running frame, restored after an edit reloads it */
  const frameScrollRef = useRef<number | null>(null)
  /** bumped on every text change; AI staleness checks compare against lastManualVersionRef */
  const versionRef = useRef(0)
  const lastManualVersionRef = useRef(0)
  const mapRef = useRef<ParseMap | null>(null)
  const mapSourceRef = useRef('')
  const pathRef = useRef<string | null>(null)
  const selectedSidRef = useRef<number | null>(null)
  const editQueueRef = useRef<EditQueueItem[]>([])
  const canvasModeRef = useRef<CanvasMode>('edit')
  const viewRef = useRef(view)
  viewRef.current = view
  /** the undo/redo step in progress: onEditorChange turns to the slide its change landed in */
  const historyStepRef = useRef<'undo' | 'redo' | null>(null)
  const startPresentRef = useRef<((kind: PresentKind) => void) | null>(null)
  const openFindRef = useRef<((replace: boolean) => void) | null>(null)
  const showSlideRef = useRef<((index: number) => void) | null>(null)
  const queueSeqRef = useRef(0)
  /** brief confirmed on the AI card; pinned into the head of the next generated document */
  const briefRef = useRef<Brief | null>(null)
  /** name taken from the first AI request of an untitled document: tab title now, file name at the first save */
  const provisionalNameRef = useRef<string | null>(null)
  const pendingStylesRef = useRef<Record<string, string | null>>({})
  const styleTimerRef = useRef<number | null>(null)
  const flushingStylesRef = useRef(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const stageBoxRef = useRef({ width: 0, height: 0, offsetX: 0, offsetY: 0 })
  /** a deck's slide chrome; the paper view and pages with their own page setup stay plain */
  const isDeck = !!deck && !pageSetup && device !== 'paper'
  /** slides drawn at their own fixed canvas and scaled to the stage (desktop preview only) */
  const deckCanvasMode = isDeck && !!deckCanvas && device === 'desktop'
  const deckCanvasModeRef = useRef(deckCanvasMode)
  deckCanvasModeRef.current = deckCanvasMode
  const frameScale =
    deckCanvasMode && deckCanvas
      ? deckScale(
          { width: stageBoxRef.current.width, height: stageBoxRef.current.height },
          deckCanvas,
          zoom,
        )
      : zoom / 100
  scaleDisplayedRef.current = frameScale
  const { onFramePan } = useStagePan(stageRef, deckCanvasMode && canvasMode !== 'present')
  pathRef.current = path
  textRef.current = text
  editQueueRef.current = editQueue
  canvasModeRef.current = canvasMode
  savedTextRef.current = savedText
  statusRef.current = status
  selectedSidRef.current = selectedSid
  const dirty = text !== savedText

  const getMap = useCallback((): ParseMap => {
    const cached = mapRef.current
    // the initial load swaps the text without bumping the version, so the source itself is part of the key
    if (cached && cached.version === versionRef.current && mapSourceRef.current === textRef.current)
      return cached
    const next = buildParseMap(textRef.current, versionRef.current, cached)
    mapRef.current = next
    mapSourceRef.current = textRef.current
    return next
  }, [])

  const clearLanding = useCallback(() => {
    landingTargetRef.current = null
    setLanding(null)
    if (landingTimerRef.current !== null) {
      window.clearTimeout(landingTimerRef.current)
      landingTimerRef.current = null
    }
  }, [])

  /** a goToSlide is on its way: until it lands (or a second passes), reports for other slides are stale */
  const awaitLanding = useCallback((index: number) => {
    landingTargetRef.current = index
    setLanding(index)
    if (landingTimerRef.current !== null) window.clearTimeout(landingTimerRef.current)
    landingTimerRef.current = window.setTimeout(() => {
      landingTimerRef.current = null
      landingTargetRef.current = null
      setLanding(null)
    }, 1000)
  }, [])

  /** the marks of the AI's last changes are on the page (the card offers to take them off) */
  const [aiMarksShown, setAiMarksShown] = useState(false)
  /** an AI change since the marks were last cleared took text out: no mark shows it */
  const aiUnmarkedRef = useRef(false)
  /**
   * The source pane holds the marks (mapped through later edits); the preview
   * shows them as boxes over the elements they touched. The boxes are the
   * frame's own overlay nodes: never part of the source, a save, an export or a print.
   */
  const postAiMarks = useCallback(() => {
    const ranges = editorRef.current?.aiRanges() ?? []
    if (ranges.length === 0 || canvasModeRef.current === 'present') {
      previewRef.current?.post({ type: 'gx:clearHighlight' })
      return
    }
    const { sids } = changedElements(getMap(), textRef.current, ranges)
    const tokens = getComputedStyle(document.documentElement)
    previewRef.current?.post({
      type: 'gx:highlight',
      sids,
      fill: tokens.getPropertyValue('--color-ai-changed-bg').trim() || undefined,
      line: tokens.getPropertyValue('--color-ai-changed-line').trim() || undefined,
    })
  }, [getMap])
  /** after anything that can add, move or drop marks: the card and the preview follow */
  const syncAiMarks = useCallback(() => {
    const shown = (editorRef.current?.aiRanges().length ?? 0) > 0
    if (!shown) aiUnmarkedRef.current = false
    setAiMarksShown(shown)
    postAiMarks()
  }, [postAiMarks])
  const clearAiMarks = useCallback(() => {
    editorRef.current?.clearHighlights()
    syncAiMarks()
  }, [syncAiMarks])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [pending, info] = await Promise.all([
          window.htmlApi.consumePending(),
          window.htmlApi.getPreviewInfo(),
        ])
        // a crash-recovery copy to open instead: asked (per-file prompt) before
        // any content loads; the original path stays the save target
        const recovered = (await window.htmlApi.recoveryOpen?.()) ?? null
        // a new untitled tab may start with given text (a skill template's copy), taken once
        const seed = pending || recovered ? null : ((await window.htmlApi.takeSeed?.()) ?? null)
        const raw = recovered
          ? recovered.text
          : pending
            ? await window.htmlApi.readFile(pending)
            : (seed ?? '')
        if (cancelled) return
        const doc = parseDocText(raw)
        envelopeRef.current = doc.envelope
        textRef.current = doc.text
        // the frame must never race the first push: serve the buffer before the URL is known to React
        const map0 = getMap()
        window.htmlApi.updatePreview(instrumentForPreview(doc.text, map0, inspectorSource))
        pushedTextRef.current = doc.text
        pushedVersionRef.current = map0.version
        frameVersionsRef.current = new Set([map0.version])
        frameScrollRef.current = null
        deckSlideRef.current = 0
        deckRef.current = null
        deckCanvasRef.current = null
        setDeckCanvas(null)
        clearLanding()
        notesCacheRef.current = { version: -1, bySlide: [] }
        setDeckVersion(-1)
        setServedVersion(map0.version)
        setPath(pending)
        setText(doc.text)
        setBlankTemplatesDismissed(false)
        // a seeded page is new and unsaved: nothing of it is on disk yet; a
        // restored copy is unsaved work (the file on disk is untouched)
        setSavedText(seed !== null || recovered ? '' : doc.text)
        setPreviewUrl(info.url)
        setStatus('ready')
      } catch (err) {
        console.error('[html] open failed:', err)
        if (!cancelled) setStatus('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [getMap, clearLanding])

  // mirror dirtiness to the main process (close prompt) — untitled blank docs never count
  useEffect(() => {
    if (status !== 'ready') return
    window.htmlApi.setDirty(dirty || pendingCount > 0)
  }, [dirty, pendingCount, status])

  /**
   * Serve the current source to html-preview://. `reload` = false for a commit the frame already
   * displays (a style poke or an inline text edit it made itself): the buffer is refreshed so the
   * next real reload and exports see it, but the running frame stays, without the flash and the
   * scroll jump of a reload, and keeps talking under its own (older) version.
   */
  const pushPreview = useCallback(
    (nextText: string, reload = true) => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current)
        previewTimerRef.current = null
      }
      if (pushedTextRef.current === nextText) return
      const map = getMap()
      window.htmlApi.updatePreview(instrumentForPreview(nextText, map, inspectorSource))
      pushedTextRef.current = nextText
      pushedVersionRef.current = map.version
      setServedVersion(map.version)
      if (reload) {
        frameVersionsRef.current = new Set([map.version])
        // the reloaded frame starts on slide 0; wait for it to land back on ours
        if (deckSlideRef.current > 0) awaitLanding(deckSlideRef.current)
        setPreviewNonce((n) => n + 1)
      } else {
        frameVersionsRef.current.add(map.version)
        // an in-place push leaves the element structure (and the sids) alone
        setDeckVersion(map.version)
      }
    },
    [awaitLanding, getMap],
  )
  // push the instrumented buffer to html-preview:// and reload the frame, debounced per keystroke
  useEffect(() => {
    if (
      status !== 'ready' ||
      (view === 'source' && canvasMode !== 'present') ||
      pushedTextRef.current === text
    )
      return
    if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current)
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null
      pushPreview(text)
    }, PREVIEW_DEBOUNCE_MS)
    return () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current)
        previewTimerRef.current = null
      }
    }
  }, [text, view, canvasMode, status, pushPreview])

  useEffect(() => {
    localStorage.setItem('htmlapp.viewMode', view)
  }, [view])
  const frameMode = (mode: CanvasMode) => (mode === 'edit' ? 'inspect' : 'browse')
  const prevCanvasModeRef = useRef(canvasMode)
  useEffect(() => {
    // a presentation lets links navigate the frame; coming back reloads the instrumented document
    if (prevCanvasModeRef.current === 'present' && canvasMode !== 'present')
      setPreviewNonce((n) => n + 1)
    prevCanvasModeRef.current = canvasMode
    previewRef.current?.post({ type: 'gx:setMode', mode: frameMode(canvasMode) })
  }, [canvasMode])

  useEffect(() => {
    rememberAiPanelOpen('htmlapp.showAi', aiOpen)
  }, [aiOpen])

  useEffect(() => {
    localStorage.setItem('htmlapp.device', device)
  }, [device])

  // only the desktop preview draws a deck at its own fixed canvas
  useEffect(() => {
    if (device === 'desktop' || deckCanvasRef.current === null) return
    deckCanvasRef.current = null
    setDeckCanvas(null)
  }, [device])

  /** hand the frame the page box and the chrome colours it draws the desk with (it cannot read tokens) */
  const postPaper = useCallback(() => {
    const setup = pageSetupRef.current
    const stage = stageRef.current
    if (!setup || !stage) {
      previewRef.current?.post({ type: 'gx:setPaged', paper: null })
      return
    }
    const css = getComputedStyle(stage)
    previewRef.current?.post({
      type: 'gx:setPaged',
      paper: {
        width: setup.width,
        height: setup.height,
        marginTop: setup.marginTop,
        marginBottom: setup.marginBottom,
        gap: PAPER_GAP,
        desk: css.backgroundColor,
        ink: css.getPropertyValue('--text-muted').trim() || css.color,
      },
    })
  }, [])
  useEffect(() => {
    if (!pageSetupKey) setPaperReport(null)
    postPaper()
  }, [pageSetupKey, postPaper])

  useEffect(() => {
    localStorage.setItem('htmlapp.stylePanel', panelOpen ? '1' : '0')
  }, [panelOpen])

  useEffect(() => {
    localStorage.setItem('htmlapp.deckDock', deckDockOpen ? '1' : '0')
  }, [deckDockOpen])

  // the frame draws its own editing overlays: hand it the on-screen scale so they keep their size
  const postChromeScale = useCallback((scale: number) => {
    previewRef.current?.post({ type: 'gx:chromeScale', scale })
  }, [])

  useEffect(() => {
    postChromeScale(frameScale)
  }, [frameScale, postChromeScale])

  const measureStage = useCallback(() => {
    const stageEl = stageRef.current
    const stage = stageEl?.getBoundingClientRect()
    const host = stageEl?.querySelector('.preview-host')?.getBoundingClientRect()
    const width = stage?.width ?? 0
    const height = stage?.height ?? 0
    // the floating chrome is positioned in content coordinates and scrolls with the stage
    const scrollLeft = stageEl?.scrollLeft ?? 0
    const scrollTop = stageEl?.scrollTop ?? 0
    const offsetX = stage && host ? host.left - stage.left + scrollLeft : 0
    const offsetY = stage && host ? host.top - stage.top + scrollTop : 0
    const prev = stageBoxRef.current
    if (
      prev.width === width &&
      prev.height === height &&
      prev.offsetX === offsetX &&
      prev.offsetY === offsetY
    )
      return
    stageBoxRef.current = { width, height, offsetX, offsetY }
    setStageTick((n) => n + 1)
  }, [])

  // the device host is centred in the stage: any stage resize (split view, AI dock, device) moves it
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || status !== 'ready') return
    const ro = new ResizeObserver(measureStage)
    ro.observe(stage)
    return () => ro.disconnect()
  }, [status, measureStage])

  /** remember the frame point under the pointer so a zoom keeps it there on a fixed-canvas deck */
  const anchorZoomAt = useCallback((clientX: number, clientY: number) => {
    if (!deckCanvasModeRef.current) return
    const stage = stageRef.current
    const host = stage?.querySelector('.preview-host')?.getBoundingClientRect()
    const scale = scaleDisplayedRef.current
    if (!stage || !host || !(scale > 0)) return
    zoomAnchorRef.current = {
      clientX,
      clientY,
      cx: (clientX - host.left) / scale,
      cy: (clientY - host.top) / scale,
    }
  }, [])

  const anchorZoomAtStageCenter = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (rect) anchorZoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2)
  }, [anchorZoomAt])

  // runs after the zoomed frame is laid out: shift the stage scroll so the anchored point stays put
  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current
    zoomAnchorRef.current = null
    if (!anchor || !deckCanvasModeRef.current) return
    const stage = stageRef.current
    const host = stage?.querySelector('.preview-host')?.getBoundingClientRect()
    const scale = scaleDisplayedRef.current
    if (!stage || !host) return
    stage.scrollLeft += host.left - (anchor.clientX - anchor.cx * scale)
    stage.scrollTop += host.top - (anchor.clientY - anchor.cy * scale)
  }, [zoom])

  useLayoutEffect(() => {
    measureStage()
  }, [
    status,
    view,
    device,
    zoom,
    aiOpen,
    panelOpen,
    deckDockOpen,
    panelDismissedSid,
    selectedSid,
    deckCanvasMode,
    deckCanvas,
    canvasMode,
    measureStage,
  ])

  useLayoutEffect(() => {
    const el = barRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.width && (r.width !== barSize.w || r.height !== barSize.h))
      setBarSize({ w: r.width, h: r.height })
  }, [selRect, selText.run, barSize.w, barSize.h])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(id)
  }, [notice])

  const refreshHistory = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    const undo = editor.canUndo()
    const redo = editor.canRedo()
    setHistoryState((prev) => (prev.undo === undo && prev.redo === redo ? prev : { undo, redo }))
  }, [])

  /** every text change goes through here so the version counter and the map cache stay coherent */
  const commitText = useCallback(
    (next: string, manual: boolean, preservePending = false) => {
      textRef.current = next
      versionRef.current += 1
      if (manual) lastManualVersionRef.current = versionRef.current
      // text-range coordinates never survive a document change
      setTextSel(null)
      // any other document change reloads the preview and drops the live pokes; forget them too rather than
      // committing them later against sids the rebuilt parse map may have reassigned
      if (!flushingStylesRef.current && !preservePending) {
        if (styleTimerRef.current !== null) window.clearTimeout(styleTimerRef.current)
        styleTimerRef.current = null
        pendingStylesRef.current = {}
        setPendingCount(0)
      }
      setText(next)
      refreshHistory()
    },
    [refreshHistory],
  )

  const onEditorChange = useCallback(
    (next: string) => {
      const before = textRef.current
      const step = historyStepRef.current
      historyStepRef.current = null
      commitText(next, true)
      // typing in the source takes the marks off, as before
      clearAiMarks()
      if (!step) return
      // an undo/redo landed in another slide: turn to the slide the change is in
      const at = changedAt(before, next)
      const report = deckRef.current
      if (at === null || !report) return
      const slide = slideAtOffset(getMap(), report.sids, at)
      if (slide >= 0 && slide !== deckSlideRef.current) showSlideRef.current?.(slide)
    },
    [commitText, clearAiMarks, getMap],
  )

  /** compile + apply one batch; manual batches are not highlighted and count as user edits for AI staleness */
  const applyOps = useCallback(
    (
      ops: HtmlOp[],
      manual: boolean,
    ): { ok: true; ranges: Array<[number, number]> } | { ok: false; errors: OpError[] } => {
      const base = textRef.current
      const compiled = compileOps(base, getMap(), ops)
      if (compiled.errors.length > 0) return { ok: false, errors: compiled.errors }
      const editor = editorRef.current
      const ranges = editor
        ? editor.applyPatches(compiled.patches, !manual)
        : compiled.patches.map((p) => [p.from, p.from + p.text.length] as [number, number])
      commitText(applyPatches(base, compiled.patches), manual)
      if (!manual && ranges.some(([a, b]) => b <= a)) aiUnmarkedRef.current = true
      syncAiMarks()
      return { ok: true, ranges }
    },
    [commitText, getMap, syncAiMarks],
  )

  const flushStylesRef = useRef<(() => void) | null>(null)
  const flushDraftsRef = useRef<(() => void) | null>(null)
  /** the speaker notes strip's uncommitted text, committed before anything reads the source */
  const flushNotesRef = useRef<(() => void) | null>(null)
  /** the panel's open drafts, read without committing them */
  const peekDraftsRef = useRef<(() => PanelDrafts) | null>(null)
  /** what a save would write now, pending edits included, nothing committed (set each render) */
  const sourceWithPendingRef = useRef<() => string>(() => textRef.current)
  /** land live style pokes and open panel drafts in the source before anything reads, saves or edits it */
  const flushPending = useCallback(() => {
    flushDraftsRef.current?.()
    flushStylesRef.current?.()
    flushNotesRef.current?.()
  }, [])

  const replaceAll = useCallback(
    (html: string, highlight: boolean) => {
      flushPending()
      // a generated document carries the confirmed brief so later turns (and re-opens) stay anchored to it
      const pinned =
        highlight && briefRef.current && !parseBrief(html)
          ? injectBrief(html, briefRef.current)
          : html
      editorRef.current?.replaceDoc(pinned, highlight)
      // a new page, not an edit of the one on screen: it opens at the top
      frameScrollRef.current = null
      commitText(pinned, false)
      aiUnmarkedRef.current = false
      syncAiMarks()
    },
    [commitText, flushPending, syncAiMarks],
  )

  /** apply a toolbar/inspector batch; the selection follows the edited element (or clears when it is gone) */
  const runManual = useCallback(
    (
      ops: HtmlOp[],
      follow: 'reselect' | 'clear' | 'keep' | 'inserted' = 'reselect',
      opts: {
        /** the frame already shows exactly this result (its own inline edit / live style): no reload */
        inPlace?: boolean
      } = {},
    ) => {
      // live style pokes and open panel drafts are written first, while their sid still names the element they were made on
      flushPending()
      const before = selectedSidRef.current
      const r = applyOps(ops, true)
      if (!r.ok) {
        const first = r.errors[0]
        // a text node the source does not have is text the page script wrote
        const dynamic =
          first?.kind === 'bad_args' && /^text node \S+ does not exist$/.test(first.message)
        setNotice(dynamic ? tRef.current('nodeDynamic') : htmlDeckText(lang, 'editFailed'))
        return false
      }
      if (opts.inPlace) pushPreview(textRef.current, false)
      if (follow === 'clear') {
        selectSidRef.current?.(null, {})
        return true
      }
      if (follow === 'inserted' || (follow === 'reselect' && before !== null)) {
        const map = getMap()
        // sids are matched by path, so after a move / rename / replace the old sid may now name the
        // sibling that took the old position; re-derive the target from the largest applied range
        const relocates = ops.some(
          (o) => o.op === 'move' || o.op === 'set_tag' || o.op === 'replace_element',
        )
        const widest = r.ranges.reduce<[number, number] | null>(
          (best, cur) => (!best || cur[1] - cur[0] > best[1] - best[0] ? cur : best),
          null,
        )
        // moved chunks carry their line's indentation and newline; trim so the covering
        // element is the moved element itself, not its parent
        const trimmed = (() => {
          if (!widest) return null
          const src = textRef.current
          let [a, b] = widest
          while (a < b && /\s/.test(src[a]!)) a++
          while (b > a && /\s/.test(src[b - 1]!)) b--
          return [a, b] as [number, number]
        })()
        const covering = trimmed ? elementCovering(map, trimmed[0], trimmed[1]) : null
        if (follow === 'inserted') {
          const target = covering && !STRUCTURAL.has(covering.tag) ? covering.sid : null
          insertedSidRef.current = target
          selectSidRef.current?.(target, { reveal: true })
          return true
        }
        if (relocates && trimmed) {
          selectSidRef.current?.(covering && !STRUCTURAL.has(covering.tag) ? covering.sid : null, {
            reveal: true,
          })
        } else if (before !== null && !map.bySid.has(before)) {
          selectSidRef.current?.(covering && !STRUCTURAL.has(covering.tag) ? covering.sid : null, {
            reveal: true,
          })
        }
      }
      return true
    },
    [applyOps, getMap, flushPending, pushPreview, lang],
  )

  const mathExtension = useMathExtension({
    flush: flushPending,
    read: () => ({
      source: textRef.current,
      identity: pathRef.current,
      map: getMap(),
      sid: selectedSidRef.current,
    }),
    apply: (ops) => runManual(ops, 'inserted'),
    unavailable: () => setNotice(t('insertNoBody')),
  })
  const openMathRef = mathExtension.openRef

  /**
   * Land a redaction plan. The marks the op vocabulary can express go through
   * `runManual`, so they are validated, journaled and undoable like any toolbar
   * edit; the one insertion that no op can address (the comment in front of a
   * `<script>` literal) is spliced through the same patch primitive and the same
   * commit path, one step earlier in the pipeline.
   */
  const applyRedaction = useCallback(
    (plan: RedactPlan | null): boolean => {
      if (!plan) return false
      if (plan.ops.length > 0) return runManual(plan.ops, 'keep')
      if (plan.patches.length === 0) return false
      // pending style pokes land first: they move the offsets the plan was built on
      flushPending()
      const base = textRef.current
      editorRef.current?.applyPatches(plan.patches, false)
      commitText(applyPatches(base, plan.patches), true)
      return true
    },
    [commitText, flushPending, runManual],
  )

  /**
   * The source pane's "hide this from the model" command.
   *
   * An already-marked region is taken off rather than labelled again, which is
   * what makes coming back to a mark undo it. The seed is collapsed to one line
   * because a selection can cross lines and the label goes into a single-line
   * field — and because a label is meant to name the span, not quote it. The raw
   * selection is kept alongside it: a mark may only be written over the exact text
   * the reader was looking at when they opened the dialog.
   */
  const onRedactSelection = useCallback(
    (range: SourceRange) => {
      flushPending()
      const base = textRef.current
      // the page changed while the menu was open: the range no longer covers what was selected
      if (base.slice(range.from, range.to) !== range.text) return
      const clear = redactClearPlan(base, getMap(), range.from, range.to)
      if (clear) {
        applyRedaction(clear)
        return
      }
      setRedactDialog({ ...range, seed: range.text.replace(/\s+/g, ' ').trim() })
    },
    [applyRedaction, flushPending, getMap],
  )

  /** the label is in: write the mark, unless the range moved out from under the dialog */
  const confirmRedaction = useCallback(
    (label: string) => {
      const range = redactDialog
      setRedactDialog(null)
      if (!range) return
      flushPending()
      const base = textRef.current
      if (base.slice(range.from, range.to) !== range.text) return
      applyRedaction(redactMarkPlan(base, getMap(), range.from, range.to, label))
      editorRef.current?.focus()
    },
    [applyRedaction, flushPending, getMap, redactDialog],
  )

  const cancelRedaction = useCallback(() => {
    setRedactDialog(null)
    editorRef.current?.focus()
  }, [])

  // ── selection model: one current element shared by the preview, the source pane, the toolbar and the AI ──

  const selectSidRef = useRef<
    | ((
        sid: number | null,
        opts: { reveal?: boolean; toPreview?: boolean; state?: NodeState },
      ) => void)
    | null
  >(null)

  const selectSid = useCallback(
    (
      sid: number | null,
      opts: { reveal?: boolean; toPreview?: boolean; state?: NodeState } = {},
    ) => {
      if (sid !== selectedSidRef.current || extraSidsRef.current.length) flushPending()
      if (extraSidsRef.current.length) setExtras([])
      setSelectedSid(sid)
      setSelectedState(opts.state ?? 'static')
      setTextSel(null)
      // geometry, styles and text run all belong to the previous element; the frame re-reports them via gx:rect
      setSelRect(null)
      setSelComputed(null)
      setSelText({ run: null, index: -1, editable: false })
      if (opts.toPreview !== false) previewRef.current?.post({ type: 'gx:select', sid })
      if (sid !== null && opts.reveal) {
        const e = getMap().bySid.get(sid)
        if (e) editorRef.current?.revealRange(e.range[0], e.range[1], false)
      }
    },
    [getMap, flushPending, setExtras],
  )
  selectSidRef.current = selectSid

  /** the whole selection, first-selected first; extras the source no longer has are left out */
  const selectionSids = useCallback((): number[] => {
    const primary = selectedSidRef.current
    if (primary === null) return []
    const map = getMap()
    const extras = extraSidsRef.current.filter((sid) => sid !== primary && map.bySid.has(sid))
    return [primary, ...extras]
  }, [getMap])

  /** drop a selection that sits on a slide other than the shown one; elements outside every slide stay */
  const clearOffSlideSelection = useCallback(
    (index: number) => {
      const report = deckRef.current
      const primary = selectedSidRef.current
      if (!report || primary === null) return
      const map = getMap()
      const hidden = (sid: number) => {
        const at = slideIndexOf(map, report.sids, sid)
        return at >= 0 && at !== index
      }
      if (hidden(primary)) {
        selectSid(null, {})
        return
      }
      if (extraSidsRef.current.length) {
        const kept = extraSidsRef.current.filter((sid) => !hidden(sid))
        if (kept.length !== extraSidsRef.current.length) {
          setExtras(kept)
          previewRef.current?.post({ type: 'gx:selectExtra', sids: kept })
        }
      }
    },
    [getMap, selectSid, setExtras],
  )

  /** show a slide of the deck: the one path a rail pick, a key command, find and undo all take */
  const showSlide = useCallback(
    (index: number) => {
      const report = deckRef.current
      if (!report || report.count < 2) return
      const next = Math.max(0, Math.min(report.count - 1, index))
      // pending style pokes and panel drafts belong to the selection as it is; land them first
      flushPending()
      clearOffSlideSelection(next)
      deckSlideRef.current = next
      const updated = { ...report, current: next }
      deckRef.current = updated
      setDeck(updated)
      awaitLanding(next)
      previewRef.current?.post({ type: 'gx:goToSlide', index: next })
    },
    [awaitLanding, clearOffSlideSelection, flushPending],
  )
  showSlideRef.current = showSlide

  const slideCommand = useCallback(
    (command: SlideKey) => {
      const report = deckRef.current
      if (!report || report.count < 2) return
      showSlide(slideTarget(command, deckSlideRef.current, report.count))
    },
    [showSlide],
  )

  /** a find hit became active: turn to its slide and select the element it sits in */
  const onFindActivate = useCallback(
    (from: number, to: number) => {
      const map = getMap()
      const report = deckRef.current
      if (report) {
        const slide = slideAtOffset(map, report.sids, from)
        if (slide >= 0 && slide !== deckSlideRef.current) showSlide(slide)
      }
      const hit = elementCovering(map, from, Math.max(from + 1, to))
      if (hit && !STRUCTURAL.has(hit.tag)) selectSid(hit.sid, { toPreview: true })
    },
    [getMap, selectSid, showSlide],
  )

  /** sid of the slide the reader is on, when the deck has a source element for it */
  const shownSlideSid = useCallback((): number | undefined => {
    const sid = deckRef.current?.sids[deckSlideRef.current]
    return typeof sid === 'number' ? sid : undefined
  }, [])

  const duplicateSelected = useCallback(() => {
    // pending pokes are written first: the copies must carry them, and the offsets below are of that text
    flushPending()
    const map = getMap()
    const src = textRef.current
    const picked = selectionSids().flatMap((sid) => map.bySid.get(sid) ?? [])
    if (!picked.length) return
    const copy = (e: (typeof picked)[number]) => `\n${src.slice(e.range[0], e.range[1])}`
    const done = runManual(
      picked.map((e) => ({ op: 'insert_html', sid: e.sid, position: 'after', html: copy(e) })),
    )
    if (!done || picked.length === 1) return
    // A sid follows its element's path, and a copy inserted ahead of a selected sibling takes
    // that sibling's path. Find the originals again by where each one starts now: its old
    // start plus every copy that went in before it.
    const after = getMap()
    const sids = picked.flatMap((e) => {
      const start = picked.reduce(
        (at, p) => (p.range[1] <= e.range[0] ? at + copy(p).length : at),
        e.range[0],
      )
      return after.elements.find((el) => el.startTag[0] === start)?.sid ?? []
    })
    selectSid(sids[0] ?? null)
    setExtras(sids.slice(1))
  }, [flushPending, getMap, runManual, selectSid, selectionSids, setExtras])

  /** copy the selected elements as html + text; cut removes them once the clipboard has them */
  const copySelection = useCallback(
    async (cut: boolean): Promise<boolean> => {
      if (statusRef.current !== 'ready' || canvasModeRef.current === 'present') return false
      flushPending()
      const map = getMap()
      const sids = selectionSids()
      if (sids.length === 0) return false
      const clip = elementClip(textRef.current, map, sids)
      if (!clip) return false
      internalClipRef.current = clip
      if (!(await writeClip(clip))) return false
      if (!cut) return true
      const after = getMap()
      const still = selectionSids().filter((sid) => after.bySid.has(sid))
      if (still.length === 0) return true
      return runManual(
        still.map((sid) => ({ op: 'remove', sid })),
        'clear',
      )
    },
    [flushPending, getMap, runManual, selectionSids],
  )

  const pasteClipboard = useCallback(async () => {
    if (statusRef.current !== 'ready' || canvasModeRef.current === 'present') return
    let html = ''
    let text = ''
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read()
        for (const item of items) {
          if (!html && item.types.includes('text/html'))
            html = await (await item.getType('text/html')).text()
          if (!text && item.types.includes('text/plain'))
            text = await (await item.getType('text/plain')).text()
          if (html || text) break
        }
      }
    } catch {
      // the browser may refuse clipboard reads; the app's own copy still stands
    }
    if (!html && !text) {
      try {
        text = (await navigator.clipboard.readText()) || ''
      } catch {
        // no access to the system clipboard either
      }
    }
    const internal = internalClipRef.current
    // our own copy is exact while the system clipboard still carries its mark; when the
    // clipboard could not be read at all, the app's last copy is all there is
    const own = html.includes(ELEMENT_CLIP_MARK) || (!html && !text)
    const useInternal = !!(internal && own)
    const clip = useInternal ? internal : { html, text }
    if (!clip.html && !clip.text) return
    // the document may have changed while the clipboard was read
    flushPending()
    const map = getMap()
    // only our own remembered copy is trusted; a mark read back from the system clipboard is not
    const insert = pasteHtml(textRef.current, clip, useInternal)
    if (!insert) return
    const selected =
      selectedSidRef.current !== null ? map.bySid.get(selectedSidRef.current) : undefined
    const op = pasteOp(map, selected, insert, shownSlideSid())
    if (!op) {
      setNotice(tRef.current('insertNoBody'))
      return
    }
    runManual([op], 'inserted')
  }, [flushPending, getMap, runManual, shownSlideSid])

  /** a slide rail command: one undo step, then the reload lands on the slide it chose */
  const applySlideOps = useCallback(
    (ops: HtmlOp[], select: number): boolean => {
      if (!runManual(ops, 'clear')) return false
      const report = deckRef.current
      if (!report) return true
      const delta = ops.reduce(
        (n, op) => n + (op.op === 'insert_html' ? 1 : op.op === 'remove' ? -1 : 0),
        0,
      )
      const count = Math.max(1, report.count + delta)
      const next = Math.max(0, Math.min(count - 1, select))
      const updated = { ...report, count, current: next }
      deckRef.current = updated
      deckSlideRef.current = next
      // the old sids no longer name these slides: do not show a stale slide's note meanwhile
      notesCacheRef.current = { version: -1, bySlide: [] }
      setDeck(updated)
      // reload right away so the old frame cannot report the deck it still shows
      pushPreview(textRef.current)
      if (next > 0) awaitLanding(next)
      else clearLanding()
      return true
    },
    [runManual, pushPreview, awaitLanding, clearLanding],
  )

  /** write a speaker notes edit against the report the slide sids belong to */
  const commitSlideNote = useCallback(
    (slideIndex: number, next: string) => {
      const report = deckRef.current
      if (!report) return
      const sid = report.sids[slideIndex]
      if (typeof sid !== 'number') return
      const map = getMap()
      if (map.version !== deckVersionRef.current) return
      const ops = writeSlideNoteOps(textRef.current, map, report.sids, sid, next)
      if (!ops.length) return
      if (!runManual(ops, 'keep')) return
      // keep the displayed note in step with what was just written while the frame reloads
      const after = getMap()
      if (after.bySid.has(sid) && notesCacheRef.current.version === deckVersionRef.current)
        notesCacheRef.current.bySlide[slideIndex] = {
          sid,
          note: readSlideNote(textRef.current, after, sid),
        }
    },
    [getMap, runManual],
  )

  /** undo or redo, marking the change so onEditorChange follows it to its slide */
  const stepHistory = useCallback((action: 'undo' | 'redo') => {
    const editor = editorRef.current
    if (!editor) return
    // CodeMirror reports the change synchronously through onChange while this flag is set
    historyStepRef.current = action
    const moved = action === 'undo' ? editor.undo() : editor.redo()
    if (!moved) historyStepRef.current = null
  }, [])

  /** numbered pins for queued edits; stale items (element gone) get no pin */
  const postMarks = useCallback(() => {
    const items = canvasModeRef.current === 'present' ? [] : editQueueRef.current
    // no getMap() before the document is loaded: it would cache an empty map under version 0
    const map = items.length ? getMap() : null
    const src = textRef.current
    // one pin per element; several queued edits on the same element share it and list their ordinals
    const bySid = new Map<number, string[]>()
    const proj = map && buildProjection(src, map)
    items.forEach((item, i) => {
      const target = proj && resolveQueueItem(proj, map, item).target
      if (target) bySid.set(target.sid, [...(bySid.get(target.sid) ?? []), String(i + 1)])
    })
    const marks = [...bySid].map(([sid, ordinals]) => ({ sid, label: ordinals.join('·') }))
    previewRef.current?.post({ type: 'gx:mark', marks })
  }, [getMap])
  useEffect(postMarks, [editQueue, canvasMode, postMarks])
  // presenting hides the marks of the AI's changes, as it hides the queue pins
  useEffect(postAiMarks, [canvasMode, postAiMarks])

  const onInspectorMessage = useCallback(
    (msg: FromInspector) => {
      // a click that lands while the frame is reloading carries sids from the previous copy
      if (!frameVersionsRef.current.has(msg.version)) return
      switch (msg.type) {
        case 'gx:editMath':
          if (canvasModeRef.current === 'edit' && Number.isSafeInteger(msg.sid))
            openMathRef.current(msg.sid, msg.version)
          return
        case 'gx:ready': {
          previewRef.current?.post({ type: 'gx:theme', dark: isDarkTheme() })
          previewRef.current?.post({ type: 'gx:setMode', mode: frameMode(canvasModeRef.current) })
          postChromeScale(scaleDisplayedRef.current)
          // the fresh copy starts at the top; the side margins follow until the scroll below lands
          stageRef.current?.style.setProperty('--paper-scroll', '0px')
          setPaperPage(0)
          if (pageSetupRef.current) postPaper()
          // an edit reloaded the page under the reader: put it back where it was before selecting
          if (frameScrollRef.current !== null)
            previewRef.current?.post({ type: 'gx:scrollTo', y: frameScrollRef.current })
          // a deck starts on its first slide: put the reader back on the one they were at
          if (deckSlideRef.current > 0) {
            awaitLanding(deckSlideRef.current)
            previewRef.current?.post({ type: 'gx:goToSlide', index: deckSlideRef.current })
          }
          const sid = selectedSidRef.current
          if (sid !== null) previewRef.current?.post({ type: 'gx:select', sid })
          if (sid !== null && extraSidsRef.current.length)
            previewRef.current?.post({ type: 'gx:selectExtra', sids: extraSidsRef.current })
          if (editAfterLoadRef.current !== null && editAfterLoadRef.current === sid)
            previewRef.current?.post({ type: 'gx:beginTextEdit', sid })
          editAfterLoadRef.current = null
          postMarks()
          // the reloaded copy has no boxes yet: the marks of the AI's changes go back on
          postAiMarks()
          return
        }
        case 'gx:markClick': {
          const map = getMap()
          const proj = buildProjection(textRef.current, map)
          // a shared pin opens the most recent edit on that element; the others stay reachable from the queue card
          const item = editQueueRef.current
            .filter((q) => resolveQueueItem(proj, map, q).target?.sid === msg.sid)
            .at(-1)
          if (!item) return
          selectSid(item.sid, { reveal: true })
          setAskMode({ kind: 'edit', qid: item.qid })
          return
        }
        case 'gx:select': {
          if (!msg.element || msg.dynamic || msg.element.sid === null) {
            if (msg.element) {
              flushPending()
              setExtras([])
              setSelectedSid(null)
              setSelectedState('dynamic')
              setNotice(tRef.current('nodeDynamic'))
            } else selectSid(null, { toPreview: false })
            return
          }
          const map = getMap()
          const e = map.bySid.get(msg.element.sid)
          if (!e) {
            selectSid(null, { toPreview: false })
            return
          }
          const src = textRef.current
          const tag = src.slice(e.startTag[0], e.startTag[1])
          const cls = (/\sclass\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? '')
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .sort()
            .join(' ')
          const liveCls = msg.element.className.trim().split(/\s+/).filter(Boolean).sort().join(' ')
          const srcText = sourceText(src, e)
          const liveText = msg.element.text
          const textMatches =
            srcText.length > 400 ? srcText.startsWith(liveText.slice(0, 380)) : srcText === liveText
          const dirty =
            cls !== liveCls ||
            childrenOf(map, e.sid).length !== msg.element.childElementCount ||
            !textMatches
          selectSid(e.sid, { reveal: true, toPreview: false, state: dirty ? 'dirty' : 'static' })
          setSelRect(msg.element.rect)
          setSelComputed(msg.element.computed)
          setSelText({
            run: msg.element.textRun,
            index: msg.element.textRunIndex,
            editable: msg.element.inlineEditable,
          })
          return
        }
        case 'gx:hover':
          return
        case 'gx:rect':
          if (msg.sid !== selectedSidRef.current) return
          setSelRect((prev) =>
            prev &&
            prev.x === msg.rect.x &&
            prev.y === msg.rect.y &&
            prev.width === msg.rect.width &&
            prev.height === msg.rect.height
              ? prev
              : msg.rect,
          )
          if (msg.computed !== undefined) setSelComputed(msg.computed)
          if (msg.textRun !== undefined) {
            const run = msg.textRun
            const index = msg.textRunIndex ?? -1
            const editable = !!msg.inlineEditable
            setSelText((prev) =>
              prev.run === run && prev.index === index && prev.editable === editable
                ? prev
                : { run, index, editable },
            )
          }
          return
        case 'gx:textSelect':
          setTextSel({
            sid: msg.sid,
            textNodeIndex: msg.textNodeIndex,
            start: msg.start,
            end: msg.end,
          })
          return
        case 'gx:textEditCommit':
          runManual(
            [{ op: 'set_text_node', sid: msg.sid, index: msg.textNodeIndex, text: msg.newText }],
            'reselect',
            { inPlace: true },
          )
          return
        case 'gx:scroll':
          frameScrollRef.current = msg.y
          if (Number.isFinite(msg.y))
            stageRef.current?.style.setProperty('--paper-scroll', `${msg.y}px`)
          if (pageSetupRef.current && Number.isFinite(msg.y)) {
            const viewHeight = (stageRef.current?.clientHeight ?? 0) / (zoomRef.current / 100)
            const period = sheetPeriod(pageSetupRef.current, PAPER_GAP)
            setPaperPage(pageAtScroll(msg.y, viewHeight, period, paperPagesRef.current))
          }
          return
        case 'gx:multiSelect': {
          const map = getMap()
          const sids = readExtraSids(msg.sids).filter((sid) => {
            const e = map.bySid.get(sid)
            return !!e && !STRUCTURAL.has(e.tag)
          })
          // style pokes still waiting were made on the selection as it was
          flushPending()
          setExtras(sids)
          return
        }
        case 'gx:paged':
          setPaperReport(readPaperReport(msg))
          return
        case 'gx:slides': {
          const report = readSlideReport(msg)
          if (!report) return
          // a held arrow key or a reload briefly reports another slide before the picked one lands
          const landing = landingTargetRef.current
          if (landing !== null && report.current !== landing) return
          const shown = report.count >= 2 ? report : null
          const changed = report.current !== deckSlideRef.current
          deckSlideRef.current = report.current
          deckRef.current = shown
          setDeck(shown)
          setDeckVersion(msg.version)
          // a fixed canvas only on the desktop preview, never on paper
          const canvas =
            deviceRef.current === 'desktop' && !pageSetupRef.current
              ? nextDeckCanvas(deckCanvasRef.current, shown)
              : null
          if (canvas !== deckCanvasRef.current) {
            deckCanvasRef.current = canvas
            setDeckCanvas(canvas)
          }
          if (changed && shown) {
            flushPending()
            clearOffSlideSelection(report.current)
          }
          return
        }
        case 'gx:landed': {
          if (!Number.isInteger(msg.index) || msg.index < 0) return
          // an older goToSlide finishing late must not end the wait for the last picked slide
          if (landingTargetRef.current !== msg.index) return
          clearLanding()
          const report = deckRef.current
          if (!report) return
          const index = Math.min(msg.index, Math.max(report.count - 1, 0))
          if (index === deckSlideRef.current) return
          deckSlideRef.current = index
          const updated = { ...report, current: index }
          deckRef.current = updated
          setDeck(updated)
          flushPending()
          clearOffSlideSelection(index)
          return
        }
        case 'gx:pan': {
          const pan = readPanMessage(msg)
          if (pan) onFramePan(pan)
          return
        }
        case 'gx:htmlEditCommit':
          runManual([{ op: 'set_inner_html', sid: msg.sid, html: msg.html }])
          return
        case 'gx:textEditCancel':
          return
        case 'gx:zoom': {
          if (canvasModeRef.current === 'present') return
          // the frame's own clock differs from this one: time the event on arrival
          const deltaMode = typeof msg.deltaMode === 'number' ? msg.deltaMode : 0
          zoomWheelRef.current ??= createZoomWheelClassifier()
          const intent = zoomWheelRef.current.feed(
            { deltaY: Number(msg.delta) || 0, deltaMode },
            performance.now(),
          )
          if (intent) {
            anchorZoomAtStageCenter()
            setZoom((z) => wheelZoomed(z, intent))
          }
          return
        }
        case 'gx:keyCommand': {
          const command = msg.command
          if (canvasModeRef.current === 'present') {
            if (command === 'escape' || command === 'present' || command === 'presentHere')
              setCanvasModeState('edit')
            return
          }
          if (command === 'undo' || command === 'redo') {
            stepHistory(command)
            return
          }
          if (command === 'zoomIn' || command === 'zoomOut') {
            const dir = command === 'zoomIn' ? 1 : -1
            anchorZoomAtStageCenter()
            setZoom((z) => clampZoom(Math.round(z) + dir * ZOOM_STEP))
            return
          }
          if (command === 'zoomReset') {
            anchorZoomAtStageCenter()
            setZoom(100)
            return
          }
          if (
            command === 'slidePrev' ||
            command === 'slideNext' ||
            command === 'slideFirst' ||
            command === 'slideLast'
          ) {
            slideCommand(command)
            return
          }
          if (command === 'present') {
            startPresentRef.current?.('fullscreen')
            return
          }
          if (command === 'presentHere') {
            startPresentRef.current?.('tab')
            return
          }
          if (command === 'find') {
            openFindRef.current?.(false)
            return
          }
          if (command === 'replace') {
            openFindRef.current?.(true)
            return
          }
          if (command === 'copy') {
            void copySelection(false)
            return
          }
          if (command === 'cut') {
            void copySelection(true)
            return
          }
          if (command === 'paste') {
            void pasteClipboard()
            return
          }
          if (command === 'duplicate') {
            duplicateSelected()
            return
          }
          const sid = selectedSidRef.current
          if (sid === null) return
          const map = getMap()
          const e = map.bySid.get(sid)
          if (!e) return
          if (msg.command === 'moveUp' || msg.command === 'moveDown')
            moveSelectedRef.current(msg.command === 'moveUp' ? -1 : 1)
          else if (msg.command === 'delete')
            runManual(
              selectionSids().map((s) => ({ op: 'remove', sid: s })),
              'clear',
            )
          else if (msg.command === 'escape') {
            selectSid(null)
            setBlankTemplatesDismissed(true)
          } else if (msg.command === 'askAi') {
            if (aiOnRef.current) setAskMode({ kind: 'new' })
          } else if (msg.command === 'bold') wrapSelectionRef.current('strong')
          else if (msg.command === 'italic') wrapSelectionRef.current('em')
          else if (msg.command === 'parent' && e.parentSid !== null) {
            const parent = map.bySid.get(e.parentSid)
            if (parent && parent.tag !== 'body' && parent.tag !== 'html')
              selectSid(parent.sid, { reveal: true })
          } else if (msg.command === 'child') {
            const first = childrenOf(map, sid)[0]
            if (first) selectSid(first.sid, { reveal: true })
          } else if (msg.command === 'next' || msg.command === 'prev') {
            const siblings = e.parentSid !== null ? childrenOf(map, e.parentSid) : []
            const i = siblings.findIndex((s) => s.sid === sid)
            const target = siblings[msg.command === 'next' ? i + 1 : i - 1]
            if (target) selectSid(target.sid, { reveal: true })
          }
          return
        }
        case 'gx:navigateBlocked':
          window.open(msg.href)
          setNotice(tRef.current('openExternal'))
          return
        case 'gx:resize':
          if (msg.sid === selectedSidRef.current) previewStyleRef.current(msg.styles)
          return
        case 'gx:moveTo':
          if (msg.sid === selectedSidRef.current)
            runManual([{ op: 'move', sid: msg.sid, position: msg.position, ref_sid: msg.ref_sid }])
          return
        case 'gx:drag':
          setDragging(msg.active)
          return
        default:
          return
      }
    },
    [
      getMap,
      postMarks,
      postAiMarks,
      postPaper,
      runManual,
      selectSid,
      selectionSids,
      setExtras,
      flushPending,
      openMathRef,
      awaitLanding,
      clearLanding,
      clearOffSlideSelection,
      stepHistory,
      slideCommand,
      copySelection,
      pasteClipboard,
      duplicateSelected,
      anchorZoomAtStageCenter,
      postChromeScale,
      onFramePan,
    ],
  )

  // the source cursor picks the covering element (no reveal: the user is already there)
  const onCursor = useCallback(
    (c: CursorInfo) => {
      setCursor((prev) =>
        prev.line === c.line && prev.col === c.col && prev.pos === c.pos ? prev : c,
      )
      // [pos, pos+1): a cursor sitting on a boundary belongs to the element that starts there
      const e = elementCovering(getMap(), c.pos, Math.min(c.pos + 1, textRef.current.length))
      const sid = e && !STRUCTURAL.has(e.tag) ? e.sid : null
      if (sid !== selectedSidRef.current) selectSid(sid, { toPreview: true })
    },
    [getMap, selectSid],
  )

  const selectedEntry = selectedSid !== null ? getMap().bySid.get(selectedSid) : undefined

  /** selection size: one-element tools (text edit, image tools, reorder) step aside above 1 */
  const selectionCount = selectedEntry
    ? 1 + extraSids.filter((sid) => sid !== selectedEntry.sid && getMap().bySid.has(sid)).length
    : 0
  const moveSelected = (dir: -1 | 1) => {
    // where several elements would go relative to each other is not one step up or down
    if (!selectedEntry || extraSidsRef.current.length) return
    const target = moveTarget(getMap(), selectedEntry.sid, dir)
    if (target) runManual([{ op: 'move', sid: selectedEntry.sid, ...target }])
  }
  moveSelectedRef.current = moveSelected
  const wrapSelection = (tag: string, attrs?: Record<string, string>) => {
    if (!textSel) return
    if (runManual([{ op: 'wrap_text', ...textSel, index: textSel.textNodeIndex, tag, attrs }]))
      setTextSel(null)
  }
  wrapSelectionRef.current = wrapSelection
  const askAi = () => {
    if (selectedEntry) setAskMode({ kind: 'new' })
  }
  const setAttr = (name: string, value: string | null) => {
    // may run from the panel's unmount after the element was deleted
    if (selectedEntry && getMap().bySid.has(selectedEntry.sid))
      runManual([{ op: 'set_attr', sid: selectedEntry.sid, name, value }])
  }
  /** picks a file, copies it into the document's assets/ and points src at it; needs a saved document */
  const replaceImage = async () => {
    if (!selectedEntry) return
    if (!pathRef.current) {
      setNotice(t('imageNeedsSave'))
      return
    }
    const sid = selectedEntry.sid
    const rel = await window.htmlApi.pickImage()
    if (rel && selectedSidRef.current === sid)
      runManual([{ op: 'set_attr', sid, name: 'src', value: rel }])
  }
  /** ribbon Insert > Insert skeleton: a standards-mode page in the UI language, for a still-blank document */
  const insertSkeleton = useCallback(() => {
    // the menu is disabled once the page has content, and re-checked here so
    // the action cannot fire from a stale render (a keyboard path, a queued click)
    if (!isDocEmpty(textRef.current)) return
    replaceAll(documentSkeleton(lang), false)
  }, [lang, replaceAll])

  /** apply one of the 5 offline 1-page practical HTML templates (works in AI-OFF mode too) */
  const applyPracticalTemplate = useCallback(
    (id: PracticalHtmlTemplateId) => {
      const tpl = findPracticalHtmlTemplate(id)
      if (!tpl) return
      if (
        !isDocEmpty(textRef.current) &&
        !window.confirm(htmlTemplatesText(lang, 'templatesReplaceConfirm'))
      ) {
        return
      }
      selectSidRef.current?.(null, {})
      replaceAll(tpl.html, false)
    },
    [lang, replaceAll],
  )

  /** ribbon Insert menu: a starter element after the selection (or at the end of the body), then straight into editing */
  const insertElement = async (kind: InsertKind, opts: InsertOptions = {}) => {
    let imageSrc: string | undefined
    if (kind === 'image' && opts.url) {
      imageSrc = opts.url
    } else if (kind === 'image') {
      if (!pathRef.current) {
        setNotice(t('imageNeedsSave'))
        return
      }
      const rel = await window.htmlApi.pickImage()
      if (!rel) return
      imageSrc = rel
    }
    flushPending()
    const map = getMap()
    const selected =
      selectedSidRef.current !== null ? map.bySid.get(selectedSidRef.current) : undefined
    // a deck's slides are drawn at their own canvas: size the new text to the slide, not the window
    const deckReport =
      deviceRef.current !== 'paper' && !pageSetupRef.current ? deckRef.current : null
    const deckHeight = deckReport ? (deckCanvasRef.current ?? deckReport).height : null
    const fontPx = deckHeight
      ? { heading: Math.round(0.055 * deckHeight), body: Math.round(0.03 * deckHeight) }
      : undefined
    const html = insertPresetHtml(
      kind,
      {
        heading: t('insertPlaceholderHeading'),
        paragraph: t('insertPlaceholderParagraph'),
        listItem: t('insertPlaceholderListItem'),
        button: t('insertPlaceholderButton'),
        sectionTitle: t('insertPlaceholderHeading'),
        sectionBody: t('insertPlaceholderParagraph'),
        imageAlt: '',
        tableHeaders: Array.from({ length: Math.max(1, opts.cols ?? 3) }, (_, i) =>
          t('insertPlaceholderTableHeader', { n: i + 1 }),
        ),
        tableCell: t('insertPlaceholderTableCell'),
      },
      {
        imageSrc,
        tableBodyRows: Math.max(1, (opts.rows ?? 3) - 1),
        ...(fontPx ? { fontPx } : {}),
      },
    )
    const op = insertOp(map, selected, html, shownSlideSid())
    if (!op) {
      setNotice(t('insertNoBody'))
      return
    }
    insertedSidRef.current = null
    if (runManual([op], 'inserted') && TEXT_INSERT_KINDS.has(kind))
      editAfterLoadRef.current = insertedSidRef.current
  }
  /** crop / remove background edit the pixels: read the picture, open the dialog, write a new asset */
  const openPictureDialog = async (kind: 'crop' | 'cutout') => {
    const src = selComputed?.image?.src
    if (!selectedEntry || !src) return
    if (!pathRef.current) {
      setNotice(t('imageNeedsSave'))
      return
    }
    const sid = selectedEntry.sid
    const image = await loadImageDataUrl(src).catch(() => null)
    if (selectedSidRef.current !== sid) return
    if (!image) {
      setNotice(t('imageLoadFail'))
      return
    }
    setPictureDialog({ kind, sid, src, image })
  }
  const applyPictureBytes = async (sid: number, src: string, png: string) => {
    setPictureDialog(null)
    const rel = await window.htmlApi.saveImage({ base64: png, ext: 'png' })
    // sids are matched by path, so after an edit during the write the sid may name another
    // element: the target must still be the <img> with the src the dialog was opened on
    const entry = rel ? getMap().bySid.get(sid) : undefined
    // compare through the same attribute decoding the frame used (entities such as &amp; in the query)
    const authoredSrc =
      entry?.tag === 'img'
        ? new DOMParser()
            .parseFromString(
              textRef.current.slice(entry.startTag[0], entry.startTag[1]),
              'text/html',
            )
            .querySelector('img')
            ?.getAttribute('src')
        : null
    const stillThere = authoredSrc === src
    if (!rel || !stillThere) {
      // an unreferenced pending asset is discarded by the save-time reconciliation
      setNotice(t('imageProcessFail'))
      return
    }
    runManual([{ op: 'set_attr', sid, name: 'src', value: rel }])
  }
  const imageDialogLabels = useMemo<ImageDialogLabels>(
    () => ({
      cancel: t('cancel'),
      apply: t('imageApply'),
      applying: t('imageProcessing'),
      loading: t('imageLoading'),
      loadFailed: t('imageLoadFail'),
      processFailed: t('imageProcessFail'),
      cutoutTitle: t('imageRemoveBg'),
      tolerance: t('imageCutoutTolerance'),
      cutoutHint: (pct) => t('imageCutoutHint', { pct }),
      cropTitle: t('imageCrop'),
      cropHint: t('imageCropHint'),
    }),
    [t],
  )

  // ── element-scoped AI edits: queue them on the selected element or run one right away ──
  const askTarget = useMemo(() => {
    if (!selectedEntry || STRUCTURAL.has(selectedEntry.tag)) return null
    return {
      sid: selectedEntry.sid,
      tag: selectedEntry.tag,
      // user-facing popover: the raw source text, unlike the queue's model-facing excerpt
      excerpt: sourceText(text, selectedEntry).trim() || `<${selectedEntry.tag}>`,
      start: selectedEntry.range[0],
    }
  }, [selectedEntry, text])
  /** the rest of a multiple selection, as targets for the same AI request */
  const askOthers = useMemo(() => {
    if (!askTarget) return []
    const map = getMap()
    return extraSids.flatMap((sid) => {
      const e = sid !== askTarget.sid ? map.bySid.get(sid) : undefined
      if (!e || STRUCTURAL.has(e.tag)) return []
      const excerpt = sourceText(text, e).trim() || `<${e.tag}>`
      return [{ sid: e.sid, tag: e.tag, excerpt, start: e.range[0] }]
    })
  }, [askTarget, extraSids, text, getMap])
  const queueAdd = (instruction: string) => {
    setAskMode(null)
    if (!askTarget) return
    // one queued edit per selected element, as far as the queue has room
    const room = Math.max(0, EDIT_QUEUE_MAX - editQueue.length)
    const targets = [askTarget, ...askOthers].slice(0, room)
    if (!targets.length) return
    setEditQueue((prev) => [
      ...prev,
      ...targets.map((target) => ({
        qid: `q${++queueSeqRef.current}`,
        sid: target.sid,
        tag: target.tag,
        capturedText: target.excerpt,
        instruction,
      })),
    ])
    setAiOpen(true)
  }
  const queueUpdate = (qid: string, instruction: string) => {
    setAskMode(null)
    setEditQueue((prev) => prev.map((q) => (q.qid === qid ? { ...q, instruction } : q)))
  }
  const queueRemove = (qid: string) => {
    setAskMode(null)
    setEditQueue((prev) => prev.filter((q) => q.qid !== qid))
  }
  const queueConsume = (qids: string[]) =>
    setEditQueue((prev) => prev.filter((q) => !qids.includes(q.qid)))
  const queueFocus = (qid: string) => {
    const item = editQueue.find((q) => q.qid === qid)
    const target = item && resolveQueueItem(buildProjection(text, getMap()), getMap(), item).target
    if (target) selectSid(target.sid, { reveal: true })
  }
  const askSendNow = (instruction: string) => {
    setAskMode(null)
    if (!askTarget) return
    flushPending()
    setAiOpen(true)
    const scope: AiScopeQuoteData = {
      label: askOthers.length
        ? t('multiSelected', { n: askOthers.length + 1 })
        : t('aiScopeElement', { tag: askTarget.tag }),
      ...(askTarget.excerpt.trim() ? { text: askTarget.excerpt.trim() } : {}),
    }
    setAiPreset({
      text: buildSelectionInstruction(askTarget, instruction, askOthers),
      displayText: instruction,
      nonce: Date.now(),
      scope,
    })
  }
  /** viewport rect of the selected element, clipped to the stage; identity changes whenever the geometry does */
  const getAskAnchorRect = useCallback((): AnchorRect | null => {
    // stageTick: the stage moved or resized (AI dock, split view, device recentre) without the frame-local rect changing
    void stageTick
    const stage = stageRef.current?.getBoundingClientRect()
    const host = stageRef.current?.querySelector('.preview-host')?.getBoundingClientRect()
    if (!selRect || !stage || !host) return null
    const z = frameScale
    const left = Math.max(stage.left, host.left + selRect.x * z)
    const top = Math.max(stage.top, host.top + selRect.y * z)
    const right = Math.min(stage.right, host.left + (selRect.x + selRect.width) * z)
    const bottom = Math.min(stage.bottom, host.top + (selRect.y + selRect.height) * z)
    if (right <= left || bottom <= top) return null
    return { left, top, right, bottom, viewTop: stage.top, viewBottom: stage.bottom }
  }, [selRect, frameScale, stageTick])

  // ── live style editing: poke the preview DOM now, write one set_style op to the source shortly after ──
  const flushStyles = useCallback(() => {
    if (styleTimerRef.current !== null) window.clearTimeout(styleTimerRef.current)
    styleTimerRef.current = null
    const styles = pendingStylesRef.current
    pendingStylesRef.current = {}
    setPendingCount(0)
    const sids = selectionSids()
    if (sids.length === 0 || Object.keys(styles).length === 0) return
    flushingStylesRef.current = true
    try {
      // every poke went to the frame as gx:previewStyle: it already shows the committed state
      runManual(
        sids.map((sid) => ({ op: 'set_style', sid, styles })),
        'reselect',
        { inPlace: true },
      )
    } finally {
      flushingStylesRef.current = false
    }
  }, [runManual, selectionSids])
  flushStylesRef.current = flushStyles

  const previewStyle = (styles: Record<string, string | null>) => {
    const sids = selectionSids()
    if (sids.length === 0) return
    for (const sid of sids) previewRef.current?.post({ type: 'gx:previewStyle', sid, styles })
    pendingStylesRef.current = { ...pendingStylesRef.current, ...styles }
    setPendingCount(Object.keys(pendingStylesRef.current).length)
    if (styleTimerRef.current !== null) window.clearTimeout(styleTimerRef.current)
    styleTimerRef.current = window.setTimeout(flushStyles, STYLE_COMMIT_MS)
  }

  previewStyleRef.current = previewStyle

  /** drop uncommitted previews: reload the frame from the last pushed source */
  const revertStyles = () => {
    if (styleTimerRef.current !== null) window.clearTimeout(styleTimerRef.current)
    styleTimerRef.current = null
    pendingStylesRef.current = {}
    setPendingCount(0)
    setPreviewNonce((n) => n + 1)
  }

  const setCanvasMode = useCallback(
    (mode: CanvasMode) => {
      setCanvasModeState((prev) => {
        if (prev === mode) return prev
        if (mode === 'present') selectSid(null)
        return mode
      })
      flushPending()
      setAskMode(null)
    },
    [flushPending, selectSid],
  )
  const startPresent = useCallback(
    (kind: PresentKind) => {
      if (kind === 'newTab') {
        // the new tab reads html-preview:// as it stands: land pending pokes and the debounced push first
        flushPending()
        pushPreview(textRef.current)
        void window.htmlApi.presentInNewTab(path?.split(/[\\/]/).pop() ?? '')
        return
      }
      setPresentFull(kind === 'fullscreen')
      setCanvasMode('present')
      // HTML fullscreen needs the click's user activation; macOS snaps via simpleFullScreen instead
      if (kind === 'fullscreen' && !IS_MAC)
        void document.documentElement.requestFullscreen?.().catch(() => {})
    },
    [path, setCanvasMode, flushPending, pushPreview],
  )
  startPresentRef.current = startPresent

  // F5: fullscreen presentation; Ctrl/Shift+F5: present inside this view; Esc ends either.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const action = presentationKeyOf(e, canvasMode === 'present')
      if (!action) return
      e.preventDefault()
      if (action === 'exit') setCanvasMode('edit')
      else startPresent(action === 'present' ? 'fullscreen' : 'tab')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [canvasMode, setCanvasMode, startPresent])

  /** give the presented document focus so its keys (Esc, F5, slide keys) reach the frame */
  const focusPresentFrame = useCallback(() => {
    stageRef.current
      ?.querySelector<HTMLIFrameElement>('iframe.preview-frame:not(.preview-frame-held)')
      ?.focus()
  }, [])

  // presenting hides the app chrome and leaves focus in our window: hand it to the document
  useEffect(() => {
    if (canvasMode !== 'present') return
    focusPresentFrame()
    const id = window.requestAnimationFrame(focusPresentFrame)
    return () => window.cancelAnimationFrame(id)
  }, [canvasMode, focusPresentFrame])

  // a link navigation inside the presented frame reloads it; take focus back so Esc still ends the show
  const onPreviewLoad = useCallback(() => {
    if (canvasModeRef.current !== 'present') return
    focusPresentFrame()
  }, [focusPresentFrame])

  // Same shape as the slides show: the main process snaps the window (tab-strip bleed,
  // macOS simpleFullScreen without the Space animation), HTML fullscreen only elsewhere.
  // Entry is read from fullscreenchange, not the request promise, and only a loss that
  // sticks (not a strict-mode remount blip) ends the presentation.
  useEffect(() => {
    if (canvasMode !== 'present' || !presentFull) return
    let entered = !!document.fullscreenElement
    let exitTimer = 0
    void window.htmlApi.setPresentFullScreen(true).catch(() => {})
    const onFsChange = () => {
      if (document.fullscreenElement) {
        entered = true
        window.clearTimeout(exitTimer)
        return
      }
      if (!entered) return
      window.clearTimeout(exitTimer)
      exitTimer = window.setTimeout(() => {
        if (!document.fullscreenElement) setCanvasMode('edit')
      }, 150)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => {
      window.clearTimeout(exitTimer)
      document.removeEventListener('fullscreenchange', onFsChange)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      void window.htmlApi.setPresentFullScreen(false).catch(() => {})
    }
  }, [canvasMode, presentFull, setCanvasMode])

  const setRunText = (text: string) => {
    if (!selectedEntry || selText.index < 0 || !getMap().bySid.has(selectedEntry.sid)) return
    runManual([{ op: 'set_text_node', sid: selectedEntry.sid, index: selText.index, text }])
  }

  // the batches flushPending would run (styles, then the panel's alt text and
  // text run), applied to a scratch copy of the source for crash-recovery copies
  sourceWithPendingRef.current = () => {
    const drafts = peekDraftsRef.current?.() ?? {}
    const map = getMap()
    const styles = {
      ...pendingStylesRef.current,
      ...(drafts.css ? parseDeclarations(drafts.css) : {}),
    }
    const styleOps: HtmlOp[] = Object.keys(styles).length
      ? selectionSids().map((sid) => ({ op: 'set_style', sid, styles }))
      : []
    const sid = selectedEntry && map.bySid.has(selectedEntry.sid) ? selectedEntry.sid : null
    const altOps: HtmlOp[] =
      sid !== null && drafts.alt !== undefined
        ? [{ op: 'set_attr', sid, name: 'alt', value: drafts.alt }]
        : []
    const textOps: HtmlOp[] =
      sid !== null && drafts.text !== undefined && selText.index >= 0
        ? [{ op: 'set_text_node', sid, index: selText.index, text: drafts.text }]
        : []
    return withPendingEdits(textRef.current, map, [styleOps, altOps, textOps])
  }

  const doSave = useCallback(
    async (mode: SaveMode, suggestedName?: string, auto = false): Promise<boolean> => {
      if (statusRef.current !== 'ready') return false
      // uncommitted live style pokes belong to the document being saved
      flushPending()
      // a menu save or ⌘S during an autosave queues behind it instead of being dropped;
      // the main-process waiter is resolved by the save() call that follows
      while (savingRef.current) await new Promise((r) => setTimeout(r, 50))
      savingRef.current = true
      setSaveState('saving')
      try {
        const textAtSave = textRef.current
        const serialized = serializeDocText({ text: textAtSave, envelope: envelopeRef.current })
        const result = await window.htmlApi.save({
          text: serialized,
          imageSources: [],
          mode,
          suggestedName,
          defaultName: provisionalNameRef.current ?? undefined,
          auto,
        })
        if (result.ok && 'path' in result && result.exported) {
          // Save As › PDF, Word or ODT wrote a copy: the page keeps its path,
          // its unsaved edits and its assets (the main process opened the copy)
          setSaveState('idle')
          return true
        }
        if (result.ok && 'path' in result) {
          const adopted = adoptImageRewrites(textAtSave, textRef.current, result.imageRewrites)
          if (adopted.liveText !== textRef.current) {
            editorRef.current?.setDoc(adopted.liveText)
            commitText(adopted.liveText, false, true)
          }
          setPath((previous) => {
            if (previous !== result.path) setPreviewNonce((n) => n + 1)
            return result.path
          })
          savedTextRef.current = adopted.savedText
          setSavedText(adopted.savedText)
          const saved = adopted.liveText === adopted.savedText
          setSaveState(saved ? 'saved' : 'idle')
          if (!saved) window.htmlApi.setDirty(true)
          pushPreview(adopted.liveText)
          void timelineAdapterRef.current?.record('save').then(() => refreshTimelineRef.current())
          return true
        }
        // external-modified: the main process already prompted (or the autosave
        // deferred to a manual save) — stay dirty, no failure badge
        setSaveState(result.ok || result.error === 'external-modified' ? 'idle' : 'failed')
        return false
      } catch (err) {
        console.error('[html] save failed:', err)
        setSaveState('failed')
        return false
      } finally {
        savingRef.current = false
      }
    },
    [commitText, flushPending, pushPreview],
  )

  const zoomIn = useCallback(() => {
    anchorZoomAtStageCenter()
    setZoom((z) => clampZoom(Math.round(z) + ZOOM_STEP))
  }, [anchorZoomAtStageCenter])
  const zoomOut = useCallback(() => {
    anchorZoomAtStageCenter()
    setZoom((z) => clampZoom(Math.round(z) - ZOOM_STEP))
  }, [anchorZoomAtStageCenter])
  const chooseView = useCallback((next: ViewMode) => {
    // the reader picked a view: closing find must leave it alone
    findViewRestoreRef.current = null
    findViewAppliedRef.current = null
    setView(next)
  }, [])
  const cycleView = useCallback(
    () => chooseView(VIEW_MODES[(VIEW_MODES.indexOf(viewRef.current) + 1) % VIEW_MODES.length]!),
    [chooseView],
  )

  const openFind = useCallback((replace: boolean) => {
    if (statusRef.current !== 'ready' || canvasModeRef.current === 'present') return
    const target = editorRef.current?.findTarget()
    if (!target) return
    setFindTarget(target)
    setFindFocus((f) => ({ field: replace ? 'replace' : 'find', nonce: f.nonce + 1 }))
    // hits live in the source pane, so it must be on screen; remember the view to come back to
    if (viewRef.current === 'preview') {
      findViewRestoreRef.current = 'preview'
      findViewAppliedRef.current = 'split'
      setView('split')
    }
  }, [])
  openFindRef.current = openFind
  const closeFind = useCallback(() => {
    setFindTarget(null)
    const restore = findViewRestoreRef.current
    const applied = findViewAppliedRef.current
    findViewRestoreRef.current = null
    findViewAppliedRef.current = null
    if (restore !== null && applied !== null && viewRef.current === applied) setView(restore)
  }, [])
  useEffect(() => {
    if (canvasMode === 'present') closeFind()
  }, [canvasMode, closeFind])

  const exportingRef = useRef(false)
  /** `outPath` (headless export only) skips the save dialog; resolves true when a file was written. */
  const runExport = useCallback(async (format: ExportFormat, outPath?: string) => {
    if (statusRef.current !== 'ready' || exportingRef.current) return false
    exportingRef.current = true
    try {
      flushPending()
      const html = textRef.current
      const suggestedName =
        pathRef.current?.replace(/^.*[/\\]/, '').replace(/\.html?$/i, '') ||
        deriveAutoFileName(html) ||
        ''
      const request = { html, suggestedName, ...(outPath ? { outPath } : {}) }
      const result =
        format === 'pdf'
          ? await window.htmlApi.exportPdf(request)
          : format === 'html'
            ? await window.htmlApi.exportHtml(request)
            : format === 'odt'
              ? await window.htmlApi.exportOdt(request)
              : await window.htmlApi.exportDocx(request)
      if (!result.ok) {
        console.error('[html] export failed:', result.error)
        setNotice(t('exportFailed'))
        return false
      }
      if ('skipped' in result && result.skipped?.length) {
        setNotice(
          t('exportHtmlSkipped', { count: result.skipped.length, first: result.skipped[0]! }),
        )
      }
      return !('canceled' in result)
    } finally {
      exportingRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t is not referentially stable
  }, [])

  const printingRef = useRef(false)
  const runPrint = useCallback(async () => {
    if (statusRef.current !== 'ready') return false
    return runGuardedPrint(
      printingRef,
      async () => {
        // serialize inside the gate so a throw still releases the flag
        flushPending()
        return window.htmlApi.printHtml({
          html: serializeDocText({ text: textRef.current, envelope: envelopeRef.current }),
        })
      },
      (error) => {
        console.error('[html] print failed:', error)
        setNotice(t('printFailed', { error }))
      },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t is not referentially stable
  }, [])

  // Shell menu Print / ⌘P / the tab menu open the print dialog first (decision
  // 0141). All pages with nothing changed there is runPrint as before.
  const [printDialogState, setPrintDialogState] = useState<{ initialDestination?: string } | null>(
    null,
  )
  const printDialogOpen = printDialogState !== null
  const [tweaksOpen, setTweaksOpen] = useState(false)
  const [tweaksState, setTweaksState] = useState<HtmlTweaksState>(DEFAULT_HTML_TWEAKS)
  const tweaksBaselineRef = useRef<string | null>(null)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [timelineEntries, setTimelineEntries] = useState<DrawerVersionEntry[]>([])
  const timelineAdapterRef = useRef<HtmlTimelineAdapter | null>(null)
  const refreshTimelineRef = useRef<() => void>(() => {})

  const htmlTimelineAdapter = useMemo(() => {
    const bridge = (window as unknown as Record<string, VersionTimelineBridge | undefined>)[
      VERSION_TIMELINE_BRIDGE_KEY
    ]
    return new HtmlTimelineAdapter(bridge, {
      docKey: path || 'html_untitled',
      getHtml: () => textRef.current,
      applyRestorePatch: (patch) => {
        flushPending()
        const base = textRef.current
        editorRef.current?.applyPatches([patch], false)
        commitText(applyPatches(base, [patch]), true)
      },
    })
  }, [path, commitText, flushPending])
  timelineAdapterRef.current = htmlTimelineAdapter

  const refreshTimeline = useCallback(() => {
    void htmlTimelineAdapter.list().then((items) => setTimelineEntries(items))
  }, [htmlTimelineAdapter])
  refreshTimelineRef.current = refreshTimeline

  useEffect(() => {
    if (timelineOpen) refreshTimeline()
  }, [timelineOpen, refreshTimeline])

  const openTweaks = useCallback(() => {
    tweaksBaselineRef.current = textRef.current
    setTweaksOpen(true)
  }, [])

  const applyTweaksState = useCallback(
    (next: HtmlTweaksState) => {
      setTweaksState(next)
      flushPending()
      const base = textRef.current
      const patch = buildHtmlTweaksPatch(base, next)
      editorRef.current?.applyPatches([patch], false)
      commitText(applyPatches(base, [patch]), true)
    },
    [commitText, flushPending],
  )

  const resetTweaks = useCallback(() => {
    setTweaksState(DEFAULT_HTML_TWEAKS)
    if (tweaksBaselineRef.current === null) return
    flushPending()
    const base = textRef.current
    const patch = buildHtmlTweaksResetPatch(base, tweaksBaselineRef.current)
    editorRef.current?.applyPatches([patch], false)
    commitText(applyPatches(base, [patch]), true)
  }, [commitText, flushPending])
  const openPrintDialog = useCallback((initialDestination?: string) => {
    // the system dialog of a print already under way is modal: no second print
    if (statusRef.current !== 'ready' || printingRef.current) return
    setPrintDialogState({ initialDestination })
  }, [])
  const closePrintDialog = useCallback(() => setPrintDialogState(null), [])
  const printDocumentText = useCallback(() => {
    flushPending()
    return serializeDocText({ text: textRef.current, envelope: envelopeRef.current })
  }, [flushPending])
  const printCursorProbe = useCallback(() => {
    flushPending()
    const raw = textRef.current
    const cursorPos = editorRef.current?.getSelection()?.from ?? null
    const probe = buildHtmlCursorProbe(raw, getMap(), selectedSidRef.current, cursorPos)
    if (!probe) return null
    return {
      cursorHtml: serializeDocText({ text: probe.cursorHtml, envelope: envelopeRef.current }),
      cursorMarkerId: probe.cursorMarkerId,
    }
  }, [flushPending, getMap])
  const runQuickPrint = useCallback(
    async (printerLabel: string) => {
      if (statusRef.current !== 'ready' || printingRef.current) return
      setNotice(printLayoutText(lang, 'quickPrintSending', { printer: printerLabel }))
      const result = await window.htmlApi.printLayout.print({
        options: createDefaultOptions(),
        editor: {
          html: printDocumentText(),
          suggestedName:
            pathRef.current?.replace(/^.*[/\\]/, '').replace(/\.html?$/i, '') ||
            deriveAutoFileName(textRef.current) ||
            t('untitled'),
        },
        job: { deviceName: '', copies: 1, collate: true, duplex: 'simplex' },
      })
      if (result.ok) {
        setNotice(printLayoutText(lang, 'quickPrintSent', { printer: printerLabel }))
      } else if (!('aborted' in result)) {
        setNotice(t('printFailed', { error: result.error }))
      }
    },
    [lang, printDocumentText, t],
  )
  const getPrintPageCount = useCallback(async () => {
    if (statusRef.current !== 'ready') return null
    const res = await window.htmlApi.printJobPages({ html: printDocumentText() })
    return res.ok ? res.pages.length : null
  }, [printDocumentText])
  const printSuggestedName = useCallback(
    () =>
      pathRef.current?.replace(/^.*[/\\]/, '').replace(/\.html?$/i, '') ||
      deriveAutoFileName(textRef.current) ||
      '',
    [],
  )

  // Headless export mode (--headless-export): this renderer lives in a hidden
  // window whose only job is to run the File menu's PDF or Word export against
  // a path the CLI chose, then report back so the main process can quit.
  const headlessExportStartedRef = useRef(false)
  useEffect(() => {
    if (headlessExportStartedRef.current) return
    headlessExportStartedRef.current = true
    void (async () => {
      const target = await window.htmlApi.consumeHeadlessExport()
      if (!target) return
      const report = await runHeadlessRendererExport(
        target.outPath,
        () =>
          pollUntilReady(() => {
            if (statusRef.current === 'error') throw new Error('the input document did not open')
            return statusRef.current === 'ready'
          }, 'no document opened'),
        (outPath) => runExport(target.format === 'docx' ? 'docx' : 'pdf', outPath),
      )
      window.htmlApi.headlessExportDone(report)
    })()
  }, [runExport])

  useEffect(() => {
    const offSave = window.htmlApi.onSaveRequest((mode) => {
      if (statusRef.current !== 'ready') {
        window.htmlApi.sendSaveRequestAck(false)
        return
      }
      void doSave(mode)
    })
    // MCP read of this open document: hand back the same serialization a save
    // would write, so uncommitted edits are included. Staying silent while the
    // editor is still loading keeps the main process retrying its request
    // instead of failing on a document that is merely not ready yet.
    const offReadText = window.htmlApi.onReadTextRequest(() => {
      if (statusRef.current !== 'ready') return
      try {
        flushPending()
        const serialized = serializeDocText({
          text: textRef.current,
          envelope: envelopeRef.current,
        })
        window.htmlApi.sendReadTextResult({ text: serialized })
      } catch (err) {
        window.htmlApi.sendReadTextResult({
          error: err instanceof Error ? err.message : String(err),
        })
      }
    })
    const offClose = window.htmlApi.onCloseSaveRequest(() => {
      void (async () => {
        while (savingRef.current) await new Promise((r) => setTimeout(r, 50))
        flushPending()
        if (textRef.current === savedTextRef.current) {
          window.htmlApi.sendCloseSaveResult(true)
          return
        }
        window.htmlApi.sendCloseSaveResult(await doSave('save'))
      })()
    })
    const offRenamed = window.htmlApi.onFileRenamed((next) => setPath(next))
    const offExport = window.htmlApi.onExportRequest((format) => void runExport(format))
    // Shell menu Print / ⌘P. The menu owns the accelerator, so this subscription
    // is the only route the keystroke takes; without it ⌘P did nothing at all.
    const offPrint = window.htmlApi.onPrintRequest(openPrintDialog)
    const offTheme = window.htmlApi.onThemeChanged(() => {
      // let main.tsx flip data-theme first
      window.setTimeout(() => {
        previewRef.current?.post({ type: 'gx:theme', dark: isDarkTheme() })
        // the desk between the sheets is a chrome colour
        if (pageSetupRef.current) postPaper()
        // so are the marks of the AI's changes
        postAiMarks()
      }, 0)
    })
    const onKeyDown = (event: KeyboardEvent) => {
      // a deck answers its slide keys when the page body holds focus and no field is being typed in
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        const target = event.target
        const onBody = target === document.body || target === document.documentElement
        if (onBody && deckRef.current && deckRef.current.count >= 2) {
          const command = slideKeyCommand(event.key, selectedSidRef.current === null)
          if (command) {
            event.preventDefault()
            slideCommand(command)
            return
          }
        }
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = shortcutLetterOf(event) ?? event.key.toLowerCase()
      if (key === 's') {
        event.preventDefault()
        void doSave(event.shiftKey ? 'saveAs' : 'save')
      } else if (key === '\\') {
        event.preventDefault()
        cycleView()
      } else if (key === 'f' && !event.shiftKey) {
        event.preventDefault()
        openFind(false)
      } else if (key === 'h' && !event.shiftKey) {
        // Word's replace shortcut: Ctrl+H on Windows/Linux, Control+H on macOS —
        // its ⌘H belongs to the system Hide role, so the menu keeps that key
        event.preventDefault()
        openFind(true)
      } else if (key === '=' || key === '+') {
        event.preventDefault()
        zoomIn()
      } else if (key === '-' || key === '_') {
        event.preventDefault()
        zoomOut()
      } else if (key === '0') {
        event.preventDefault()
        anchorZoomAtStageCenter()
        setZoom(100)
      } else if (key === 'b' || key === 'i') {
        if (inTextField(event.target)) return
        event.preventDefault()
        wrapSelectionRef.current(key === 'b' ? 'strong' : 'em')
      } else if (key === 'c' || key === 'x' || key === 'v') {
        // text fields, the source editor and selected text keep their own clipboard
        const target = event.target
        if (inTextField(target)) return
        const inPreview =
          target === document.body ||
          (target instanceof Element && target.closest('.pane-preview') !== null)
        if (!inPreview) return
        if ((window.getSelection()?.toString() ?? '') !== '') return
        if (key === 'v') {
          if (selectedSidRef.current === null && !deckRef.current) return
          event.preventDefault()
          void pasteClipboard()
        } else if (selectedSidRef.current !== null) {
          event.preventDefault()
          void copySelection(key === 'x')
        }
      } else if (key === 'z' || (key === 'y' && !event.shiftKey)) {
        // CodeMirror and form fields keep their own history
        if (inTextField(event.target)) return
        event.preventDefault()
        if (key === 'z' && !event.shiftKey) stepHistory('undo')
        else stepHistory('redo')
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      offSave()
      offReadText()
      offClose()
      offRenamed()
      offExport()
      offPrint()
      offTheme()
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [
    doSave,
    runExport,
    openPrintDialog,
    cycleView,
    zoomIn,
    zoomOut,
    flushPending,
    openFind,
    postPaper,
    postAiMarks,
    slideCommand,
    stepHistory,
    copySelection,
    pasteClipboard,
    anchorZoomAtStageCenter,
  ])

  // pinch / ctrl+wheel over the stage chrome around the frame; wheel inside the frame arrives as gx:zoom
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      if (canvasModeRef.current === 'present') return
      if (!(event.target as HTMLElement | null)?.closest?.('.preview-stage')) return
      event.preventDefault()
      zoomWheelRef.current ??= createZoomWheelClassifier()
      const intent = zoomWheelRef.current.feed(event, performance.now())
      if (intent) {
        anchorZoomAt(event.clientX, event.clientY)
        setZoom((z) => wheelZoomed(z, intent))
      }
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  }, [anchorZoomAt])

  // autosave: every 30s and on window blur; untitled documents wait for an explicit first save
  useEffect(() => {
    if (!autoSave || !path) return
    const tick = () => {
      // a native Save As dialog blurs the window: autosave must not queue a write behind
      // a user-driven save, only explicit saves do
      if (savingRef.current) return
      flushPending()
      if (textRef.current === savedTextRef.current) return
      void doSave('save', undefined, true)
    }
    const id = window.setInterval(tick, 30_000)
    window.addEventListener('blur', tick)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('blur', tick)
    }
  }, [autoSave, path, doSave, flushPending])

  // crash-recovery copies: independent of AutoSave, the text a save would write
  // now goes to the app data folder while there are unsaved changes
  useEffect(() => {
    const api = window.htmlApi
    const write = api.writeRecoveryCopy?.bind(api)
    if (!write) return
    return startRecoveryCopies({
      read: () => {
        if (statusRef.current !== 'ready' || savingRef.current) return null
        // live style pokes and open panel drafts are part of what a save writes;
        // they are applied to the copy only, so the user's panel input is left alone
        const text = sourceWithPendingRef.current()
        if (text === savedTextRef.current) return null
        return serializeDocText({ text, envelope: envelopeRef.current })
      },
      write,
      onFlushRequest: api.onRecoveryFlushRequest?.bind(api),
    })
  }, [])

  const docEmpty = useMemo(() => isDocEmpty(text), [text])
  const [blankTemplatesDismissed, setBlankTemplatesDismissed] = useState(false)

  const aiDeps = useMemo<HtmlAiDeps>(
    () => ({
      access: {
        getText: () => textRef.current,
        getVersion: () => versionRef.current,
        getMap,
        getLastManualVersion: () => lastManualVersionRef.current,
        getFilePath: () => pathRef.current,
        getSelectedSid: () => selectedSidRef.current,
        applyOps: (ops) => {
          flushPending()
          return applyOps(ops, false)
        },
        replaceAll: (html) => replaceAll(html, true),
        measurePages: async () => {
          if (!previewUrl) return null
          // the probe reads the copy the main process serves: make that the text as it is now
          flushPending()
          pushPreview(textRef.current)
          const setup = readPageSetup(textRef.current)
          const measure = await probePages({
            url: previewUrl,
            version: pushedVersionRef.current,
            paper: {
              width: setup.width,
              height: setup.height,
              marginTop: setup.marginTop,
              marginBottom: setup.marginBottom,
              gap: PAPER_GAP,
              // nobody sees this frame
              desk: 'transparent',
              ink: 'transparent',
            },
          })
          return measure && { setup, measure }
        },
      },
      getSnapshot: () => ({ text: textRef.current }),
      restoreSnapshot: (snapshot) => replaceAll(snapshot.text, false),
      onPrompt: (text) => {
        if (pathRef.current || provisionalNameRef.current) return
        const name = deriveNameFromPrompt(text)
        if (!name) return
        provisionalNameRef.current = name
        window.htmlApi.setProvisionalTitle(name)
      },
      onRunDone: (mutated) => {
        // AI wrote into a never-saved document: save it silently under the page's own title,
        // falling back to the name of the request that started it
        if (!mutated || pathRef.current) return
        const text = textRef.current
        const name =
          derivePageTitleName(text) || provisionalNameRef.current || deriveAutoFileName(text)
        if (name) void doSave('save', name)
      },
      clearHighlights: clearAiMarks,
      changedPlaces: () => {
        const ranges = editorRef.current?.aiRanges() ?? []
        if (ranges.length === 0 || aiUnmarkedRef.current) return undefined
        const { sids, complete } = changedElements(getMap(), textRef.current, ranges)
        return complete && sids.length > 0 ? sids.length : undefined
      },
      onBriefConfirmed: (brief) => {
        briefRef.current = brief
      },
      previewDraft: setDraftHtml,
      navigateTo: (sid) => {
        const e = getMap().bySid.get(sid)
        if (!e) return
        selectSid(sid, { reveal: true })
      },
    }),
    [
      getMap,
      flushPending,
      applyOps,
      replaceAll,
      previewUrl,
      pushPreview,
      doSave,
      clearAiMarks,
      selectSid,
    ],
  )

  const statusText = useMemo(() => {
    if (saveState === 'saving') return t('saving')
    if (saveState === 'failed') return t('saveFailedStatus')
    if (dirty) return t('unsaved')
    if (saveState === 'saved') return t('savedOk')
    return ''
  }, [saveState, dirty, t])

  /**
   * The page as a skill's template (spec 5.7): an .html or .htm file, or a new
   * one, as a save would write it now. Any redaction mark in the source (the
   * same test the redactor starts with) blocks "save as is".
   */
  const templateDocument = useMemo<TemplateDocument | null>(
    () =>
      status !== 'ready'
        ? null
        : templateDocumentOf({
            filePath: path,
            extensions: ['html', 'htm'],
            defaultExtension: 'html',
            untitledTitle: () => provisionalNameRef.current || skillTemplateText(lang, 'untitled'),
            bytes: async () => {
              flushPending()
              return new TextEncoder().encode(
                serializeDocText({ text: textRef.current, envelope: envelopeRef.current }),
              )
            },
            redacted: () => /data-gx-redact|gx:redact:/i.test(textRef.current),
          }),
    [status, path, flushPending, lang],
  )

  const findStrings = useMemo<FindPanelStrings>(
    () => ({
      findPlaceholder: t('findPlaceholder'),
      replacePlaceholder: t('replacePlaceholder'),
      matchCase: t('matchCase'),
      wholeWord: t('wholeWord'),
      noResults: t('noResults'),
      prevMatch: t('prevMatch'),
      nextMatch: t('nextMatch'),
      closeEsc: t('closeEsc'),
      replace: t('replace'),
      replaceAll: t('replaceAll'),
    }),
    [t],
  )

  if (status === 'error') return <div className="center-note">{t('loadFailed')}</div>
  if (status === 'loading') return <div className="center-note">{t('loading')}</div>

  const hasElement = !!selectedEntry && !STRUCTURAL.has(selectedEntry.tag)
  /** sheet geometry for the stage CSS: the frame is the page content box, the side margins are drawn around it */
  const paperVars = pageSetup
    ? ({
        '--paper-w': `${pageSetup.width}px`,
        '--paper-ml': `${pageSetup.marginLeft}px`,
        '--paper-mr': `${pageSetup.marginRight}px`,
        '--paper-sheet-h': `${pageSetup.marginTop + pageSetup.height + pageSetup.marginBottom}px`,
        '--paper-gap': `${PAPER_GAP}px`,
        ...(paperReport
          ? { '--paper-pages': paperReport.pages, '--paper-sheet': paperReport.sheet }
          : {}),
      } as CSSProperties)
    : undefined
  const showRail = !!pageSetup && canvasMode !== 'present'
  const showSlideRail = isDeck && canvasMode !== 'present' && !!previewUrl
  const panelShown = panelOpen && selectedEntry?.sid !== panelDismissedSid
  // notes and dock belong to decks only, and stay out of the way while presenting
  const showDeckNotes = isDeck && canvasMode !== 'present'
  const showDeckDock = isDeck && canvasMode !== 'present' && deckDockOpen
  const floatingPanel = !isDeck && panelShown && hasElement
  const floatPanelOpen = isDeck ? deckDockOpen : panelShown

  // notes come from the source while the report's sids match the map; during a reload the last
  // value read for the slide stays so the textarea does not blink out
  let slideNote: SlideNote | null = null
  if (isDeck && deck) {
    const slideIndex = deck.current
    const sid = deck.sids[slideIndex] ?? null
    if (sid !== null) {
      const map = getMap()
      const cache = notesCacheRef.current
      if (map.version === deckVersion) {
        if (cache.version !== deckVersion)
          notesCacheRef.current = { version: deckVersion, bySlide: [] }
        slideNote = readSlideNote(text, map, sid)
        notesCacheRef.current.bySlide[slideIndex] = { sid, note: slideNote }
      } else {
        const hit = cache.version === deckVersion ? cache.bySlide[slideIndex] : undefined
        slideNote = hit && hit.sid === sid ? hit.note : null
      }
    }
  }

  /** stage geometry for the floating toolbar: frame coordinates scale with the CSS zoom and shift by the centred device host */
  const floatLayout = () => {
    void stageTick
    const { width, offsetX, offsetY } = stageBoxRef.current
    return {
      zoom: scaleDisplayedRef.current * 100,
      offsetX,
      offsetY,
      // the style panel floats over the right edge of the stage
      stageWidth: Math.max(0, width - (floatingPanel ? 280 : 0)),
      barWidth: barSize.w,
      barHeight: barSize.h,
    }
  }

  return (
    <div
      className={`app${canvasMode === 'present' ? ` present${presentFull ? ' present-full' : ''}` : ''}`}
    >
      <Ribbon
        disabled={status !== 'ready'}
        dirty={dirty}
        onSave={() => void doSave('save')}
        onSaveAs={() => void doSave('saveAs')}
        onFind={() => openFind(false)}
        canUndo={historyState.undo}
        canRedo={historyState.redo}
        onUndo={() => {
          stepHistory('undo')
          editorRef.current?.focus()
        }}
        onRedo={() => {
          stepHistory('redo')
          editorRef.current?.focus()
        }}
        autoSave={autoSave}
        onToggleAutoSave={setAutoSave}
        view={view}
        onView={chooseView}
        aiOpen={aiOpen}
        onToggleAi={() => setAiOpen((v) => !v)}
        canInsert={canvasMode === 'edit'}
        onInsert={(kind, opts) => void insertElement(kind, opts)}
        onMath={() => openMathRef.current()}
        onInsertSkeleton={insertSkeleton}
        canInsertSkeleton={canvasMode === 'edit' && docEmpty}
        onApplyTemplate={applyPracticalTemplate}
        onAiPreset={(text) => {
          flushPending()
          setAiOpen(true)
          setAiPreset({ text, nonce: Date.now() })
        }}
        canvasMode={canvasMode}
        onPresent={startPresent}
        onOpenPrintDialog={openPrintDialog}
        onQuickPrint={runQuickPrint}
        listPrinters={window.htmlApi?.printLayout?.listPrinters}
        quickPrintPrefStore={window.htmlApi?.printLayout}
        getPrintPageCount={getPrintPageCount}
        onQuickPrintNotice={setNotice}
      />

      <div className="app-main">
        {aiOn && (
          <div
            className={`ai-dock${aiPanelOpen ? '' : ' collapsed'}${
              !aiSidebarEnabled && !aiPanelOpen ? ' ai-dock-off' : ''
            }`}
          >
            {!aiPanelOpen && aiSidebarEnabled && (
              <button
                className="ai-rail"
                data-tip={t('aiOpenAssistant')}
                aria-label={t('aiOpenAssistant')}
                onClick={() => onAiRailClick(paneRole, aiOpen, setAiOpen, requestFocus)}
              >
                <AiMark size={18} />
              </button>
            )}
            {/* stays mounted while collapsed: an in-flight run, its snapshots and the loop context survive */}
            <AiPanel
              deps={aiDeps}
              documentEmpty={docEmpty}
              filePath={path}
              preset={aiPreset}
              onGenerateHandoff={() => setAiOpen(true)}
              templateDocument={templateDocument}
              onSkillHandoff={() => setAiOpen(true)}
              editQueue={editQueue}
              onQueueEditInstruction={queueUpdate}
              onQueueRemove={queueRemove}
              onQueueClear={() => setEditQueue([])}
              onQueueFocus={queueFocus}
              onQueueConsume={queueConsume}
              onCollapse={() => setAiOpen(false)}
              marksShown={aiMarksShown}
              onOpenTweaks={openTweaks}
              onAiDoneRecord={(summary) =>
                void htmlTimelineAdapter
                  .record('ai', { promptSummary: summary })
                  .then(() => refreshTimeline())
              }
            />
          </div>
        )}
        <div className="app-content">
          {findTarget && (
            <FindPanel
              target={findTarget}
              strings={findStrings}
              onClose={closeFind}
              focusRequest={findFocus}
            />
          )}
          {view !== 'preview' && (
            <Breadcrumb
              text={text}
              map={selectedSid !== null ? getMap() : null}
              sid={selectedSid}
              state={selectedState}
              onSelect={(sid) => selectSid(sid, { reveal: true })}
            />
          )}
          <div className={`workspace view-${canvasMode === 'present' ? 'preview' : view}`}>
            <div
              className={`pane pane-preview${showRail || showSlideRail ? ' with-rail' : ''}${
                isDeck ? ' with-deck' : ''
              }`}
            >
              {showRail && pageSetup && (
                <PageRail
                  key="page-rail"
                  thumbs={thumbs}
                  pages={paperReport?.pages ?? 0}
                  current={paperPage}
                  ratio={
                    (pageSetup.marginTop + pageSetup.height + pageSetup.marginBottom) /
                    (pageSetup.marginLeft + pageSetup.width + pageSetup.marginRight)
                  }
                  onPick={(page) =>
                    previewRef.current?.post({
                      type: 'gx:scrollTo',
                      y: page * sheetPeriod(pageSetup, PAPER_GAP),
                    })
                  }
                />
              )}
              {showSlideRail && deck && previewUrl && (
                <SlideRail
                  key="slide-rail"
                  url={previewUrl}
                  version={servedVersion}
                  deckVersion={deckVersion}
                  deck={deck}
                  onPick={(index) => showSlide(index)}
                  source={text}
                  map={getMap()}
                  onOps={applySlideOps}
                />
              )}
              <div className="preview-main" key="preview-main">
                <div
                  className="preview-stage"
                  ref={stageRef}
                  data-device={device}
                  data-canvas={deckCanvasMode ? 'deck' : undefined}
                  style={paperVars}
                  onScroll={measureStage}
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) selectSid(null)
                  }}
                >
                  <PreviewFrame
                    ref={previewRef}
                    url={previewUrl}
                    nonce={previewNonce}
                    zoom={zoom}
                    canvas={deckCanvasMode ? deckCanvas : null}
                    scale={frameScale}
                    landing={landing}
                    onMessage={onInspectorMessage}
                    onLoad={onPreviewLoad}
                    draft={draftHtml}
                  />
                  {canvasMode === 'edit' &&
                    view !== 'source' &&
                    docEmpty &&
                    !draftHtml &&
                    !blankTemplatesDismissed && (
                      <BlankTemplatesOverlay
                        lang={lang}
                        onApplyTemplate={applyPracticalTemplate}
                        onDismiss={() => setBlankTemplatesDismissed(true)}
                      />
                    )}
                  {canvasMode === 'present' && (
                    <button
                      type="button"
                      className="present-exit"
                      onClick={() => setCanvasMode('edit')}
                    >
                      {t('presentExit')}
                    </button>
                  )}
                  {canvasMode === 'edit' &&
                    !dragging &&
                    hasElement &&
                    selectedEntry &&
                    selRect &&
                    selComputed && (
                      <FloatToolbar
                        barRef={barRef}
                        {...floatPosition(selRect, floatLayout())}
                        computed={selComputed}
                        pending={pendingStylesRef.current}
                        count={selectionCount}
                        canEditText={selText.editable && selectionCount === 1}
                        onStyle={previewStyle}
                        onEditText={() =>
                          previewRef.current?.post({
                            type: 'gx:beginTextEdit',
                            sid: selectedEntry.sid,
                          })
                        }
                        onReplaceImage={replaceImage}
                        onCropImage={() => void openPictureDialog('crop')}
                        onCutoutImage={() => void openPictureDialog('cutout')}
                        canAskAi={aiOn && askTarget !== null}
                        onAskAi={askAi}
                        tag={selectedEntry.tag}
                        onMove={moveSelected}
                        onDuplicate={duplicateSelected}
                        onDelete={() =>
                          runManual(
                            selectionSids().map((sid) => ({ op: 'remove', sid })),
                            'clear',
                          )
                        }
                        panelOpen={floatPanelOpen}
                        onTogglePanel={() => {
                          if (isDeck) {
                            setDeckDockOpen((v) => !v)
                            return
                          }
                          if (floatPanelOpen) setPanelOpen(false)
                          else {
                            setPanelDismissedSid(null)
                            setPanelOpen(true)
                          }
                        }}
                      />
                    )}
                  {canvasMode === 'edit' &&
                    hasElement &&
                    selectedEntry &&
                    selComputed &&
                    panelShown &&
                    !isDeck && (
                      <StylePanel
                        key={selectedEntry.sid}
                        tag={selectedEntry.tag}
                        computed={selComputed}
                        textRun={selectionCount === 1 ? selText.run : null}
                        onStyle={previewStyle}
                        onText={setRunText}
                        onAttr={setAttr}
                        draftRef={flushDraftsRef}
                        peekRef={peekDraftsRef}
                        onCustomCss={(css) => {
                          const decls = parseDeclarations(css)
                          if (Object.keys(decls).length) previewStyle(decls)
                        }}
                        pending={pendingCount > 0}
                        onRevert={revertStyles}
                        onClose={() => setPanelDismissedSid(selectedEntry.sid)}
                      />
                    )}
                </div>
                {showDeckNotes && deck && (
                  <SlideNotes
                    slide={deck.current}
                    note={slideNote}
                    onCommit={commitSlideNote}
                    flushRef={flushNotesRef}
                  />
                )}
              </div>
              {showDeckDock && (
                <StyleDock key="style-dock" onClose={() => setDeckDockOpen(false)}>
                  {canvasMode === 'edit' && hasElement && selectedEntry && selComputed ? (
                    <StylePanel
                      key={selectedEntry.sid}
                      docked
                      tag={selectedEntry.tag}
                      computed={selComputed}
                      textRun={selectionCount === 1 ? selText.run : null}
                      onStyle={previewStyle}
                      onText={setRunText}
                      onAttr={setAttr}
                      draftRef={flushDraftsRef}
                      peekRef={peekDraftsRef}
                      onCustomCss={(css) => {
                        const decls = parseDeclarations(css)
                        if (Object.keys(decls).length) previewStyle(decls)
                      }}
                      pending={pendingCount > 0}
                      onRevert={revertStyles}
                      onClose={() => setDeckDockOpen(false)}
                    />
                  ) : undefined}
                </StyleDock>
              )}
            </div>
            <div className="pane pane-source">
              <SourceEditor
                ref={editorRef}
                className="source-editor"
                initialText={text}
                onChange={onEditorChange}
                onCursor={onCursor}
                onBeforeReplace={flushPending}
                onFindActivate={onFindActivate}
                visible={canvasMode !== 'present' && view !== 'preview'}
                onRedact={aiOn ? onRedactSelection : undefined}
              />
            </div>
          </div>

          <footer className="status-bar">
            <div className="status-left">
              {notice ? (
                <span className="status-item status-notice">{notice}</span>
              ) : !path ? (
                <span className="status-item status-hint">{t('previewNeedsSave')}</span>
              ) : (
                // the crumbs row that carries this hint is not shown over the preview alone
                view === 'preview' &&
                canvasMode === 'edit' && (
                  <span className="status-item status-hint">
                    {t('inspectHint', { alt: ALT_KEY })}
                  </span>
                )
              )}
            </div>
            <div className="status-right">
              {statusText && (
                <span className={`status-save status-${saveState}`}>{statusText}</span>
              )}
              {view !== 'preview' && (
                <span className="status-item">
                  {t('cursorPos', { line: cursor.line, col: cursor.col })}
                </span>
              )}
              <span className="status-item">{t('charCount', { n: text.length })}</span>
              {pageSetup && paperReport && (
                <span className="status-item">{t('pageCount', { n: paperReport.pages })}</span>
              )}
              <button
                type="button"
                className="status-item"
                aria-pressed={tweaksOpen}
                onClick={() => (tweaksOpen ? setTweaksOpen(false) : openTweaks())}
              >
                {tweaksText(lang, 'title')}
              </button>
              <button
                type="button"
                className="status-item"
                aria-pressed={timelineOpen}
                onClick={() => setTimelineOpen((v) => !v)}
              >
                {versionTimelineText(lang, 'title')}
              </button>
              <Dropdown
                className="device-dd"
                value={device}
                ariaLabel={t('device')}
                tip={t('device')}
                options={DEVICES.map((d) => ({ value: d, label: t(DEVICE_LABELS[d]) }))}
                onPick={setDevice}
              />
              <button
                type="button"
                className="zoom-btn"
                aria-label={t('zoomOut')}
                onClick={zoomOut}
                disabled={zoom <= MIN_ZOOM}
              >
                −
              </button>
              <input
                className="zoom-slider"
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={ZOOM_STEP}
                value={Math.round(zoom)}
                aria-label={t('zoom')}
                onChange={(event) => {
                  anchorZoomAtStageCenter()
                  setZoom(Number(event.target.value))
                }}
              />
              <button
                type="button"
                className="zoom-btn"
                aria-label={t('zoomIn')}
                onClick={zoomIn}
                disabled={zoom >= MAX_ZOOM}
              >
                +
              </button>
              <span className="zoom-value">{Math.round(zoom)}%</span>
            </div>
          </footer>
        </div>
        {tweaksOpen && (
          <HtmlTweaksPanel
            lang={lang}
            value={tweaksState}
            onChange={applyTweaksState}
            onReset={resetTweaks}
            onClose={() => setTweaksOpen(false)}
          />
        )}
        <VersionTimelineDrawer
          open={timelineOpen}
          lang={lang}
          entries={timelineEntries}
          onSaveCheckpoint={async (label) => {
            await htmlTimelineAdapter.record('checkpoint', { label })
            refreshTimeline()
          }}
          onRestore={async (entry) => {
            await htmlTimelineAdapter.restore(entry.id)
            refreshTimeline()
          }}
          onDelete={async (entry) => {
            await htmlTimelineAdapter.deleteEntry(entry.id)
            refreshTimeline()
          }}
          onClose={() => setTimelineOpen(false)}
        />
      </div>
      {aiOn && askTarget && askMode && canvasMode !== 'present' && (
        <AiAskPopover
          key={askMode.kind === 'edit' ? askMode.qid : 'new'}
          target={askTarget}
          mode={askMode}
          initialText={
            askMode.kind === 'edit'
              ? editQueue.find((q) => q.qid === askMode.qid)?.instruction
              : undefined
          }
          getAnchorRect={getAskAnchorRect}
          onSubmit={(instruction) =>
            askMode.kind === 'edit' ? queueUpdate(askMode.qid, instruction) : queueAdd(instruction)
          }
          onCancel={() => setAskMode(null)}
          onSendNow={askSendNow}
          onRemove={() => askMode.kind === 'edit' && queueRemove(askMode.qid)}
          queueFull={editQueue.length >= EDIT_QUEUE_MAX}
        />
      )}
      {redactDialog && (
        <RedactDialog
          seed={redactDialog.seed}
          onSubmit={confirmRedaction}
          onCancel={cancelRedaction}
        />
      )}
      {mathExtension.dialog}
      {pictureDialog?.kind === 'cutout' && (
        <CutoutDialog
          labels={imageDialogLabels}
          image={pictureDialog.image}
          onApply={(png) => void applyPictureBytes(pictureDialog.sid, pictureDialog.src, png)}
          onCancel={() => setPictureDialog(null)}
        />
      )}
      {pictureDialog?.kind === 'crop' && (
        <CropDialog
          labels={imageDialogLabels}
          lang={lang}
          image={pictureDialog.image}
          onApply={(png) => void applyPictureBytes(pictureDialog.sid, pictureDialog.src, png)}
          onCancel={() => setPictureDialog(null)}
        />
      )}
      {printDialogOpen && (
        <HtmlPrintDialog
          api={window.htmlApi}
          documentText={printDocumentText}
          cursorProbe={printCursorProbe}
          fallbackPage={device === 'paper' ? paperPage + 1 : undefined}
          suggestedName={printSuggestedName}
          initialDestination={printDialogState?.initialDestination}
          onPlainPrint={() => void runPrint()}
          onClose={closePrintDialog}
          onNotice={setNotice}
        />
      )}
    </div>
  )
}
