import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconClose } from '@genoffice/ui/icons'
import {
  MAX_SPLIT_MAX_BYTES,
  MIN_SPLIT_MAX_BYTES,
  formatPartPages,
  formatSplitOutputNames,
  parseSplitRangeList,
  planSplitParts,
  splitSubfolderName,
  type SplitNamingPattern,
  type SplitPlanRequest,
  type SplitSizeUnit,
} from '../../../../../pdf/src/shared/split-plan'
import {
  PDF_TOOL_ANNOT_KINDS,
  PDF_TOOL_MARGINS,
  PDF_TOOL_PAPERS,
  PDF_TOOL_SHEET_PAGES,
  type PdfBatchItemOutcome,
  type PdfBlankCandidate,
  type PdfBookmarkItem,
  type PdfConvertFormat,
  type PdfEditorToolId,
  type PdfImageOptimize,
  type PdfImageOrientation,
  type PdfInputProblem,
  type PdfOrganizePageSpec,
  type PdfPickResult,
  type PdfPiiCandidateRow,
  type PdfPiiFileRow,
  type PdfPiiKind,
  type PdfPiiRunFileOutcome,
  type PdfPiiState,
  type PdfProgressEvent,
  type PdfRenderThumbsResultOk,
  type PdfSpaceAudit,
  type PdfToolAccept,
  type PdfToolAnnotKind,
  type PdfToolError,
  type PdfToolId,
  type PdfToolInput,
  type PdfToolInputKind,
  type PdfToolMargin,
  type PdfToolOptions,
  type PdfToolPaper,
  type PdfToolsStart,
  type PdfToolsWindowApi,
} from '../../../shared/pdf-tools-api'
import { PII_MASK_MANY_FILES } from '../../../shared/pii-mask-files'
import { pdfToolsText, type PdfToolsStringKey } from '../i18n/strings-pdf-tools'
import { formatBytes } from '../generate/format'
import {
  IconBlankPages,
  IconCompress,
  IconConvertPdf,
  IconCropPages,
  IconDocsToPdf,
  IconDuplex,
  IconEditText,
  IconExportImg,
  IconExtract,
  IconImagesToPdf,
  IconInterleave,
  IconLockPdf,
  IconMergePages,
  IconMergePdf,
  IconOcrPdf,
  IconOrganizePages,
  IconOverlay,
  IconPageSize,
  IconPiiMask,
  IconRepairPdf,
  IconReverse,
  IconRotateAll,
  IconSplitPages,
  IconSplitPdf,
  IconStripAnnots,
  IconToText,
  IconUnlockPdf,
  IconWatermark,
} from '../../../../../pdf/src/renderer/icons'
import { BatchSummary } from './BatchSummary'
import { CompressOptions, type TargetMissedState } from './CompressOptions'
import { OrganizeView } from './OrganizeView'

/** Home groups of the 24 direct tools (spec 3.1) */
const GROUPS: { label: PdfToolsStringKey; tools: PdfToolId[] }[] = [
  {
    label: 'groupOrganize',
    tools: [
      'organize',
      'merge',
      'interleave',
      'split',
      'extract',
      'reverse',
      'rotate',
      'blankPages',
    ],
  },
  { label: 'groupPrint', tools: ['duplex', 'nup', 'pageSize', 'splitPages'] },
  { label: 'groupDecorate', tools: ['overlay'] },
  { label: 'groupClean', tools: ['stripAnnots'] },
  {
    label: 'groupConvert',
    tools: ['ocr', 'imagesToPdf', 'docsToPdf', 'pdfToImages', 'convertFromPdf', 'toText'],
  },
  { label: 'groupSizeSecurity', tools: ['compress', 'encrypt', 'decrypt', 'repair', 'piiMask'] },
]

const BATCH_TOOLS: ReadonlySet<PdfToolId> = new Set<PdfToolId>([
  'reverse',
  'rotate',
  'nup',
  'pageSize',
  'splitPages',
  'overlay',
  'stripAnnots',
  'ocr',
  'docsToPdf',
  'pdfToImages',
  'convertFromPdf',
  'toText',
  'compress',
  'encrypt',
  'decrypt',
  'repair',
])

const CHAIN_TARGETS: readonly PdfToolId[] = [
  'compress',
  'encrypt',
  'organize',
  'ocr',
  'pdfToImages',
  'convertFromPdf',
  'merge',
  'interleave',
  'extract',
  'reverse',
  'rotate',
  'blankPages',
  'duplex',
  'nup',
  'pageSize',
  'splitPages',
  'overlay',
  'stripAnnots',
  'toText',
  'repair',
]

const RECOMMENDED_NEXT: Partial<Record<PdfToolId, PdfToolId[]>> = {
  merge: ['compress', 'encrypt', 'organize', 'nup'],
  interleave: ['ocr', 'compress', 'organize', 'encrypt'],
  ocr: ['convertFromPdf', 'toText', 'compress', 'encrypt'],
  organize: ['compress', 'encrypt', 'pdfToImages'],
  imagesToPdf: ['ocr', 'compress', 'encrypt', 'organize'],
  docsToPdf: ['compress', 'encrypt', 'merge', 'overlay'],
  decrypt: ['organize', 'compress', 'convertFromPdf', 'merge'],
  compress: ['encrypt', 'overlay', 'pdfToImages'],
}

const RECENT_STORAGE_KEY = 'ieumoffice-pdf-tools-recent'
const MAX_RECENT_TOOLS = 4

const inputKindOf = (tool: PdfToolId): PdfToolInputKind =>
  tool === 'imagesToPdf'
    ? 'image'
    : tool === 'docsToPdf'
      ? 'document'
      : tool === 'merge'
        ? 'mixed'
        : 'pdf'

const takesMany = (tool: PdfToolId) =>
  tool === 'merge' ||
  tool === 'imagesToPdf' ||
  tool === 'duplex' ||
  tool === 'docsToPdf' ||
  (tool === 'piiMask' && PII_MASK_MANY_FILES) ||
  BATCH_TOOLS.has(tool)

const accepts = (tool: PdfToolId): PdfToolAccept =>
  tool === 'decrypt' ? 'encrypted' : tool === 'repair' ? 'damaged' : 'pdf'

const runsAsJob = (tool: PdfToolId) =>
  tool === 'encrypt' ||
  tool === 'decrypt' ||
  tool === 'repair' ||
  tool === 'ocr' ||
  tool === 'pdfToImages' ||
  tool === 'convertFromPdf' ||
  tool === 'docsToPdf'

/** the longest password AES-256 PDF encryption keeps (tools.ts MAX_PASSWORD_BYTES) */
const passwordTooLong = (text: string) => new TextEncoder().encode(text).length > 127

const MARGIN_TEXT: Record<PdfToolMargin, PdfToolsStringKey> = {
  none: 'optMarginNone',
  small: 'optMarginSmall',
  large: 'optMarginLarge',
}

const EDITOR_TOOLS: PdfEditorToolId[] = ['stamps', 'crop', 'edit']

const TOOL_TEXT: Record<PdfToolId | PdfEditorToolId, [PdfToolsStringKey, PdfToolsStringKey]> = {
  organize: ['toolOrganize', 'descOrganize'],
  merge: ['toolMerge', 'descMerge'],
  interleave: ['toolInterleave', 'descInterleave'],
  split: ['toolSplit', 'descSplit'],
  extract: ['toolExtract', 'descExtract'],
  reverse: ['toolReverse', 'descReverse'],
  rotate: ['toolRotate', 'descRotate'],
  nup: ['toolNup', 'descNup'],
  pageSize: ['toolPageSize', 'descPageSize'],
  splitPages: ['toolSplitPages', 'descSplitPages'],
  imagesToPdf: ['toolImagesToPdf', 'descImagesToPdf'],
  docsToPdf: ['toolDocsToPdf', 'descDocsToPdf'],
  pdfToImages: ['toolExportImages', 'descExportImages'],
  convertFromPdf: ['toolConvert', 'descConvert'],
  toText: ['toolToText', 'descToText'],
  duplex: ['toolDuplex', 'descDuplex'],
  overlay: ['toolOverlay', 'descOverlay'],
  stripAnnots: ['toolStripAnnots', 'descStripAnnots'],
  blankPages: ['toolBlankPages', 'descBlankPages'],
  ocr: ['toolOcr', 'descOcr'],
  compress: ['toolCompress', 'descCompress'],
  encrypt: ['toolEncrypt', 'descEncrypt'],
  decrypt: ['toolDecrypt', 'descDecrypt'],
  repair: ['toolRepair', 'descRepair'],
  piiMask: ['toolPiiMask', 'descPiiMask'],
  stamps: ['toolStamps', 'descStamps'],
  crop: ['toolCrop', 'descCrop'],
  edit: ['toolEdit', 'descEdit'],
}

const ERROR_TEXT: Record<PdfToolError, PdfToolsStringKey> = {
  'no-input': 'errNoInput',
  'need-two': 'errNeedTwo',
  'one-file': 'piiOneFile',
  missing: 'errMissing',
  'too-large': 'errTooLarge',
  range: 'errRange',
  'same-as-source': 'errSameAsSource',
  'unsaved-target': 'errUnsavedTarget',
  busy: 'errBusy',
  'no-text': 'errNoText',
  'need-background': 'errNeedBackground',
  'need-even': 'errNeedEven',
  'no-annots': 'errNoAnnots',
  'annots-locked': 'errAnnotsLocked',
  'no-kinds': 'errNoKinds',
  'all-pages': 'errAllPages',
  'not-found': 'errNotFound',
  'none-chosen': 'errNoneChosen',
  'not-smaller': 'errNotSmaller',
  'password-empty': 'errPasswordEmpty',
  'password-same': 'errPasswordSame',
  'password-long': 'errPasswordLong',
  'wrong-password': 'errWrongPassword',
  'no-ocr-engine': 'errNoOcrEngine',
  'no-ocr-changes': 'errNoOcrChanges',
  'no-embedded-images': 'errNoEmbeddedImages',
  'invalid-target-size': 'errInvalidTargetSize',
  'mix-converting': 'errMixConverting',
  'mix-failed': 'errMixFailed',
  'empty-organize': 'errEmptyOrganize',
  'no-bookmarks': 'errNoBookmarks',
  'invalid-size': 'errInvalidSize',
  failed: 'errFailed',
}

const REJECT_TEXT: Record<PdfInputProblem, PdfToolsStringKey> = {
  encrypted: 'rejectEncrypted',
  unreadable: 'rejectUnreadable',
  'too-large': 'rejectTooLarge',
  'not-image': 'rejectNotImage',
  'not-encrypted': 'rejectNotEncrypted',
  'unsupported-document': 'rejectUnsupportedDoc',
}

const PER_SHEET = [2, 4, 6, 8, 9, 16]
const CONVERT_FORMATS: { id: PdfConvertFormat; label: string }[] = [
  { id: 'docx', label: 'Word (.docx)' },
  { id: 'xlsx', label: 'Excel (.xlsx)' },
  { id: 'pptx', label: 'PowerPoint (.pptx)' },
  { id: 'hwpx', label: 'HWPX (.hwpx)' },
  { id: 'md', label: 'Markdown (.md)' },
  { id: 'epub', label: 'EPUB (.epub)' },
]

const DEFAULT_OPTIONS: PdfToolOptions = {
  chunkSize: 1,
  splitMode: 'ranges',
  splitRanges: '',
  splitMergeRanges: false,
  splitFixedKind: 'pagesPerFile',
  splitFixedValue: 1,
  splitBookmarkLevel: 1,
  splitIncludeLeading: true,
  splitMaxBytes: 10 * 1024 * 1024,
  splitPrefix: '',
  splitPattern: 'numbered',
  splitCreateSubfolder: true,
  pages: '',
  perSheet: 2,
  direction: 'horizontal',
  separator: false,
  rotation: 90,
  paper: 'A4',
  perPage: 2,
  imagePaper: 'A4',
  margin: 'small',
  imageOrientation: 'auto',
  imageOptimize: 'original',
  sheetPages: 1,
  compressLevel: 'medium',
  compressMode: 'medium',
  targetSizeMb: 5,
  grayscaleImages: false,
  linearize: false,
  stripMetadata: false,
  reocrExisting: false,
  reverseEven: true,
  pdfToImagesMode: 'pages',
  imageFormat: 'jpg',
  imageDpi: 200,
  imageQuality: 'medium',
  imageOutMode: 'zip',
  targetFormat: 'docx',
  epubCover: true,
  epubPageBreaks: false,
  addBookmarks: true,
  unifyPaper: 'keep',
  docsOutputMode: 'each',
  layer: 'behind',
  backgroundPage: 1,
  applyPages: '',
  annotKinds: PDF_TOOL_ANNOT_KINDS.filter((kind) => kind !== 'links'),
}

const ANNOT_KIND_TEXT: Record<PdfToolAnnotKind, PdfToolsStringKey> = {
  comments: 'kindComments',
  highlights: 'kindHighlights',
  drawings: 'kindDrawings',
  stamps: 'kindStamps',
  links: 'kindLinks',
  other: 'kindOther',
}

interface BlankState {
  finding: { done: number; total: number } | null
  found: { pageCount: number; candidates: PdfBlankCandidate[] } | null
  chosen: number[]
}

const NO_BLANK: BlankState = { finding: null, found: null, chosen: [] }

type View =
  { kind: 'home' } | { kind: 'tool'; tool: PdfToolId } | { kind: 'editor'; tool: PdfEditorToolId }

type Outcome =
  | {
      kind: 'done'
      outputs: { id: string; name: string; size: number }[]
      notice?: 'unlocked-unencrypted'
      ocrSummary?: { ocredPages: number; skippedPages: number }
      batch?: PdfBatchItemOutcome[]
      oversizedPages?: number[]
      lockedKept?: number
    }
  | { kind: 'canceled'; savedCount: number }
  | { kind: 'error'; message: string }
  | null

const TOOL_ICON: Record<PdfToolId | PdfEditorToolId, () => ReactElement> = {
  organize: IconOrganizePages,
  merge: IconMergePdf,
  interleave: IconInterleave,
  split: IconSplitPdf,
  extract: IconExtract,
  reverse: IconReverse,
  rotate: IconRotateAll,
  nup: IconMergePages,
  pageSize: IconPageSize,
  splitPages: IconSplitPages,
  imagesToPdf: IconImagesToPdf,
  docsToPdf: IconDocsToPdf,
  pdfToImages: IconExportImg,
  convertFromPdf: IconConvertPdf,
  toText: IconToText,
  duplex: IconDuplex,
  overlay: IconOverlay,
  stripAnnots: IconStripAnnots,
  blankPages: IconBlankPages,
  ocr: IconOcrPdf,
  compress: IconCompress,
  encrypt: IconLockPdf,
  decrypt: IconUnlockPdf,
  repair: IconRepairPdf,
  piiMask: IconPiiMask,
  stamps: IconWatermark,
  crop: IconCropPages,
  edit: IconEditText,
}

function ToolIcon({ tool }: { tool: PdfToolId | PdfEditorToolId }) {
  const Glyph = TOOL_ICON[tool]
  return (
    <span className="pt-card-icon">
      <Glyph />
    </span>
  )
}

function readRecentTools(): PdfToolId[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (id): id is PdfToolId =>
          typeof id === 'string' &&
          id in TOOL_ICON &&
          !(EDITOR_TOOLS as readonly string[]).includes(id),
      )
      .slice(0, MAX_RECENT_TOOLS)
  } catch {
    return []
  }
}

function pushRecentTool(tool: PdfToolId): PdfToolId[] {
  const next = [tool, ...readRecentTools().filter((id) => id !== tool)].slice(0, MAX_RECENT_TOOLS)
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota errors
  }
  return next
}

export function PdfToolsWindow({ lang }: { lang: Lang }) {
  const api = window.aiOfficePdfTools
  const t = (key: PdfToolsStringKey, params?: Params) => pdfToolsText(lang, key, params)
  const [view, setView] = useState<View>({ kind: 'home' })
  const [search, setSearch] = useState('')
  const [recentTools, setRecentTools] = useState<PdfToolId[]>(() => readRecentTools())
  const [inputs, setInputs] = useState<PdfToolInput[]>([])
  const [background, setBackground] = useState<PdfToolInput | null>(null)
  const [evenInput, setEvenInput] = useState<PdfToolInput | null>(null)
  const [rejected, setRejected] = useState<string[]>([])
  const [options, setOptions] = useState<PdfToolOptions>(DEFAULT_OPTIONS)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>(null)
  const [blank, setBlank] = useState<BlankState>(NO_BLANK)
  const [progress, setProgress] = useState<PdfProgressEvent | null>(null)
  const [splitBookmarks, setSplitBookmarks] = useState<{
    loading: boolean
    items: PdfBookmarkItem[]
  }>({ loading: false, items: [] })
  const [audit, setAudit] = useState<PdfSpaceAudit | null>(null)
  const [targetMissed, setTargetMissed] = useState<TargetMissedState | null>(null)
  const [ocrStatus, setOcrStatus] = useState<{ available: boolean; platform: string } | null>(null)
  const [unlockErrors, setUnlockErrors] = useState<Record<string, string>>({})
  const [unlockDrafts, setUnlockDrafts] = useState<Record<string, string>>({})
  const extraOrganizeIdsRef = useRef<string[]>([])

  const releaseIds = (ids: string[]) => {
    const clean = ids.filter((id) => id.length > 0)
    if (clean.length > 0) void api.releaseInputs?.(clean)
  }

  const openTool = (next: View) => {
    if (targetMissed) {
      void api.confirmSavePartial(targetMissed.pendingId, false)
    }
    releaseIds([
      ...inputs.map((i) => i.id),
      ...(background ? [background.id] : []),
      ...(evenInput ? [evenInput.id] : []),
      ...extraOrganizeIdsRef.current,
    ])
    extraOrganizeIdsRef.current = []
    setView(next)
    setInputs([])
    setBackground(null)
    setEvenInput(null)
    setBlank(NO_BLANK)
    setSplitBookmarks({ loading: false, items: [] })
    setRejected([])
    setOptions(DEFAULT_OPTIONS)
    setOutcome(null)
    setAudit(null)
    setTargetMissed(null)
    setUnlockErrors({})
    setUnlockDrafts({})
  }

  // Subscribe to background mixed-merge status events
  useEffect(() => {
    return api.onMixStatus?.((ev) => {
      setInputs((prev) =>
        prev.map((item) =>
          item.id === ev.inputId
            ? {
                ...item,
                mixState: ev.state,
                ...(ev.pages !== undefined ? { pages: ev.pages } : {}),
                ...(ev.thumb !== undefined ? { thumb: ev.thumb } : {}),
                ...(ev.error !== undefined ? { mixError: ev.error } : {}),
              }
            : item,
        ),
      )
    })
  }, [api])

  // Check local OCR engine availability once when entering OCR tool
  useEffect(() => {
    if (view.kind === 'tool' && view.tool === 'ocr' && ocrStatus === null) {
      void api.ocrAvailable().then(setOcrStatus)
    }
  }, [api, view, ocrStatus])

  // Run space audit automatically when a single unlocked PDF is active in compress
  useEffect(() => {
    if (view.kind !== 'tool' || view.tool !== 'compress' || inputs.length !== 1) {
      setAudit(null)
      return
    }
    const first = inputs[0]!
    if (first.encrypted && !first.unlocked) {
      setAudit(null)
      return
    }
    let canceled = false
    void api.auditSpace(first.id).then((res) => {
      if (!canceled && res.ok) setAudit(res.audit)
    })
    return () => {
      canceled = true
    }
  }, [api, view, inputs])

  const acceptPickedResult = (
    tool: PdfToolId,
    result: { inputs: PdfToolInput[]; rejected: { name: string; problem: PdfInputProblem }[] },
  ) => {
    setRejected(result.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
    if (result.inputs.length === 0) return
    setOutcome(null)
    setTargetMissed(null)
    setBlank(NO_BLANK)
    const many = takesMany(tool)
    if (!many) {
      releaseIds([...inputs.map((i) => i.id), ...extraOrganizeIdsRef.current])
      extraOrganizeIdsRef.current = []
      const unused = result.inputs.slice(1).map((i) => i.id)
      releaseIds(unused)
    }
    setInputs((prev) => (many ? [...prev, ...result.inputs] : result.inputs.slice(0, 1)))
  }

  const firstInputId = inputs[0]?.id ?? null
  const firstInputPages = inputs[0]?.pages ?? 0
  const firstInputName = inputs[0]?.name ?? ''
  useEffect(() => {
    if (view.kind !== 'tool' || view.tool !== 'split' || !firstInputId) {
      setSplitBookmarks({ loading: false, items: [] })
      return
    }
    let live = true
    const defaultRange =
      firstInputPages >= 2
        ? `1-${Math.floor(firstInputPages / 2)}, ${Math.floor(firstInputPages / 2) + 1}-${firstInputPages}`
        : firstInputPages === 1
          ? '1'
          : ''
    const basePrefix = firstInputName.replace(/\.pdf$/i, '')
    setOptions((prev) => ({
      ...prev,
      splitRanges: defaultRange,
      splitPrefix: basePrefix,
    }))
    setSplitBookmarks({ loading: true, items: [] })
    void api.readBookmarks(firstInputId).then((res) => {
      if (!live) return
      setSplitBookmarks({ loading: false, items: res.ok ? res.bookmarks : [] })
    })
    return () => {
      live = false
    }
  }, [api, view, firstInputId, firstInputPages, firstInputName])

  const pick = async (tool: PdfToolId) => {
    const many = takesMany(tool)
    const result = await api.pickInputs(many, inputKindOf(tool), accepts(tool))
    acceptPickedResult(tool, result)
  }

  const drop = async (tool: PdfToolId, files: File[]) => {
    if (files.length === 0) return
    const result = await api.dropInputs(files, inputKindOf(tool), accepts(tool))
    acceptPickedResult(tool, result)
  }

  const unlockRow = async (inputId: string, isBackground = false, isEven = false) => {
    const pw = unlockDrafts[inputId] ?? ''
    if (!pw) return
    const res = await api.unlockInput(inputId, pw)
    if (!res.ok) {
      setUnlockErrors((prev) => ({ ...prev, [inputId]: t('errWrongPassword') }))
      return
    }
    setUnlockDrafts((prev) => {
      const next = { ...prev }
      delete next[inputId]
      return next
    })
    setUnlockErrors((prev) => {
      const next = { ...prev }
      delete next[inputId]
      return next
    })
    if (isBackground) {
      setBackground((prev) => (prev ? { ...prev, unlocked: true, pages: res.pages } : prev))
    } else if (isEven) {
      setEvenInput((prev) => (prev ? { ...prev, unlocked: true, pages: res.pages } : prev))
    } else {
      setInputs((prev) =>
        prev.map((item) =>
          item.id === inputId ? { ...item, unlocked: true, pages: res.pages } : item,
        ),
      )
    }
  }

  const findBlank = async () => {
    const input = inputs[0]
    if (!input) return
    setOutcome(null)
    setBlank({ ...NO_BLANK, finding: { done: 0, total: input.pages } })
    const stop = api.onProgress((done, total) =>
      setBlank((prev) => (prev.finding ? { ...prev, finding: { done, total } } : prev)),
    )
    try {
      const result = await api.findBlankPages(input.id)
      if (result.ok) {
        const chosen = result.candidates.filter((c) => c.reason === 'empty').map((c) => c.page)
        setBlank({ finding: null, found: result, chosen })
      } else {
        setBlank(NO_BLANK)
        if ('error' in result) setOutcome({ kind: 'error', message: t(ERROR_TEXT[result.error]) })
      }
    } finally {
      stop()
    }
  }

  const pickBackground = async () => {
    const result = await api.pickInputs(false, 'pdf')
    setRejected(result.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
    const picked = result.inputs[0]
    if (!picked) return
    if (background) releaseIds([background.id])
    setOutcome(null)
    setBackground(picked)
    setOptions((prev) =>
      (prev.backgroundPage ?? 1) > picked.pages ? { ...prev, backgroundPage: 1 } : prev,
    )
  }

  const pickEven = async () => {
    const result = await api.pickInputs(false, 'pdf')
    setRejected(result.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
    const picked = result.inputs[0]
    if (!picked) return
    if (evenInput) releaseIds([evenInput.id])
    setOutcome(null)
    setEvenInput(picked)
  }

  const move = (index: number, by: -1 | 1) => {
    setInputs((prev) => {
      const next = [...prev]
      const target = index + by
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target]!, next[index]!]
      return next
    })
  }

  const reorderInput = (from: number, to: number) => {
    if (from === to) return
    setInputs((prev) => {
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      if (!moved) return prev
      next.splice(to, 0, moved)
      return next
    })
  }

  const runTool = async (tool: PdfToolId, organizePlan?: PdfOrganizePageSpec[]) => {
    setBusy(true)
    setOutcome(null)
    setTargetMissed(null)
    const stop = api.onProgress((done, total, detail) => setProgress(detail ?? { done, total }))
    // the typed-again password is only checked here; it is never sent
    const { passwordConfirm: _confirm, ...sent } = options
    try {
      const result = await api.run({
        tool,
        inputIds: inputs.map((i) => i.id),
        options: tool === 'blankPages' ? { ...sent, removePages: blank.chosen.join(',') } : sent,
        ...(tool === 'overlay' && background ? { backgroundId: background.id } : {}),
        ...(tool === 'interleave' && evenInput ? { evenId: evenInput.id } : {}),
        ...(tool === 'organize' && organizePlan ? { organizePlan } : {}),
      })
      if (result.ok) {
        setRecentTools(pushRecentTool(tool))
        setOutcome({
          kind: 'done',
          outputs: result.outputs,
          ...(result.notice ? { notice: result.notice } : {}),
          ...(result.ocrSummary ? { ocrSummary: result.ocrSummary } : {}),
          ...(result.batch ? { batch: result.batch } : {}),
          ...(result.oversizedPages?.length ? { oversizedPages: result.oversizedPages } : {}),
          ...(result.lockedKept ? { lockedKept: result.lockedKept } : {}),
        })
        // a password the file now has, or had, is not kept on screen once it is used
        setOptions((prev) => ({
          ...prev,
          password: '',
          passwordConfirm: '',
          permissionPassword: '',
        }))
      } else if ('targetMissed' in result && result.targetMissed) {
        setTargetMissed({
          pendingId: result.pendingId,
          achievedBytes: result.achievedBytes,
          targetBytes: result.targetBytes,
          originalBytes: result.originalBytes,
        })
      } else if ('canceled' in result && result.canceled) {
        if (result.savedCount && result.savedCount > 0) {
          setOutcome({ kind: 'canceled', savedCount: result.savedCount })
        }
      } else if ('error' in result) {
        setOutcome({ kind: 'error', message: t(ERROR_TEXT[result.error]) })
      }
    } finally {
      stop()
      setProgress(null)
      setBusy(false)
    }
  }

  const handleConfirmPartial = async (save: boolean) => {
    if (!targetMissed) return
    setBusy(true)
    try {
      const res = await api.confirmSavePartial(targetMissed.pendingId, save)
      setTargetMissed(null)
      if (res.ok) {
        setRecentTools(pushRecentTool('compress'))
        setOutcome({
          kind: 'done',
          outputs: res.outputs,
          ...(res.notice ? { notice: res.notice } : {}),
        })
      } else if ('error' in res) {
        setOutcome({ kind: 'error', message: t(ERROR_TEXT[res.error]) })
      }
    } finally {
      setBusy(false)
    }
  }

  const handlePromoteResult = async (outputId: string, nextTool: PdfToolId) => {
    const res = await api.promoteResult(outputId, nextTool)
    if (!res.ok) {
      setOutcome({ kind: 'error', message: t(ERROR_TEXT[res.error]) })
      return
    }
    openTool({ kind: 'tool', tool: res.start.tool })
    setInputs(res.start.inputs)
    setRejected(res.start.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
  }

  const handlePromoteInput = async (inputId: string, nextTool: PdfToolId) => {
    const res = await api.promoteInput(inputId, nextTool)
    if (!res.ok) {
      setOutcome({ kind: 'error', message: t(ERROR_TEXT[res.error]) })
      return
    }
    openTool({ kind: 'tool', tool: res.start.tool })
    setInputs(res.start.inputs)
    setRejected(res.start.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
  }

  const set = (patch: PdfToolOptions) => setOptions((prev) => ({ ...prev, ...patch }))

  const startRef = useRef<(start: PdfToolsStart) => void>(() => {})
  startRef.current = (start) => {
    openTool({ kind: 'tool', tool: start.tool })
    setInputs(start.inputs)
    setRejected(start.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
  }
  useEffect(() => {
    const take = () =>
      void api.takeStart().then((start) => {
        if (start) startRef.current(start)
      })
    take()
    return api.onStartReady(take)
  }, [api])

  const query = search.trim().toLowerCase()
  const matchesQuery = (id: PdfToolId | PdfEditorToolId): boolean => {
    if (!query) return true
    const [titleKey, descKey] = TOOL_TEXT[id]
    return t(titleKey).toLowerCase().includes(query) || t(descKey).toLowerCase().includes(query)
  }

  const filteredGroups = useMemo(
    () =>
      GROUPS.map((g) => ({ ...g, tools: g.tools.filter(matchesQuery) })).filter(
        (g) => g.tools.length > 0,
      ),
    [query, lang],
  )
  const filteredEditorTools = useMemo(() => EDITOR_TOOLS.filter(matchesQuery), [query, lang])

  return (
    <div className="pt">
      <header className="pt-head">
        <h1 className="pt-title">{t('windowTitle')}</h1>
        {/* "pick a task first" is stale once a task is open */}
        {view.kind === 'home' && <p className="pt-intro">{t('intro')}</p>}
        <p className="pt-local">{t('localNote')}</p>
      </header>
      <main className="pt-body">
        {view.kind === 'home' && (
          <>
            <div className="pt-search-wrap">
              <input
                type="search"
                className="pt-input pt-search-input"
                placeholder={t('searchPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {!query && recentTools.length > 0 && (
              <section className="pt-section">
                <h2 className="pt-label">{t('recentTools')}</h2>
                <div className="pt-cards">
                  {recentTools.map((tool) => (
                    <button
                      key={`recent-${tool}`}
                      type="button"
                      className="pt-card"
                      onClick={() => openTool({ kind: 'tool', tool })}
                    >
                      <ToolIcon tool={tool} />
                      <span className="pt-card-text">
                        <span className="pt-card-title">{t(TOOL_TEXT[tool][0])}</span>
                        <span className="pt-card-desc">{t(TOOL_TEXT[tool][1])}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {filteredGroups.map((group) => (
              <section className="pt-section" key={group.label}>
                <h2 className="pt-label">{t(group.label)}</h2>
                <div className="pt-cards">
                  {group.tools.map((tool) => (
                    <button
                      key={tool}
                      type="button"
                      className="pt-card"
                      onClick={() => openTool({ kind: 'tool', tool })}
                    >
                      <ToolIcon tool={tool} />
                      <span className="pt-card-text">
                        <span className="pt-card-title">{t(TOOL_TEXT[tool][0])}</span>
                        <span className="pt-card-desc">{t(TOOL_TEXT[tool][1])}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}

            {filteredEditorTools.length > 0 && (
              <section className="pt-section">
                <h2 className="pt-label">{t('groupEditor')}</h2>
                <div className="pt-cards">
                  {filteredEditorTools.map((tool) => (
                    <button
                      key={tool}
                      type="button"
                      className="pt-card pt-card-editor"
                      onClick={() => openTool({ kind: 'editor', tool })}
                    >
                      <ToolIcon tool={tool} />
                      <span className="pt-card-text">
                        <span className="pt-card-title">{t(TOOL_TEXT[tool][0])}</span>
                        <span className="pt-card-desc">{t(TOOL_TEXT[tool][1])}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {filteredGroups.length === 0 && filteredEditorTools.length === 0 && (
              <p className="pt-hint">{t('searchEmpty')}</p>
            )}
          </>
        )}

        {view.kind === 'editor' && (
          <section className="pt-section">
            <button type="button" className="pt-back" onClick={() => openTool({ kind: 'home' })}>
              <span className="pt-back-arrow">
                <IconArrowLeft size={14} />
              </span>
              {t('back')}
            </button>
            <h2 className="pt-tool-title">{t(TOOL_TEXT[view.tool][0])}</h2>
            <p className="pt-hint">{t(TOOL_TEXT[view.tool][1])}</p>
            <p className="pt-hint">{t('editorHint')}</p>
            <div className="pt-actions">
              <button
                type="button"
                className="pt-btn pt-btn-primary"
                onClick={() => void api.openInEditor()}
              >
                {t('openInEditor')}
              </button>
            </div>
          </section>
        )}

        {view.kind === 'tool' && (
          <ToolPanel
            lang={lang}
            api={api}
            tool={view.tool}
            t={t}
            inputs={inputs}
            background={background}
            evenInput={evenInput}
            blank={blank}
            splitBookmarks={splitBookmarks}
            onOpenSplitInEditor={(id) => void api.openSplitInEditor(id)}
            progress={progress}
            audit={audit}
            targetMissed={targetMissed}
            ocrStatus={ocrStatus}
            unlockDrafts={unlockDrafts}
            unlockErrors={unlockErrors}
            onUnlockDraft={(id, val) => setUnlockDrafts((prev) => ({ ...prev, [id]: val }))}
            onUnlock={(id, isBg, isEv) => void unlockRow(id, isBg, isEv)}
            onConfirmPartial={(save) => void handleConfirmPartial(save)}
            onCancelRun={() => void api.cancelRun()}
            onFindBlank={() => void findBlank()}
            onCancelFind={() => void api.cancelFind()}
            onChooseBlank={(chosen) => setBlank((prev) => ({ ...prev, chosen }))}
            rejected={rejected}
            options={options}
            busy={busy}
            outcome={outcome}
            onBack={() => openTool({ kind: 'home' })}
            onPick={() => void pick(view.tool)}
            onDrop={(files) => void drop(view.tool, files)}
            onPickInsertPdf={async () => {
              const res = await api.pickInputs(false, 'pdf')
              setRejected(res.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
              return res.inputs[0] ?? null
            }}
            onTrackExtraInput={(id) => {
              extraOrganizeIdsRef.current.push(id)
            }}
            onPickBackground={() => void pickBackground()}
            onRemoveBackground={() => {
              if (background) releaseIds([background.id])
              setBackground(null)
            }}
            onPickEven={() => void pickEven()}
            onRemoveEven={() => {
              if (evenInput) releaseIds([evenInput.id])
              setEvenInput(null)
            }}
            onRemove={(id) => {
              releaseIds([id])
              setInputs((prev) => prev.filter((i) => i.id !== id))
              setBlank(NO_BLANK)
            }}
            onMove={move}
            onReorder={reorderInput}
            onOptions={set}
            onRun={(plan) => void runTool(view.tool, plan)}
            onOpen={(id) => void api.openResult(id)}
            onReveal={(id) => void api.revealResult(id)}
            onOpenInEditorWithInput={(id) => void api.openInEditorWithInput(id)}
            onPromoteResult={(outId, next) => void handlePromoteResult(outId, next)}
            onPromoteInput={(inId, next) => void handlePromoteInput(inId, next)}
          />
        )}
      </main>
      <footer className="pt-foot">
        <button type="button" className="pt-btn" onClick={() => void api.close()}>
          {t('close')}
        </button>
      </footer>
    </div>
  )
}

interface ToolPanelProps {
  lang: Lang
  api: PdfToolsWindowApi
  tool: PdfToolId
  t: (key: PdfToolsStringKey, params?: Params) => string
  inputs: PdfToolInput[]
  background: PdfToolInput | null
  evenInput: PdfToolInput | null
  blank: BlankState
  splitBookmarks: { loading: boolean; items: PdfBookmarkItem[] }
  onOpenSplitInEditor(inputId: string): void
  progress: PdfProgressEvent | null
  audit: PdfSpaceAudit | null
  targetMissed: TargetMissedState | null
  ocrStatus: { available: boolean; platform: string } | null
  unlockDrafts: Record<string, string>
  unlockErrors: Record<string, string>
  onUnlockDraft(id: string, val: string): void
  onUnlock(id: string, isBg?: boolean, isEven?: boolean): void
  onConfirmPartial(save: boolean): void
  onCancelRun(): void
  onFindBlank(): void
  onCancelFind(): void
  onChooseBlank(pages: number[]): void
  rejected: string[]
  options: PdfToolOptions
  busy: boolean
  outcome: Outcome
  onBack(): void
  onPick(): void
  onDrop(files: File[]): void
  onPickInsertPdf(): Promise<PdfToolInput | null>
  onTrackExtraInput(id: string): void
  onPickBackground(): void
  onRemoveBackground(): void
  onPickEven(): void
  onRemoveEven(): void
  onRemove(id: string): void
  onMove(index: number, by: -1 | 1): void
  onReorder(from: number, to: number): void
  onOptions(patch: PdfToolOptions): void
  onRun(plan?: PdfOrganizePageSpec[]): void
  onOpen(id: string): void
  onReveal(id: string): void
  onOpenInEditorWithInput(id: string): void
  onPromoteResult(outputId: string, nextTool: PdfToolId): void
  onPromoteInput(inputId: string, nextTool: PdfToolId): void
}

function ToolHead(p: {
  t: (key: PdfToolsStringKey, params?: Params) => string
  tool: PdfToolId
  busy: boolean
  onBack(): void
  hint: PdfToolsStringKey
}) {
  return (
    <>
      <button type="button" className="pt-back" disabled={p.busy} onClick={p.onBack}>
        <span className="pt-back-arrow">
          <IconArrowLeft size={14} />
        </span>
        {p.t('back')}
      </button>
      <h2 className="pt-tool-title">{p.t(TOOL_TEXT[p.tool][0])}</h2>
      <p className="pt-hint">{p.t(p.hint)}</p>
    </>
  )
}

function ToolPanel(p: ToolPanelProps) {
  const { t, tool, inputs, options } = p
  const [dragOver, setDragOver] = useState(false)
  const [dragRowIdx, setDragRowIdx] = useState<number | null>(null)
  const [chainChoice, setChainChoice] = useState<string>('')

  const many = takesMany(tool)
  const kind = inputKindOf(tool)
  const isBatch = BATCH_TOOLS.has(tool) && inputs.length >= 2
  const first = inputs[0]
  const hasUnlockedFile =
    inputs.some((i) => i.encrypted && i.unlocked) ||
    Boolean(p.background?.encrypted && p.background.unlocked) ||
    Boolean(p.evenInput?.encrypted && p.evenInput.unlocked)

  const usableInputs = inputs.filter(
    (i) => !i.encrypted || i.unlocked || tool === 'decrypt' || tool === 'repair',
  )
  const mixConverting =
    tool === 'merge' && inputs.some((i) => i.mixState === 'pending' || i.mixState === 'converting')
  const mixFailed = tool === 'merge' && inputs.some((i) => i.mixState === 'error')

  const splitReady = (opts: PdfToolOptions, pages: number): boolean => {
    const mode = opts.splitMode ?? 'ranges'
    if (mode === 'ranges') return parseSplitRangeList(opts.splitRanges ?? '', pages).ok
    if (mode === 'fixed') return (opts.splitFixedValue ?? opts.chunkSize ?? 1) >= 1
    if (mode === 'bookmarks') return !p.splitBookmarks.loading && p.splitBookmarks.items.length > 0
    const maxBytes = opts.splitMaxBytes ?? 0
    return maxBytes >= MIN_SPLIT_MAX_BYTES && maxBytes <= MAX_SPLIT_MAX_BYTES
  }

  const ready = (() => {
    if (tool === 'organize') return inputs.length === 1 && usableInputs.length === 1
    if (tool === 'split') {
      return (
        inputs.length === 1 &&
        usableInputs.length === 1 &&
        !!first &&
        splitReady(options, first.pages)
      )
    }
    if (tool === 'merge')
      return (
        inputs.length >= 2 && usableInputs.length === inputs.length && !mixConverting && !mixFailed
      )
    if (tool === 'interleave') {
      return (
        inputs.length === 1 &&
        usableInputs.length === 1 &&
        !!p.evenInput &&
        (!p.evenInput.encrypted || p.evenInput.unlocked === true)
      )
    }
    if (tool === 'ocr' && p.ocrStatus && !p.ocrStatus.available) return false
    if (many) {
      if (usableInputs.length === 0) return false
      if (
        tool === 'overlay' &&
        (!p.background || (p.background.encrypted && !p.background.unlocked))
      )
        return false
      if (tool === 'stripAnnots' && (options.annotKinds ?? []).length === 0) return false
      if (tool === 'encrypt' && !encryptReady(options)) return false
      if (tool === 'decrypt' && !options.password) return false
      return true
    }
    return (
      inputs.length === 1 &&
      usableInputs.length === 1 &&
      (tool !== 'blankPages' || p.blank.chosen.length > 0)
    )
  })()

  const pickLabel: PdfToolsStringKey =
    kind === 'image'
      ? inputs.length === 0
        ? 'pickImages'
        : 'addMoreImages'
      : kind === 'document'
        ? inputs.length === 0
          ? 'pickDocuments'
          : 'addMoreDocuments'
        : kind === 'mixed'
          ? inputs.length === 0
            ? 'pickMixed'
            : 'addMoreMixed'
          : inputs.length === 0
            ? 'pickFiles'
            : many
              ? 'addMore'
              : 'replaceFile'

  const hint: PdfToolsStringKey =
    kind === 'image'
      ? 'hintImages'
      : kind === 'document'
        ? 'hintDocsToPdf'
        : kind === 'mixed'
          ? 'hintMergeMixed'
          : tool === 'interleave'
            ? 'hintInterleave'
            : tool === 'duplex'
              ? 'hintDuplex'
              : tool === 'overlay'
                ? 'hintOverlay'
                : tool === 'decrypt'
                  ? 'hintDecrypt'
                  : tool === 'repair'
                    ? 'hintRepair'
                    : tool === 'piiMask'
                      ? 'descPiiMask'
                      : 'hintOne'

  const done = p.outcome?.kind === 'done' ? p.outcome : null
  const firstOutput = done?.outputs[0]
  const canChain =
    done &&
    !done.batch &&
    done.outputs.length === 1 &&
    firstOutput &&
    firstOutput.name.toLowerCase().endsWith('.pdf')

  const orderedChainTargets = useMemo(() => {
    const rec = RECOMMENDED_NEXT[tool] ?? []
    const base = CHAIN_TARGETS.filter((id) => id !== tool)
    const top = rec.filter((id) => base.includes(id))
    const rest = base.filter((id) => !top.includes(id))
    return [...top, ...rest]
  }, [tool])

  const meta = (input: PdfToolInput) =>
    input.kind === 'image' || input.pages === 0
      ? formatBytes(input.size, p.lang)
      : `${t(input.pages === 1 ? 'pageCountOne' : 'pageCount', { n: input.pages })} · ${formatBytes(input.size, p.lang)}`

  const renderUnlockRow = (input: PdfToolInput, isBg = false, isEven = false) => {
    if (!input.encrypted || input.unlocked || tool === 'decrypt' || tool === 'repair') return null
    return (
      <div className="pt-unlock-row">
        <span className="pt-badge pt-badge-warn">{t('lockedBadge')}</span>
        <input
          type="password"
          className="pt-input pt-unlock-input"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('unlockPlaceholder')}
          value={p.unlockDrafts[input.id] ?? ''}
          onChange={(e) => p.onUnlockDraft(input.id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') p.onUnlock(input.id, isBg, isEven)
          }}
        />
        <button
          type="button"
          className="pt-btn pt-btn-sm"
          disabled={p.busy || !(p.unlockDrafts[input.id] ?? '')}
          onClick={() => p.onUnlock(input.id, isBg, isEven)}
        >
          {t('unlockButton')}
        </button>
        {p.unlockErrors[input.id] && (
          <span className="pt-inline-error">{p.unlockErrors[input.id]}</span>
        )}
      </div>
    )
  }

  if (tool === 'piiMask')
    return (
      <section className="pt-section">
        <ToolHead t={t} tool={tool} busy={p.busy} onBack={p.onBack} hint={hint} />
        <PiiPanel api={p.api} t={t} />
      </section>
    )

  return (
    <section className="pt-section">
      <ToolHead t={t} tool={tool} busy={p.busy} onBack={p.onBack} hint={hint} />

      {tool === 'ocr' && p.ocrStatus && !p.ocrStatus.available && (
        <p className="pt-note pt-note-error" role="alert">
          {t('ocrUnavailable', { platform: p.ocrStatus.platform })}
        </p>
      )}

      {tool === 'interleave' && <h3 className="pt-field-label pt-subhead">{t('labelOddPdf')}</h3>}

      <div
        className={`pt-dropzone${dragOver ? ' is-drag-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            p.onDrop(Array.from(e.dataTransfer.files))
          }
        }}
      >
        {inputs.length > 0 ? (
          <ul className="pt-list">
            {inputs.map((input, index) => {
              const itemRot = options.itemRotations?.[input.id] ?? 0
              const mixPendingOrConverting =
                input.mixState === 'pending' || input.mixState === 'converting'
              return (
                <li
                  className="pt-item-wrap"
                  key={input.id}
                  draggable={many && !p.busy}
                  onDragStart={() => setDragRowIdx(index)}
                  onDragOver={(e) => {
                    if (dragRowIdx !== null) e.preventDefault()
                  }}
                  onDrop={(e) => {
                    if (dragRowIdx !== null) {
                      e.preventDefault()
                      e.stopPropagation()
                      p.onReorder(dragRowIdx, index)
                      setDragRowIdx(null)
                    }
                  }}
                  onDragEnd={() => setDragRowIdx(null)}
                >
                  <div className="pt-item">
                    {input.thumb && (
                      <img
                        src={input.thumb}
                        alt=""
                        className="pt-item-thumb"
                        style={itemRot ? { transform: `rotate(${itemRot}deg)` } : undefined}
                      />
                    )}
                    <span className="pt-item-name" title={input.name}>
                      {input.name}
                    </span>
                    {input.unlocked && (
                      <span className="pt-badge pt-badge-ok">{t('unlockedBadge')}</span>
                    )}
                    {input.mixState === 'pending' && (
                      <span className="pt-badge">{t('mixPending')}</span>
                    )}
                    {input.mixState === 'converting' && (
                      <span className="pt-badge">{t('mixConverting')}</span>
                    )}
                    {input.mixState === 'error' && (
                      <span className="pt-badge pt-badge-err">{t('mixError')}</span>
                    )}
                    <span className="pt-item-meta">{meta(input)}</span>
                    {tool === 'merge' && (
                      <input
                        type="text"
                        className="pt-input pt-range-mini"
                        disabled={mixPendingOrConverting || input.mixState === 'error'}
                        placeholder={t('optPerFileRange')}
                        value={options.mergeRanges?.[input.id] ?? ''}
                        onChange={(e) =>
                          p.onOptions({
                            mergeRanges: {
                              ...(options.mergeRanges ?? {}),
                              [input.id]: e.target.value,
                            },
                          })
                        }
                      />
                    )}
                    {tool === 'imagesToPdf' && (
                      <button
                        type="button"
                        className="pt-btn pt-btn-sm"
                        title={t('rotateItem')}
                        onClick={() =>
                          p.onOptions({
                            itemRotations: {
                              ...(options.itemRotations ?? {}),
                              [input.id]: ((itemRot + 90) % 360) as 0 | 90 | 180 | 270,
                            },
                          })
                        }
                      >
                        {itemRot > 0 ? `${itemRot}°` : '90°'}
                      </button>
                    )}
                    {many && (
                      <>
                        <button
                          type="button"
                          className="pt-icon-btn"
                          aria-label={t('moveUp')}
                          title={t('moveUp')}
                          disabled={p.busy || index === 0}
                          onClick={() => p.onMove(index, -1)}
                        >
                          <IconArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="pt-icon-btn"
                          aria-label={t('moveDown')}
                          title={t('moveDown')}
                          disabled={p.busy || index === inputs.length - 1}
                          onClick={() => p.onMove(index, 1)}
                        >
                          <IconArrowDown size={14} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="pt-icon-btn"
                      aria-label={t('remove')}
                      title={t('remove')}
                      disabled={p.busy}
                      onClick={() => p.onRemove(input.id)}
                    >
                      <IconClose size={14} />
                    </button>
                  </div>
                  {input.unsavedWarning && (
                    <p className="pt-item-warn">{t('unsavedWarningBadge')}</p>
                  )}
                  {renderUnlockRow(input)}
                </li>
              )
            })}
          </ul>
        ) : null}
        {/* the button first: the hint reads "or drop files here" */}
        <div className="pt-actions pt-actions-start">
          <button type="button" className="pt-btn" onClick={p.onPick} disabled={p.busy}>
            {t(pickLabel)}
          </button>
          <span className="pt-drop-inline">{t('dropZoneHint')}</span>
        </div>
      </div>

      {tool === 'interleave' && (
        <>
          <h3 className="pt-field-label pt-subhead">{t('labelEvenPdf')}</h3>
          {p.evenInput && (
            <ul className="pt-list">
              <li className="pt-item-wrap">
                <div className="pt-item">
                  <span className="pt-item-name" title={p.evenInput.name}>
                    {p.evenInput.name}
                  </span>
                  {p.evenInput.unlocked && (
                    <span className="pt-badge pt-badge-ok">{t('unlockedBadge')}</span>
                  )}
                  <span className="pt-item-meta">{meta(p.evenInput)}</span>
                  <button
                    type="button"
                    className="pt-icon-btn"
                    aria-label={t('remove')}
                    title={t('remove')}
                    disabled={p.busy}
                    onClick={p.onRemoveEven}
                  >
                    <IconClose size={14} />
                  </button>
                </div>
                {renderUnlockRow(p.evenInput, false, true)}
              </li>
            </ul>
          )}
          <div className="pt-actions pt-actions-start">
            <button type="button" className="pt-btn" onClick={p.onPickEven} disabled={p.busy}>
              {t(p.evenInput ? 'replaceEvenPdf' : 'pickEvenPdf')}
            </button>
          </div>
          {first &&
            p.evenInput &&
            first.pages > 0 &&
            p.evenInput.pages > 0 &&
            first.pages !== p.evenInput.pages && (
              <p className="pt-note pt-note-warn">
                {t('interleaveMismatchWarn', { odd: first.pages, even: p.evenInput.pages })}
              </p>
            )}
        </>
      )}

      {tool === 'overlay' && (
        <>
          <h3 className="pt-field-label pt-subhead">{t('labelBackground')}</h3>
          {p.background && (
            <ul className="pt-list">
              <li className="pt-item-wrap">
                <div className="pt-item">
                  <span className="pt-item-name" title={p.background.name}>
                    {p.background.name}
                  </span>
                  {p.background.unlocked && (
                    <span className="pt-badge pt-badge-ok">{t('unlockedBadge')}</span>
                  )}
                  <span className="pt-item-meta">{meta(p.background)}</span>
                  <button
                    type="button"
                    className="pt-icon-btn"
                    aria-label={t('remove')}
                    title={t('remove')}
                    disabled={p.busy}
                    onClick={p.onRemoveBackground}
                  >
                    <IconClose size={14} />
                  </button>
                </div>
                {renderUnlockRow(p.background, true, false)}
              </li>
            </ul>
          )}
          <div className="pt-actions pt-actions-start">
            <button type="button" className="pt-btn" onClick={p.onPickBackground} disabled={p.busy}>
              {t(p.background ? 'replaceBackground' : 'pickBackground')}
            </button>
          </div>
        </>
      )}

      {hasUnlockedFile && <p className="pt-note pt-note-warn">{t('noticeUnlockedUnencrypted')}</p>}

      {tool === 'convertFromPdf' &&
        first &&
        inputs.length === 1 &&
        first.hasTextLayer === false && (
          <div className="pt-note pt-note-warn">
            <p className="pt-warn-text">{t('scannedBanner')}</p>
            <div className="pt-actions pt-actions-start">
              <button
                type="button"
                className="pt-btn pt-btn-sm"
                onClick={() => p.onPromoteInput(first.id, 'ocr')}
              >
                {t('runOcrFirst')}
              </button>
            </div>
          </div>
        )}

      {p.rejected.map((line) => (
        <p className="pt-note pt-note-error" key={line} role="alert">
          {line}
        </p>
      ))}

      {first && tool === 'organize' && (!first.encrypted || first.unlocked) && (
        <OrganizeView
          t={t}
          primaryInput={first}
          busy={p.busy}
          onSave={(plan) => p.onRun(plan)}
          onPickInsertPdf={p.onPickInsertPdf}
          onTrackExtraInput={p.onTrackExtraInput}
        />
      )}

      {first && tool === 'blankPages' && (!first.encrypted || first.unlocked) && (
        <BlankPagesReview
          t={t}
          blank={p.blank}
          busy={p.busy}
          onFind={p.onFindBlank}
          onCancel={p.onCancelFind}
          onChoose={p.onChooseBlank}
        />
      )}

      {first && tool === 'compress' && (
        <CompressOptions
          lang={p.lang}
          t={t}
          options={options}
          audit={p.audit}
          targetMissed={p.targetMissed}
          busy={p.busy}
          onChange={p.onOptions}
          onConfirmPartial={p.onConfirmPartial}
        />
      )}

      {first && tool !== 'organize' && tool !== 'compress' && (
        <Options
          tool={tool}
          t={t}
          options={options}
          pages={first.pages}
          inputCount={inputs.length}
          isBatch={isBatch}
          sourceName={first.name}
          sourceId={first.id}
          splitBookmarks={p.splitBookmarks}
          onOpenSplitInEditor={p.onOpenSplitInEditor}
          backgroundPages={p.background?.pages ?? 0}
          onChange={p.onOptions}
        />
      )}

      {tool !== 'organize' && (
        <div className="pt-actions pt-run-row">
          {(tool === 'pdfToImages' || tool === 'convertFromPdf') && first && (
            <button
              type="button"
              className="pt-btn"
              disabled={p.busy}
              onClick={() => p.onOpenInEditorWithInput(first.id)}
            >
              {t('openThisInEditor')}
            </button>
          )}
          <button
            type="button"
            className="pt-btn pt-btn-primary"
            disabled={!ready || p.busy}
            onClick={() => p.onRun()}
          >
            {p.busy ? t('running') : t('run')}
          </button>
        </div>
      )}

      {p.busy && (p.progress || runsAsJob(tool)) && (
        <div className="pt-actions" role="status">
          {p.progress && (
            <span className="pt-hint">
              {p.progress.fileTotal && p.progress.fileTotal > 1 && p.progress.currentName
                ? t('batchProgress', {
                    fileDone: (p.progress.fileDone ?? 0) + 1,
                    fileTotal: p.progress.fileTotal,
                    name: p.progress.currentName,
                    done: p.progress.done,
                    total: p.progress.total,
                  })
                : t('workingProgress', { done: p.progress.done, total: p.progress.total })}
            </span>
          )}
          <button type="button" className="pt-btn" onClick={p.onCancelRun}>
            {t('cancelRun')}
          </button>
        </div>
      )}

      {p.outcome?.kind === 'error' && (
        <p className="pt-note pt-note-error" role="alert">
          {p.outcome.message}
        </p>
      )}

      {p.outcome?.kind === 'canceled' && (
        <p className="pt-note pt-note-warn" role="status">
          {t('canceledSavedCount', { n: p.outcome.savedCount })}
        </p>
      )}

      {done && done.batch && (
        <>
          {done.notice === 'unlocked-unencrypted' && (
            <p className="pt-note pt-note-warn">{t('noticeUnlockedUnencrypted')}</p>
          )}
          <BatchSummary
            lang={p.lang}
            t={t}
            items={done.batch}
            errorText={ERROR_TEXT}
            firstOutputId={firstOutput?.id}
            onReveal={p.onReveal}
          />
        </>
      )}

      {done && !done.batch && firstOutput && (
        <div className="pt-note pt-note-done" role="status">
          <div className="pt-done-text">
            <span>
              {done.ocrSummary
                ? t('doneOcr', {
                    name: firstOutput.name,
                    ocred: done.ocrSummary.ocredPages,
                    skipped: done.ocrSummary.skippedPages,
                  })
                : done.outputs.length === 1
                  ? tool === 'compress' && first
                    ? t('doneCompressed', {
                        name: firstOutput.name,
                        before: formatBytes(first.size, p.lang),
                        after: formatBytes(firstOutput.size, p.lang),
                      })
                    : t('doneOne', { name: firstOutput.name })
                  : t('doneMany', { n: done.outputs.length })}
              {done.oversizedPages?.length
                ? ` ${t('splitOversizedWarn', { pages: formatPartPages(done.oversizedPages) })}`
                : ''}
              {done.lockedKept ? ` ${t('annotsLockedKept', { n: done.lockedKept })}` : ''}
            </span>
            {done.notice === 'unlocked-unencrypted' && (
              <span className="pt-done-sub">{t('noticeUnlockedUnencrypted')}</span>
            )}
          </div>
          <span className="pt-done-actions">
            {done.outputs.length === 1 && !firstOutput.name.toLowerCase().endsWith('.zip') && (
              <button type="button" className="pt-btn" onClick={() => p.onOpen(firstOutput.id)}>
                {t('openResult')}
              </button>
            )}
            <button type="button" className="pt-btn" onClick={() => p.onReveal(firstOutput.id)}>
              {t('reveal')}
            </button>
            {canChain && (
              <select
                className="pt-input pt-chain-select"
                aria-label={t('continueWith')}
                value={chainChoice}
                onChange={(e) => {
                  const next = e.target.value as PdfToolId | ''
                  setChainChoice('')
                  if (next) p.onPromoteResult(firstOutput.id, next)
                }}
              >
                <option value="">{t('continueWith')} ▾</option>
                {orderedChainTargets.map((nextId) => (
                  <option key={nextId} value={nextId}>
                    {t(TOOL_TEXT[nextId][0])}
                  </option>
                ))}
              </select>
            )}
          </span>
        </div>
      )}
    </section>
  )
}

interface OptionsProps {
  tool: PdfToolId
  t: (key: PdfToolsStringKey, params?: Params) => string
  options: PdfToolOptions
  pages: number
  inputCount: number
  isBatch: boolean
  sourceName: string
  sourceId: string
  splitBookmarks: { loading: boolean; items: PdfBookmarkItem[] }
  onOpenSplitInEditor(inputId: string): void
  /** overlay: pages of the picked background, 0 before one is picked */
  backgroundPages: number
  onChange(patch: PdfToolOptions): void
}

function SplitOptions({
  t,
  options,
  pages,
  sourceName,
  sourceId,
  splitBookmarks,
  onOpenSplitInEditor,
  onChange,
}: Omit<OptionsProps, 'tool' | 'backgroundPages' | 'inputCount' | 'isBatch'>) {
  const [sizeUnit, setSizeUnit] = useState<SplitSizeUnit>('MB')
  const [showFiles, setShowFiles] = useState(false)
  const [patternTouched, setPatternTouched] = useState(false)

  const mode = options.splitMode ?? 'ranges'
  const fixedKind = options.splitFixedKind ?? 'pagesPerFile'
  const fixedValue = options.splitFixedValue ?? options.chunkSize ?? 1
  const bookmarkLevel = options.splitBookmarkLevel ?? 1
  const includeLeading = options.splitIncludeLeading !== false
  const maxBytes = options.splitMaxBytes ?? 10 * 1024 * 1024
  const sizeInput =
    sizeUnit === 'MB'
      ? Math.round((maxBytes / (1024 * 1024)) * 100) / 100
      : Math.round((maxBytes / 1024) * 100) / 100
  const pattern = options.splitPattern ?? 'numbered'
  const prefix = options.splitPrefix ?? sourceName.replace(/\.pdf$/i, '')
  const createSubfolder = options.splitCreateSubfolder !== false

  const plan = useMemo<SplitPlanRequest>(() => {
    if (mode === 'ranges') {
      const parsed = parseSplitRangeList(options.splitRanges ?? '', pages)
      return {
        mode: 'ranges',
        ranges: parsed.ok ? parsed.ranges : [],
        mergeRanges: options.splitMergeRanges === true,
      }
    }
    if (mode === 'fixed') {
      return { mode: 'fixed', kind: fixedKind, value: fixedValue }
    }
    if (mode === 'bookmarks') {
      return {
        mode: 'bookmarks',
        level: bookmarkLevel,
        includeLeadingPages: includeLeading,
        bookmarks: splitBookmarks.items,
      }
    }
    return { mode: 'maxSize', maxBytes }
  }, [
    mode,
    options.splitRanges,
    options.splitMergeRanges,
    pages,
    fixedKind,
    fixedValue,
    bookmarkLevel,
    includeLeading,
    splitBookmarks.items,
    maxBytes,
  ])

  const planned = useMemo(
    () => planSplitParts(plan, pages, splitBookmarks.items),
    [plan, pages, splitBookmarks.items],
  )
  const previewNames = useMemo(
    () =>
      planned.ok && !planned.dynamic
        ? formatSplitOutputNames(planned.parts, sourceName, { prefix, pattern })
        : [],
    [planned, sourceName, prefix, pattern],
  )
  const multiOutput = planned.ok && (planned.dynamic || planned.parts.length >= 2)
  const subfolder = splitSubfolderName(sourceName, prefix)

  const switchMode = (next: 'ranges' | 'fixed' | 'bookmarks' | 'maxSize') => {
    onChange({
      splitMode: next,
      ...(!patternTouched ? { splitPattern: next === 'bookmarks' ? 'bookmark' : 'numbered' } : {}),
    })
  }

  return (
    <div className="pt-fields">
      <div className="pt-split-tabs" role="tablist">
        {(
          [
            ['ranges', 'splitModeRanges'],
            ['fixed', 'splitModeFixed'],
            ['bookmarks', 'splitModeBookmarks'],
            ['maxSize', 'splitModeMaxSize'],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            className={`pt-split-tab${mode === id ? ' active' : ''}`}
            onClick={() => switchMode(id)}
          >
            {t(key)}
          </button>
        ))}
      </div>

      {mode === 'ranges' && (
        <>
          <label className="pt-field">
            <span className="pt-field-label">{t('splitRangesLabel')}</span>
            <input
              type="text"
              className="pt-input"
              value={options.splitRanges ?? ''}
              placeholder={
                pages >= 2
                  ? `1-${Math.floor(pages / 2)}, ${Math.floor(pages / 2) + 1}-${pages}`
                  : '1'
              }
              onChange={(e) => onChange({ splitRanges: e.target.value })}
            />
          </label>
          <label className="pt-check">
            <input
              type="checkbox"
              checked={options.splitMergeRanges === true}
              onChange={(e) => onChange({ splitMergeRanges: e.target.checked })}
            />
            {t('splitMergeRanges')}
          </label>
        </>
      )}

      {mode === 'fixed' && (
        <>
          <fieldset className="pt-field pt-choices">
            <Choice
              name="splitFixedKind"
              checked={fixedKind === 'pagesPerFile'}
              label={t('splitFixedEvery')}
              onPick={() => onChange({ splitFixedKind: 'pagesPerFile' })}
            />
            <Choice
              name="splitFixedKind"
              checked={fixedKind === 'fileCount'}
              label={t('splitFixedCount')}
              onPick={() => onChange({ splitFixedKind: 'fileCount' })}
            />
          </fieldset>
          <label className="pt-field">
            <span className="pt-field-label">
              {fixedKind === 'pagesPerFile' ? t('optChunk') : t('splitFixedFilesLabel')}
            </span>
            <input
              type="number"
              className="pt-input pt-input-short"
              min={1}
              max={pages}
              value={fixedValue}
              onChange={(e) =>
                onChange({
                  splitFixedValue: Math.max(
                    1,
                    Math.min(pages, Math.floor(Number(e.target.value) || 1)),
                  ),
                })
              }
            />
          </label>
          <div className="pt-split-presets">
            {(fixedKind === 'pagesPerFile' ? [1, 2, 5, 10] : [2, 3, 4, 5])
              .filter((n) => n <= pages)
              .map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`pt-split-chip${fixedValue === n ? ' active' : ''}`}
                  onClick={() => onChange({ splitFixedValue: n })}
                >
                  {fixedKind === 'pagesPerFile'
                    ? n === 1
                      ? t('splitPresetAll')
                      : t('splitPresetEvery', { n })
                    : `${n}`}
                </button>
              ))}
          </div>
        </>
      )}

      {mode === 'bookmarks' && (
        <>
          {splitBookmarks.loading ? (
            <p className="pt-hint">{t('splitLoadingBookmarks')}</p>
          ) : splitBookmarks.items.length === 0 ? (
            <p className="pt-hint">{t('splitNoBookmarks')}</p>
          ) : (
            <>
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('splitBookmarkLevel')}</legend>
                <Choice
                  name="splitBookmarkLevel"
                  checked={bookmarkLevel === 1}
                  label={t('splitBookmarkLevel1')}
                  onPick={() => onChange({ splitBookmarkLevel: 1 })}
                />
                <Choice
                  name="splitBookmarkLevel"
                  checked={bookmarkLevel === 2}
                  label={t('splitBookmarkLevel2')}
                  onPick={() => onChange({ splitBookmarkLevel: 2 })}
                />
              </fieldset>
              <label className="pt-check">
                <input
                  type="checkbox"
                  checked={includeLeading}
                  onChange={(e) => onChange({ splitIncludeLeading: e.target.checked })}
                />
                {t('splitIncludeLeading')}
              </label>
            </>
          )}
        </>
      )}

      {mode === 'maxSize' && (
        <>
          <div className="pt-field">
            <span className="pt-field-label">{t('splitMaxSizeLabel')}</span>
            <div className="pt-split-size-row">
              <input
                type="number"
                className="pt-input pt-input-short"
                min={1}
                step="any"
                value={sizeInput}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0)
                  onChange({
                    splitMaxBytes: Math.round(val * (sizeUnit === 'MB' ? 1024 * 1024 : 1024)),
                  })
                }}
              />
              <select
                className="pt-input pt-split-unit"
                value={sizeUnit}
                onChange={(e) => {
                  const nextUnit: SplitSizeUnit = e.target.value === 'KB' ? 'KB' : 'MB'
                  setSizeUnit(nextUnit)
                  onChange({
                    splitMaxBytes: Math.round(sizeInput * (nextUnit === 'MB' ? 1024 * 1024 : 1024)),
                  })
                }}
              >
                <option value="MB">MB</option>
                <option value="KB">KB</option>
              </select>
            </div>
          </div>
          <div className="pt-split-presets">
            {[5, 10, 20, 50].map((mb) => (
              <button
                key={mb}
                type="button"
                className={`pt-split-chip${maxBytes === mb * 1024 * 1024 ? ' active' : ''}`}
                onClick={() => {
                  setSizeUnit('MB')
                  onChange({ splitMaxBytes: mb * 1024 * 1024 })
                }}
              >
                {mb} MB
              </button>
            ))}
          </div>
          <p className="pt-hint">{t('splitMaxSizeNote')}</p>
        </>
      )}

      {/* Live output preview */}
      <div className="pt-split-preview">
        <div className="pt-split-preview-head">
          <span className="pt-split-preview-count">
            {!planned.ok
              ? mode === 'bookmarks'
                ? t('splitNoBookmarks')
                : mode === 'maxSize'
                  ? t('errInvalidSize')
                  : t('errRange')
              : planned.dynamic
                ? t('splitPreviewDynamic')
                : planned.parts.length === 1
                  ? t('splitPreviewOne')
                  : t('splitPreviewCount', { n: planned.parts.length })}
          </span>
          {planned.ok && !planned.dynamic && previewNames.length > 0 && (
            <button type="button" className="pt-split-link" onClick={() => setShowFiles((v) => !v)}>
              {showFiles ? t('splitHideFiles') : t('splitShowFiles')}
            </button>
          )}
        </div>
        {showFiles && planned.ok && !planned.dynamic && (
          <ul className="pt-split-files">
            {planned.parts.map((part, idx) => (
              <li key={idx} className="pt-split-file">
                <span className="pt-split-file-name" title={previewNames[idx]}>
                  {previewNames[idx]}
                </span>
                <span className="pt-split-file-pages">{formatPartPages(part.pages)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Output naming & subfolder */}
      <div className="pt-split-output-row">
        <label className="pt-field">
          <span className="pt-field-label">{t('splitPrefix')}</span>
          <input
            type="text"
            className="pt-input"
            value={prefix}
            onChange={(e) => onChange({ splitPrefix: e.target.value })}
          />
        </label>
        <label className="pt-field">
          <span className="pt-field-label">{t('splitPattern')}</span>
          <select
            className="pt-input"
            value={pattern}
            onChange={(e) => {
              setPatternTouched(true)
              onChange({ splitPattern: e.target.value as SplitNamingPattern })
            }}
          >
            <option value="numbered">{t('splitPatternNumbered')}</option>
            <option value="range">{t('splitPatternRange')}</option>
            {mode === 'bookmarks' && <option value="bookmark">{t('splitPatternBookmark')}</option>}
          </select>
        </label>
      </div>

      {multiOutput && (
        <label className="pt-check">
          <input
            type="checkbox"
            checked={createSubfolder}
            onChange={(e) => onChange({ splitCreateSubfolder: e.target.checked })}
          />
          {t('splitSubfolder', { folder: subfolder })}
        </label>
      )}

      {pages > 1 && (
        <div>
          <button type="button" className="pt-btn" onClick={() => onOpenSplitInEditor(sourceId)}>
            {t('splitVisualInEditor')}
          </button>
        </div>
      )}
    </div>
  )
}

function Options({
  tool,
  t,
  options,
  pages,
  inputCount,
  isBatch,
  sourceName,
  sourceId,
  splitBookmarks,
  onOpenSplitInEditor,
  backgroundPages,
  onChange,
}: OptionsProps) {
  switch (tool) {
    case 'split':
      return (
        <SplitOptions
          t={t}
          options={options}
          pages={pages}
          sourceName={sourceName}
          sourceId={sourceId}
          splitBookmarks={splitBookmarks}
          onOpenSplitInEditor={onOpenSplitInEditor}
          onChange={onChange}
        />
      )
    case 'merge':
      return (
        <div className="pt-fields">
          <label className="pt-check">
            <input
              type="checkbox"
              checked={options.addBookmarks !== false}
              onChange={(e) => onChange({ addBookmarks: e.target.checked })}
            />
            {t('optAddBookmarks')}
          </label>
          <label className="pt-field">
            <span className="pt-field-label">{t('optUnifyPaper')}</span>
            <select
              className="pt-input pt-input-short"
              value={options.unifyPaper ?? 'keep'}
              onChange={(e) => onChange({ unifyPaper: e.target.value as 'keep' | PdfToolPaper })}
            >
              <option value="keep">{t('optKeepPaper')}</option>
              {PDF_TOOL_PAPERS.map((paper) => (
                <option key={paper} value={paper}>
                  {paper}
                </option>
              ))}
            </select>
          </label>
        </div>
      )
    case 'interleave':
      return (
        <label className="pt-check">
          <input
            type="checkbox"
            checked={options.reverseEven !== false}
            onChange={(e) => onChange({ reverseEven: e.target.checked })}
          />
          {t('optReverseEven')}
        </label>
      )
    case 'ocr':
      return (
        <div className="pt-fields">
          {!isBatch && (
            <label className="pt-field">
              <span className="pt-field-label">{t('optApplyPages')}</span>
              <input
                type="text"
                className="pt-input"
                value={options.applyPages ?? ''}
                placeholder={`1-${pages}`}
                onChange={(e) => onChange({ applyPages: e.target.value })}
              />
            </label>
          )}
          <label className="pt-check">
            <input
              type="checkbox"
              checked={options.reocrExisting === true}
              onChange={(e) => onChange({ reocrExisting: e.target.checked })}
            />
            {t('optReocrExisting')}
          </label>
        </div>
      )
    case 'docsToPdf':
      return (
        <div className="pt-fields">
          {inputCount >= 2 && (
            <>
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('optDocsOutputMode')}</legend>
                <Choice
                  name="docsOutputMode"
                  checked={options.docsOutputMode !== 'merge'}
                  label={t('optDocsEach')}
                  onPick={() => onChange({ docsOutputMode: 'each' })}
                />
                <Choice
                  name="docsOutputMode"
                  checked={options.docsOutputMode === 'merge'}
                  label={t('optDocsMerge')}
                  onPick={() => onChange({ docsOutputMode: 'merge' })}
                />
              </fieldset>
              {options.docsOutputMode === 'merge' && (
                <label className="pt-check">
                  <input
                    type="checkbox"
                    checked={options.addBookmarks !== false}
                    onChange={(e) => onChange({ addBookmarks: e.target.checked })}
                  />
                  {t('optAddBookmarks')}
                </label>
              )}
            </>
          )}
          <p className="pt-hint">{t('noteDocsHtmlImages')}</p>
        </div>
      )
    case 'pdfToImages': {
      const mode = options.pdfToImagesMode ?? 'pages'
      const format = options.imageFormat ?? 'jpg'
      return (
        <div className="pt-fields">
          <fieldset className="pt-field pt-choices">
            <legend className="pt-field-label">{t('optPdfToImgMode')}</legend>
            <Choice
              name="pdfToImagesMode"
              checked={mode !== 'embedded'}
              label={t('optModePages')}
              onPick={() => onChange({ pdfToImagesMode: 'pages' })}
            />
            <Choice
              name="pdfToImagesMode"
              checked={mode === 'embedded'}
              label={t('optModeEmbedded')}
              onPick={() => onChange({ pdfToImagesMode: 'embedded' })}
            />
          </fieldset>
          {mode === 'pages' && (
            <>
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('optImageFormat')}</legend>
                <Choice
                  name="imageFormat"
                  checked={format === 'jpg'}
                  label="JPG"
                  onPick={() => onChange({ imageFormat: 'jpg' })}
                />
                <Choice
                  name="imageFormat"
                  checked={format === 'png'}
                  label="PNG"
                  onPick={() => onChange({ imageFormat: 'png' })}
                />
              </fieldset>
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('optImageDpi')}</legend>
                {([150, 200, 300] as const).map((dpi) => (
                  <Choice
                    key={dpi}
                    name="imageDpi"
                    checked={(options.imageDpi ?? 200) === dpi}
                    label={`${dpi} DPI`}
                    onPick={() => onChange({ imageDpi: dpi })}
                  />
                ))}
              </fieldset>
              {format === 'jpg' && (
                <fieldset className="pt-field pt-choices">
                  <legend className="pt-field-label">{t('optImageQuality')}</legend>
                  <Choice
                    name="imageQuality"
                    checked={options.imageQuality === 'high'}
                    label={t('optQualHigh')}
                    onPick={() => onChange({ imageQuality: 'high' })}
                  />
                  <Choice
                    name="imageQuality"
                    checked={(options.imageQuality ?? 'medium') === 'medium'}
                    label={t('optQualMedium')}
                    onPick={() => onChange({ imageQuality: 'medium' })}
                  />
                  <Choice
                    name="imageQuality"
                    checked={options.imageQuality === 'small'}
                    label={t('optQualSmall')}
                    onPick={() => onChange({ imageQuality: 'small' })}
                  />
                </fieldset>
              )}
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('optImageOutMode')}</legend>
                <Choice
                  name="imageOutMode"
                  checked={options.imageOutMode !== 'folder'}
                  label={t('optOutZip')}
                  onPick={() => onChange({ imageOutMode: 'zip' })}
                />
                <Choice
                  name="imageOutMode"
                  checked={options.imageOutMode === 'folder'}
                  label={t('optOutFolder')}
                  onPick={() => onChange({ imageOutMode: 'folder' })}
                />
              </fieldset>
            </>
          )}
          {!isBatch && (
            <label className="pt-field">
              <span className="pt-field-label">{t('optApplyPages')}</span>
              <input
                type="text"
                className="pt-input"
                value={options.applyPages ?? ''}
                placeholder={`1-${pages}`}
                onChange={(e) => onChange({ applyPages: e.target.value })}
              />
            </label>
          )}
        </div>
      )
    }
    case 'convertFromPdf': {
      const fmt = options.targetFormat ?? 'docx'
      return (
        <div className="pt-fields">
          <label className="pt-field">
            <span className="pt-field-label">{t('optConvertFormat')}</span>
            <select
              className="pt-input pt-input-med"
              value={fmt}
              onChange={(e) => onChange({ targetFormat: e.target.value as PdfConvertFormat })}
            >
              {CONVERT_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          {!isBatch && (
            <label className="pt-field">
              <span className="pt-field-label">{t('optApplyPages')}</span>
              <input
                type="text"
                className="pt-input"
                value={options.applyPages ?? ''}
                placeholder={`1-${pages}`}
                onChange={(e) => onChange({ applyPages: e.target.value })}
              />
            </label>
          )}
          {fmt === 'epub' && (
            <>
              <label className="pt-field">
                <span className="pt-field-label">{t('optEpubTitle')}</span>
                <input
                  type="text"
                  className="pt-input"
                  value={options.epubTitle ?? ''}
                  onChange={(e) => onChange({ epubTitle: e.target.value })}
                />
              </label>
              <label className="pt-field">
                <span className="pt-field-label">{t('optEpubAuthor')}</span>
                <input
                  type="text"
                  className="pt-input"
                  value={options.epubAuthor ?? ''}
                  onChange={(e) => onChange({ epubAuthor: e.target.value })}
                />
              </label>
              <label className="pt-check">
                <input
                  type="checkbox"
                  checked={options.epubCover !== false}
                  onChange={(e) => onChange({ epubCover: e.target.checked })}
                />
                {t('optEpubCover')}
              </label>
              <label className="pt-check">
                <input
                  type="checkbox"
                  checked={options.epubPageBreaks === true}
                  onChange={(e) => onChange({ epubPageBreaks: e.target.checked })}
                />
                {t('optEpubPageBreaks')}
              </label>
            </>
          )}
        </div>
      )
    }
    case 'extract':
      return (
        <label className="pt-field">
          <span className="pt-field-label">{t('optRange')}</span>
          <input
            type="text"
            className="pt-input"
            value={options.pages ?? ''}
            placeholder={`1-${pages}`}
            onChange={(e) => onChange({ pages: e.target.value })}
          />
        </label>
      )
    case 'nup':
      return (
        <div className="pt-fields">
          <label className="pt-field">
            <span className="pt-field-label">{t('optPerSheet')}</span>
            <select
              className="pt-input pt-input-short"
              value={options.perSheet ?? 2}
              onChange={(e) => onChange({ perSheet: Number(e.target.value) })}
            >
              {PER_SHEET.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="pt-field pt-choices">
            <legend className="pt-field-label">{t('optDirection')}</legend>
            <Choice
              name="direction"
              checked={options.direction !== 'vertical'}
              label={t('optHorizontal')}
              onPick={() => onChange({ direction: 'horizontal' })}
            />
            <Choice
              name="direction"
              checked={options.direction === 'vertical'}
              label={t('optVertical')}
              onPick={() => onChange({ direction: 'vertical' })}
            />
          </fieldset>
          <label className="pt-check">
            <input
              type="checkbox"
              checked={options.separator === true}
              onChange={(e) => onChange({ separator: e.target.checked })}
            />
            {t('optSeparator')}
          </label>
        </div>
      )
    case 'rotate':
      return (
        <fieldset className="pt-field pt-choices">
          <legend className="pt-field-label">{t('optRotation')}</legend>
          <Choice
            name="rotation"
            checked={options.rotation === 90}
            label={t('optRotateRight')}
            onPick={() => onChange({ rotation: 90 })}
          />
          <Choice
            name="rotation"
            checked={options.rotation === 270}
            label={t('optRotateLeft')}
            onPick={() => onChange({ rotation: 270 })}
          />
          <Choice
            name="rotation"
            checked={options.rotation === 180}
            label={t('opt180')}
            onPick={() => onChange({ rotation: 180 })}
          />
        </fieldset>
      )
    case 'pageSize':
      return (
        <label className="pt-field">
          <span className="pt-field-label">{t('optPaper')}</span>
          <select
            className="pt-input pt-input-short"
            value={options.paper ?? 'A4'}
            onChange={(e) => onChange({ paper: e.target.value as PdfToolPaper })}
          >
            {PDF_TOOL_PAPERS.map((paper) => (
              <option key={paper} value={paper}>
                {paper}
              </option>
            ))}
          </select>
        </label>
      )
    case 'splitPages':
      return (
        <fieldset className="pt-field pt-choices">
          <legend className="pt-field-label">{t('optPerPage')}</legend>
          {([2, 4, 9] as const).map((n) => (
            <Choice
              key={n}
              name="perPage"
              checked={(options.perPage ?? 2) === n}
              label={String(n)}
              onPick={() => onChange({ perPage: n })}
            />
          ))}
        </fieldset>
      )
    case 'imagesToPdf': {
      const paper = options.imagePaper ?? 'A4'
      return (
        <div className="pt-fields">
          <label className="pt-field">
            <span className="pt-field-label">{t('optPaper')}</span>
            <select
              className="pt-input pt-input-short"
              value={paper}
              onChange={(e) => onChange({ imagePaper: e.target.value as PdfToolPaper | 'image' })}
            >
              {PDF_TOOL_PAPERS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value="image">{t('optImageSize')}</option>
            </select>
          </label>
          {paper !== 'image' && (
            <>
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('optOrientation')}</legend>
                {(
                  [
                    ['auto', 'optOrientAuto'],
                    ['portrait', 'optOrientPortrait'],
                    ['landscape', 'optOrientLandscape'],
                  ] as const
                ).map(([id, label]) => (
                  <Choice
                    key={id}
                    name="imageOrientation"
                    checked={(options.imageOrientation ?? 'auto') === id}
                    label={t(label)}
                    onPick={() => onChange({ imageOrientation: id as PdfImageOrientation })}
                  />
                ))}
              </fieldset>
              <fieldset className="pt-field pt-choices">
                <legend className="pt-field-label">{t('optMargin')}</legend>
                {PDF_TOOL_MARGINS.map((margin) => (
                  <Choice
                    key={margin}
                    name="margin"
                    checked={(options.margin ?? 'small') === margin}
                    label={t(MARGIN_TEXT[margin])}
                    onPick={() => onChange({ margin })}
                  />
                ))}
              </fieldset>
            </>
          )}
          <fieldset className="pt-field pt-choices">
            <legend className="pt-field-label">{t('optImageOptimize')}</legend>
            {(
              [
                ['original', 'optImgOrig'],
                ['balanced', 'optImgBalanced'],
                ['compact', 'optImgCompact'],
              ] as const
            ).map(([id, label]) => (
              <Choice
                key={id}
                name="imageOptimize"
                checked={(options.imageOptimize ?? 'original') === id}
                label={t(label)}
                onPick={() => onChange({ imageOptimize: id as PdfImageOptimize })}
              />
            ))}
          </fieldset>
        </div>
      )
    }
    case 'stripAnnots': {
      const chosen = options.annotKinds ?? []
      const toggle = (kind: PdfToolAnnotKind, on: boolean) =>
        onChange({
          annotKinds: PDF_TOOL_ANNOT_KINDS.filter((k) => (k === kind ? on : chosen.includes(k))),
        })
      return (
        <div className="pt-fields">
          <fieldset className="pt-field pt-choices">
            <legend className="pt-field-label">{t('optAnnotKinds')}</legend>
            {PDF_TOOL_ANNOT_KINDS.map((kind) => (
              <label className="pt-check" key={kind}>
                <input
                  type="checkbox"
                  checked={chosen.includes(kind)}
                  onChange={(e) => toggle(kind, e.target.checked)}
                />
                {t(ANNOT_KIND_TEXT[kind])}
              </label>
            ))}
          </fieldset>
          {!isBatch && (
            <label className="pt-field">
              <span className="pt-field-label">{t('optCleanPages')}</span>
              <input
                type="text"
                className="pt-input"
                value={options.applyPages ?? ''}
                placeholder={`1-${pages}`}
                onChange={(e) => onChange({ applyPages: e.target.value })}
              />
            </label>
          )}
          <p className="pt-hint">{t('noteStripAnnots')}</p>
        </div>
      )
    }
    case 'overlay':
      return (
        <div className="pt-fields">
          <fieldset className="pt-field pt-choices">
            <legend className="pt-field-label">{t('optLayer')}</legend>
            <Choice
              name="layer"
              checked={options.layer !== 'front'}
              label={t('optBehind')}
              onPick={() => onChange({ layer: 'behind' })}
            />
            <Choice
              name="layer"
              checked={options.layer === 'front'}
              label={t('optFront')}
              onPick={() => onChange({ layer: 'front' })}
            />
          </fieldset>
          {backgroundPages > 1 && (
            <label className="pt-field">
              <span className="pt-field-label">{t('optBackgroundPage')}</span>
              <input
                type="number"
                className="pt-input pt-input-short"
                min={1}
                max={backgroundPages}
                value={options.backgroundPage ?? 1}
                onChange={(e) =>
                  onChange({
                    backgroundPage: Math.min(
                      backgroundPages,
                      Math.max(1, Math.floor(Number(e.target.value) || 1)),
                    ),
                  })
                }
              />
            </label>
          )}
          {!isBatch && (
            <label className="pt-field">
              <span className="pt-field-label">{t('optApplyPages')}</span>
              <input
                type="text"
                className="pt-input"
                value={options.applyPages ?? ''}
                placeholder={`1-${pages}`}
                onChange={(e) => onChange({ applyPages: e.target.value })}
              />
            </label>
          )}
          <p className="pt-hint">{t('noteOverlay')}</p>
        </div>
      )
    case 'duplex':
      return (
        <div className="pt-fields">
          <label className="pt-field">
            <span className="pt-field-label">{t('optSheetPages')}</span>
            <select
              className="pt-input pt-input-short"
              value={options.sheetPages ?? 1}
              onChange={(e) => onChange({ sheetPages: Number(e.target.value) })}
            >
              {PDF_TOOL_SHEET_PAGES.map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? t('optNoNup') : n}
                </option>
              ))}
            </select>
          </label>
          <p className="pt-hint">{t('noteDuplex')}</p>
        </div>
      )
    case 'toText':
      return <p className="pt-hint">{t('noteToText')}</p>
    case 'encrypt':
      return <EncryptOptions t={t} options={options} onChange={onChange} />
    case 'decrypt':
      return (
        <div className="pt-fields">
          <label className="pt-field">
            <span className="pt-field-label">{t('optCurrentPassword')}</span>
            <input
              type="password"
              className="pt-input"
              autoComplete="off"
              spellCheck={false}
              value={options.password ?? ''}
              onChange={(e) => onChange({ password: e.target.value })}
            />
          </label>
          <p className="pt-hint">{t('noteDecrypt')}</p>
        </div>
      )
    case 'repair':
      return <p className="pt-hint">{t('noteRepair')}</p>
    default:
      return null
  }
}

/** encrypt: both passwords typed, the same twice, and the permission one different */
function encryptReady(o: PdfToolOptions): boolean {
  const password = o.password ?? ''
  if (!password || password !== o.passwordConfirm || passwordTooLong(password)) return false
  if (!o.restrict) return true
  const permission = o.permissionPassword ?? ''
  return !!permission && permission !== password && !passwordTooLong(permission)
}

function EncryptOptions({
  t,
  options,
  onChange,
}: Pick<OptionsProps, 't' | 'options' | 'onChange'>) {
  const password = options.password ?? ''
  const confirm = options.passwordConfirm ?? ''
  const permission = options.restrict ? (options.permissionPassword ?? '') : ''
  const problem: PdfToolsStringKey | null =
    passwordTooLong(password) || passwordTooLong(permission)
      ? 'errPasswordLong'
      : confirm && confirm !== password
        ? 'passwordMismatch'
        : permission && permission === password
          ? 'errPasswordSame'
          : null
  const field = (label: PdfToolsStringKey, value: string, patch: (v: string) => PdfToolOptions) => (
    <label className="pt-field">
      <span className="pt-field-label">{t(label)}</span>
      <input
        type="password"
        className="pt-input"
        autoComplete="new-password"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(patch(e.target.value))}
      />
    </label>
  )
  return (
    <div className="pt-fields">
      {field('optPassword', password, (v) => ({ password: v }))}
      {field('optPasswordConfirm', confirm, (v) => ({ passwordConfirm: v }))}
      <label className="pt-check">
        <input
          type="checkbox"
          checked={options.restrict === true}
          onChange={(e) => onChange({ restrict: e.target.checked })}
        />
        {t('optRestrict')}
      </label>
      {options.restrict && (
        <>
          {field('optPermissionPassword', permission, (v) => ({ permissionPassword: v }))}
          <p className="pt-hint">{t('noteRestrict')}</p>
        </>
      )}
      {problem && (
        <p className="pt-note pt-note-error" role="alert">
          {t(problem)}
        </p>
      )}
      <p className="pt-hint">{t('noteEncrypt')}</p>
    </div>
  )
}

interface BlankPagesReviewProps {
  t: (key: PdfToolsStringKey, params?: Params) => string
  blank: BlankState
  busy: boolean
  onFind(): void
  onCancel(): void
  onChoose(pages: number[]): void
}

function BlankPagesReview({ t, blank, busy, onFind, onCancel, onChoose }: BlankPagesReviewProps) {
  const { finding, found, chosen } = blank
  if (finding) {
    return (
      <div className="pt-actions pt-actions-start" role="status">
        <span className="pt-hint">
          {t('findingBlank', { done: finding.done, total: finding.total })}
        </span>
        <button type="button" className="pt-btn" onClick={onCancel}>
          {t('cancelFind')}
        </button>
      </div>
    )
  }
  if (!found) {
    return (
      <>
        <p className="pt-hint">{t('noteBlank')}</p>
        <div className="pt-actions pt-actions-start">
          <button type="button" className="pt-btn" onClick={onFind} disabled={busy}>
            {t('findBlank')}
          </button>
        </div>
      </>
    )
  }
  if (found.candidates.length === 0) {
    return (
      <p className="pt-note" role="status">
        {t('blankNone')}
      </p>
    )
  }
  const picked = new Set(chosen)
  const toggle = (page: number, on: boolean) =>
    onChoose(found.candidates.map((c) => c.page).filter((p) => (p === page ? on : picked.has(p))))
  return (
    <>
      <div className="pt-actions pt-actions-start">
        <span className="pt-hint">{t('blankFound', { n: found.candidates.length })}</span>
        <button
          type="button"
          className="pt-btn"
          onClick={() => onChoose(found.candidates.map((c) => c.page))}
        >
          {t('selectAll')}
        </button>
        <button type="button" className="pt-btn" onClick={() => onChoose([])}>
          {t('selectNone')}
        </button>
      </div>
      <ul className="pt-blank-grid">
        {found.candidates.map((c) => (
          <li key={c.page}>
            <label className="pt-blank">
              {c.thumb ? (
                <img className="pt-blank-thumb" src={c.thumb} alt="" />
              ) : (
                <span className="pt-blank-thumb pt-blank-nothumb" />
              )}
              <span className="pt-blank-text">
                <input
                  type="checkbox"
                  checked={picked.has(c.page)}
                  onChange={(e) => toggle(c.page, e.target.checked)}
                />
                {t('blankPageLabel', { n: c.page })}
              </span>
              <span className="pt-blank-reason">
                {t(c.reason === 'empty' ? 'blankEmpty' : 'blankNearlyWhite')}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </>
  )
}

function Choice(props: { name: string; checked: boolean; label: string; onPick(): void }) {
  return (
    <label className="pt-choice">
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onPick} />
      {props.label}
    </label>
  )
}

// ── personal information masking (piiMask) ────────────────────────────────

/** The nine kinds the settings offer. `custom` comes from the roster and
 *  `classNo` is its own switch, so neither is a checkbox here. */
const PII_KINDS: PdfPiiKind[] = [
  'rrn',
  'phone',
  'email',
  'card',
  'account',
  'bizno',
  'name',
  'address',
  'other_id',
]

/** Row labels. Roster names arrive as `custom` and read as names. */
const PII_KIND_TEXT: Record<PdfPiiKind, PdfToolsStringKey> = {
  rrn: 'piiKindRrn',
  phone: 'piiKindPhone',
  email: 'piiKindEmail',
  card: 'piiKindCard',
  account: 'piiKindAccount',
  bizno: 'piiKindBizno',
  name: 'piiKindName',
  address: 'piiKindAddress',
  other_id: 'piiKindOtherId',
  custom: 'piiKindName',
  classNo: 'piiKindClassNo',
}

/** The engine's per-file cap is `MAX_REDACTION_REGIONS` in the PDF main code;
 *  the window cannot import that module, so the message carries the number. */
const PII_REGION_CAP = 500

/** A run's refusal mapped to the line the results show (one line per reason). */
const PII_REASON_TEXT: Partial<
  Record<NonNullable<PdfPiiRunFileOutcome['reason']>, PdfToolsStringKey>
> = {
  missing: 'errMissing',
  'unsaved-target': 'errUnsavedTarget',
  'same-as-source': 'errSameAsSource',
  failed: 'errFailed',
}

export function piiReasonText(
  t: (key: PdfToolsStringKey, params?: Params) => string,
  file: PdfPiiRunFileOutcome,
): string {
  switch (file.reason) {
    case 'form':
      return t('piiFileFailed', { name: file.name, reason: t('piiErrHasForm') })
    case 'encrypted':
      return t('piiErrEncrypted', { name: file.name })
    case 'moved':
      return t('piiErrMoved', { name: file.name })
    case 'region-cap':
      return t('piiFileFailed', {
        name: file.name,
        reason: t('piiErrRegionCap', { n: file.total ?? 0, max: PII_REGION_CAP }),
      })
    case 'blocked':
      return t('piiFileFailed', { name: file.name, reason: t('piiErrBlocked') })
    case 'residual':
      return t('piiFileFailed', { name: file.name, reason: t('piiErrVerify') })
    case 'unreadable':
      return t('rejectUnreadable', { name: file.name })
    default:
      return t('piiFileFailed', {
        name: file.name,
        reason: t((file.reason && PII_REASON_TEXT[file.reason]) ?? 'errFailed'),
      })
  }
}

/**
 * A rectangle dragged on the picture of a page, as fractions of the turned page
 * from its top-left, turned into PDF points for `piiAddRegion`: bottom-left
 * origin, unrotated page space.
 *
 * `widthPt`/`heightPt` are the sizes `renderThumbs` reports, which PDFium has
 * already turned for `/Rotate`. The four branches are the display-to-page map
 * that `pdf-sign.ts` (`placeBox`) uses for the same job — how a corner of the
 * page as drawn lands in the unrotated page — with the fractions converted from
 * "from the top" to "from the bottom". 90/270 exchange the axes; 180 mirrors
 * both. They stay as four branches because they are a measured map, not a shape
 * to simplify.
 */
export function piiRectToPage(
  page: { widthPt: number; heightPt: number; rotation: number },
  rect: { left: number; top: number; right: number; bottom: number },
): { x0: number; y0: number; x1: number; y1: number } {
  const w = page.widthPt
  const h = page.heightPt
  const turn = (((Math.round(page.rotation / 90) * 90) % 360) + 360) % 360
  const u0 = rect.left * w
  const u1 = rect.right * w
  const d0 = rect.top * h
  const d1 = rect.bottom * h
  const turned = turn === 90 || turn === 270
  const pageW = turned ? h : w
  const pageH = turned ? w : h
  const out =
    turn === 90
      ? { x0: d0, y0: u0, x1: d1, y1: u1 }
      : turn === 180
        ? { x0: w - u1, y0: d0, x1: w - u0, y1: d1 }
        : turn === 270
          ? { x0: h - d1, y0: w - u1, x1: h - d0, y1: w - u0 }
          : { x0: u0, y0: h - d1, x1: u1, y1: h - d0 }
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max)
  return {
    x0: clamp(Math.min(out.x0, out.x1), pageW),
    y0: clamp(Math.min(out.y0, out.y1), pageH),
    x1: clamp(Math.max(out.x0, out.x1), pageW),
    y1: clamp(Math.max(out.y0, out.y1), pageH),
  }
}

interface PiiUiSettings {
  kinds: PdfPiiKind[]
  strict: boolean
  names: string
  classNo: boolean
}

const DEFAULT_PII_SETTINGS: PiiUiSettings = {
  kinds: [...PII_KINDS],
  strict: false,
  names: '',
  classNo: false,
}

const piiNames = (text: string) => [
  ...new Set(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  ),
]

const piiAllRows = (state: PdfPiiState): PdfPiiCandidateRow[] =>
  state.files.flatMap((file) => file.candidates)

/** A rectangle the person drew, in fractions of the page as shown, with the row it made. */
interface DrawnRegion {
  rowId: string
  fileId: string
  page: number
  left: number
  top: number
  right: number
  bottom: number
}

interface PiiProgress {
  fileDone: number
  fileTotal: number
  done: number
  total: number
}

/**
 * The review screen of the sixth security card. It owns the find settings, the
 * file list, one file's table, the hand-drawn region and the two outputs; the
 * window's main process keeps every value, rectangle and page text (spec C7).
 */
function PiiPanel({
  api,
  t,
}: {
  api: PdfToolsWindowApi
  t: (key: PdfToolsStringKey, params?: Params) => string
}) {
  const [settings, setSettings] = useState<PiiUiSettings>(DEFAULT_PII_SETTINGS)
  const [piiInputs, setPiiInputs] = useState<PdfToolInput[]>([])
  const [state, setState] = useState<PdfPiiState | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [openFile, setOpenFile] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [finding, setFinding] = useState<PiiProgress | null>(null)
  const [running, setRunning] = useState<PiiProgress | null>(null)
  const [startOver, setStartOver] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const [rejected, setRejected] = useState<string[]>([])
  const [outPdf, setOutPdf] = useState(true)
  const [outText, setOutText] = useState(true)
  const [results, setResults] = useState<PdfPiiRunFileOutcome[] | null>(null)
  const [runPicked, setRunPicked] = useState<Record<string, number>>({})
  const [mapping, setMapping] = useState<'idle' | 'warn' | 'saved' | 'failed'>('idle')
  const [unmaskText, setUnmaskText] = useState('')
  const [unmaskOut, setUnmaskOut] = useState<{ text: string; unknown: number } | null>(null)
  const [regionMode, setRegionMode] = useState(false)
  const [regionPage, setRegionPage] = useState(1)
  const [pageThumb, setPageThumb] = useState<PdfRenderThumbsResultOk['thumbs'][number] | null>(null)
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [drawn, setDrawn] = useState<DrawnRegion[]>([])
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const canvas = useRef<HTMLDivElement | null>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)

  const busy = finding !== null || running !== null
  const openFileRow = state?.files.find((file) => file.fileId === openFile) ?? null
  const openInputId = openFileRow?.inputId ?? null
  const openPageCount = openFileRow?.pageCount ?? 0
  const openIsFound = openFileRow?.status === 'found'
  const allRows = state ? piiAllRows(state) : []
  // Names without a surname come last, so the sure hits are not scattered among them.
  const openRows = [...(openFileRow?.candidates ?? [])].sort(
    (a, b) => Number(a.givenName === true) - Number(b.givenName === true),
  )
  const unpickedDoubts = (rows: PdfPiiCandidateRow[]) =>
    rows.filter((row) => row.doubtful === true && !picked.has(row.id)).length
  const openDoubts = unpickedDoubts(openRows)
  const allDoubts = unpickedDoubts(allRows)
  const pickedCount = allRows.filter((row) => picked.has(row.id)).length
  const openAllPicked = openRows.length > 0 && openRows.every((row) => picked.has(row.id))
  const findingInputId =
    finding && finding.fileDone > 0 ? (piiInputs[finding.fileDone - 1]?.id ?? null) : null

  const adopt = (next: PdfPiiState) => {
    // A row that is already on screen keeps the person's own tick; only rows
    // that arrive with this state take the session default. Otherwise adding a
    // file or drawing a region would re-tick everything they had turned off.
    const before = new Set(state ? piiAllRows(state).map((row) => row.id) : [])
    setState(next)
    const rows = new Set(piiAllRows(next).map((row) => row.id))
    setDrawn((prev) => prev.filter((region) => rows.has(region.rowId)))
    setPicked(
      new Set(
        piiAllRows(next)
          .filter((row) => (before.has(row.id) ? picked.has(row.id) : row.picked))
          .map((row) => row.id),
      ),
    )
    setRevealed({})
  }

  const runFind = async (ids: string[], over: boolean) => {
    setNotice(null)
    setFinding({ fileDone: 0, fileTotal: ids.length, done: 0, total: 0 })
    const stop = api.onProgress((done, total, detail) =>
      setFinding({
        fileDone: detail?.fileDone !== undefined ? detail.fileDone + 1 : 0,
        fileTotal: detail?.fileTotal ?? ids.length,
        done,
        total,
      }),
    )
    try {
      const res = await api.piiFind({
        inputIds: ids,
        kinds: settings.kinds,
        strict: settings.strict,
        names: piiNames(settings.names),
        classNo: settings.classNo,
        ...(over ? { startOver: true } : {}),
      })
      if (res.ok) {
        adopt(res.state)
        const first =
          res.state.files.find((file) => file.status === 'found' && file.candidates.length > 0) ??
          res.state.files[0]
        setOpenFile(first?.fileId ?? null)
        setResults(null)
        setMapping('idle')
        setStartOver(false)
      } else if ('canceled' in res) {
        // stopped: what was already on screen stays as it was
      } else {
        setNotice(t(ERROR_TEXT[res.error]))
      }
    } finally {
      stop()
      setFinding(null)
    }
  }

  const findAll = async () => {
    let ids = piiInputs.map((input) => input.id)
    if (ids.length === 0) {
      const res = await api.pickInputs(PII_MASK_MANY_FILES, 'pdf')
      setRejected(res.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
      if (res.inputs.length === 0) return
      setPiiInputs(res.inputs)
      ids = res.inputs.map((input) => input.id)
    }
    await runFind(ids, startOver)
  }

  /** Files picked in the dialog or dropped on the screen join the same list. */
  const adoptInputs = async (res: PdfPickResult) => {
    setRejected(res.rejected.map((r) => t(REJECT_TEXT[r.problem], { name: r.name })))
    const fresh = res.inputs.filter((input) => !piiInputs.some((old) => old.id === input.id))
    if (fresh.length === 0) return
    if (!PII_MASK_MANY_FILES) {
      // nothing has been found yet, so another choice takes the place of the first
      if (piiInputs.length > 0) void api.releaseInputs(piiInputs.map((input) => input.id))
      setPiiInputs(fresh)
      return
    }
    setPiiInputs((prev) => [...prev, ...fresh])
    // once a session is open, the new files are found straight away with the
    // settings on screen; before that [찾기] starts the whole first pass
    if (state)
      await runFind(
        fresh.map((input) => input.id),
        false,
      )
  }

  const addFiles = async () => {
    setNotice(null)
    await adoptInputs(await api.pickInputs(PII_MASK_MANY_FILES, 'pdf'))
  }

  const addDropped = async (files: File[]) => {
    if (files.length === 0) return
    setNotice(null)
    if (!PII_MASK_MANY_FILES && (state || files.length > 1)) {
      // which one was meant is not guessed, and an open review is not thrown away
      setRejected([])
      setNotice(t(state ? 'piiOneFileOpen' : 'piiOneFile'))
      return
    }
    await adoptInputs(await api.dropInputs(files, 'pdf', 'pdf'))
  }

  const newJob = () => {
    const ids = piiInputs.map((input) => input.id)
    if (ids.length > 0) void api.releaseInputs(ids)
    setPiiInputs([])
    setState(null)
    setPicked(new Set())
    setOpenFile(null)
    setRevealed({})
    setResults(null)
    setRunPicked({})
    setMapping('idle')
    setNotice(null)
    setRejected([])
    setRegionMode(false)
    setPageThumb(null)
    setDrawn([])
    setUnmaskOut(null)
    setUnmaskText('')
    setStartOver(true)
    setOutPdf(true)
    setOutText(true)
  }

  const toggleKind = (kind: PdfPiiKind, on: boolean) =>
    setSettings((prev) => ({
      ...prev,
      kinds: on ? [...prev.kinds, kind] : prev.kinds.filter((k) => k !== kind),
    }))

  const importRoster = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const names = piiNames(
        text
          .split(/\r?\n/)
          .map((line) => line.split(',')[0] ?? '')
          .join('\n'),
      )
      if (names.length > 0)
        setSettings((prev) => ({
          ...prev,
          names: [...new Set([...piiNames(prev.names), ...names])].join('\n'),
        }))
    } catch {
      // an unreadable roster leaves the box as it was
    }
  }

  const setRows = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  const toggleThisValue = (row: PdfPiiCandidateRow, on: boolean) =>
    setRows(
      allRows.filter((other) => other.group === row.group).map((other) => other.id),
      on,
    )

  const selectEveryFile = (on: boolean) => {
    if (on && !window.confirm(t('piiSelectAllFilesConfirm'))) return
    setRows(
      allRows.map((row) => row.id),
      on,
    )
  }

  const reveal = async (row: PdfPiiCandidateRow) => {
    if (revealed[row.id] !== undefined) {
      setRevealed((prev) => {
        const next = { ...prev }
        delete next[row.id]
        return next
      })
      return
    }
    const res = await api.piiReveal([row.id])
    if (res.ok) {
      const hit = res.values.find((value) => value.id === row.id)
      if (hit) setRevealed((prev) => ({ ...prev, [row.id]: hit.value }))
    }
  }

  useEffect(() => {
    setRegionPage(1)
    setDrag(null)
  }, [openFile])

  useEffect(() => {
    if (!regionMode || !openIsFound || !openInputId) {
      setPageThumb(null)
      return
    }
    let live = true
    const page = Math.min(Math.max(regionPage, 1), Math.max(openPageCount, 1))
    setPageThumb(null)
    void api.renderThumbs(openInputId, page, page, true).then((res) => {
      if (live && res.ok && res.thumbs[0]) setPageThumb(res.thumbs[0])
    })
    return () => {
      live = false
      void api.cancelThumbs()
    }
  }, [api, regionMode, openIsFound, openInputId, openPageCount, regionPage])

  const pointIn = (e: { clientX: number; clientY: number }) => {
    const box = canvas.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return null
    return {
      x: Math.min(Math.max(e.clientX - box.left, 0), box.width),
      y: Math.min(Math.max(e.clientY - box.top, 0), box.height),
    }
  }

  const addRegion = async (start: { x: number; y: number }, end: { x: number; y: number }) => {
    const box = canvas.current?.getBoundingClientRect()
    if (!box || !pageThumb || !openFileRow) return
    const left = Math.min(start.x, end.x) / box.width
    const right = Math.max(start.x, end.x) / box.width
    const top = Math.min(start.y, end.y) / box.height
    const bottom = Math.max(start.y, end.y) / box.height
    if (right - left < 0.01 || bottom - top < 0.01) return
    const known = new Set(allRows.map((row) => row.id))
    const fileId = openFileRow.fileId
    const page = regionPage
    const res = await api.piiAddRegion({
      fileId,
      page,
      rect: piiRectToPage(pageThumb, { left, top, right, bottom }),
    })
    if (res.ok) {
      const added = piiAllRows(res.state)
        .filter((row) => row.picked && !known.has(row.id))
        .map((row) => row.id)
      setState(res.state)
      setPicked((prev) => new Set([...prev, ...added]))
      setDrawn((prev) => [
        ...prev,
        ...added.slice(0, 1).map((rowId) => ({ rowId, fileId, page, left, top, right, bottom })),
      ])
      setRevealed({})
    } else {
      setNotice(res.error === 'overlap' ? t('piiErrOverlap') : t(ERROR_TEXT[res.error]))
    }
  }

  const canRun = state !== null && pickedCount > 0 && (outPdf || outText) && !busy

  const run = async () => {
    if (!state || !canRun) return
    const inputIds = state.files
      .filter(
        (file) => file.status === 'found' && file.candidates.some((row) => picked.has(row.id)),
      )
      .map((file) => file.inputId)
    if (inputIds.length === 0) return
    // A drawn rectangle has no text to put in the text result: it exists only in the
    // redacted PDF. Saying so beats writing a TXT that looks like the work was done.
    const drawnOnly = state.files.some(
      (file) =>
        file.status === 'found' &&
        file.candidates.some((row) => picked.has(row.id) && row.rectOnly === true),
    )
    if (drawnOnly && !outPdf) {
      setNotice(t('piiRectOnlyNeedsPdf'))
      return
    }
    const snapshot: Record<string, number> = {}
    for (const file of state.files)
      snapshot[file.fileId] = file.candidates.filter(
        (row) => picked.has(row.id) && row.rectOnly !== true,
      ).length
    setNotice(null)
    setResults(null)
    setUnmaskOut(null)
    setRunning({ fileDone: 0, fileTotal: inputIds.length, done: 0, total: 0 })
    const stop = api.onProgress((done, total, detail) =>
      setRunning({
        fileDone: detail?.fileDone !== undefined ? detail.fileDone + 1 : 0,
        fileTotal: detail?.fileTotal ?? inputIds.length,
        done,
        total,
      }),
    )
    try {
      const res = await api.piiRun({
        inputIds,
        picked: [...picked],
        outputs: { pdf: outPdf, text: outText },
      })
      if (res.ok) {
        setResults(res.files)
        setRunPicked(snapshot)
        setMapping('idle')
        setRevealed({})
      } else if ('canceled' in res) {
        // stopped; a half-written file is left where the save dialog pointed
      } else {
        setNotice(t(ERROR_TEXT[res.error]))
      }
    } finally {
      stop()
      setRunning(null)
    }
  }

  const saveMapping = async () => {
    const res = await api.piiSaveMapping()
    if ('ok' in res && res.ok) setMapping('saved')
    else if ('canceled' in res) setMapping('idle')
    else if ('error' in res && res.error === 'no-mapping') setMapping('idle')
    else setMapping('failed')
  }

  const unmask = async () => {
    const text = unmaskText
    if (!text.trim()) return
    const res = await api.piiUnmask(text)
    if (res.ok) setUnmaskOut({ text: res.text, unknown: res.unknown })
    else setNotice(t('errFailed'))
  }

  const statusOf = (file: PdfPiiFileRow): { key: PdfToolsStringKey; cls: string } | null => {
    if (finding !== null && file.inputId === findingInputId)
      return { key: 'piiStatusFinding', cls: '' }
    if (file.status === 'rejected') return { key: 'piiStatusRejected', cls: 'is-warn' }
    if (file.status === 'failed') return { key: 'piiStatusFailed', cls: 'is-warn' }
    if (file.candidates.length > 0) return { key: 'piiStatusHasItems', cls: 'is-ok' }
    return null
  }

  const rejectedText = (file: PdfPiiFileRow) =>
    file.reason === 'form'
      ? t('piiErrHasForm')
      : file.reason === 'encrypted'
        ? t('piiErrEncrypted', { name: file.name })
        : file.reason === 'unreadable'
          ? t('rejectUnreadable', { name: file.name })
          : t('piiFileFailed', { name: file.name, reason: t('errFailed') })

  // What was drawn stays visible on the page for as long as its row is picked.
  const shownRegions = drawn.filter(
    (region) =>
      region.fileId === openFile && region.page === regionPage && picked.has(region.rowId),
  )
  // Right under its button: below the table it would sit after hundreds of rows.
  const regionPicker = regionMode ? (
    <div className="pt-pii-region">
      <label className="pt-fields">
        <span className="pt-field-label">{t('piiColumnPage')}</span>
        <select
          className="pt-input"
          value={regionPage}
          onChange={(e) => setRegionPage(Number(e.target.value))}
        >
          {Array.from({ length: Math.max(openPageCount, 1) }, (_, i) => i + 1).map((page) => (
            <option key={page} value={page}>
              {page}
            </option>
          ))}
        </select>
      </label>
      <div
        ref={canvas}
        className="pt-pii-canvas"
        onPointerDown={(e) => {
          if (!pageThumb) return
          const point = pointIn(e)
          if (!point) return
          dragStart.current = point
          setDrag({ x0: point.x, y0: point.y, x1: point.x, y1: point.y })
        }}
        onPointerMove={(e) => {
          if (!dragStart.current) return
          const point = pointIn(e)
          if (!point) return
          setDrag((prev) => (prev ? { ...prev, x1: point.x, y1: point.y } : prev))
        }}
        onPointerUp={(e) => {
          const start = dragStart.current
          dragStart.current = null
          setDrag(null)
          if (!start) return
          const point = pointIn(e)
          if (point) void addRegion(start, point)
        }}
        onPointerLeave={() => {
          dragStart.current = null
          setDrag(null)
        }}
      >
        {pageThumb ? (
          <img src={pageThumb.thumb} alt="" draggable={false} />
        ) : (
          <span className="pt-org-placeholder">{regionPage}</span>
        )}
        {shownRegions.map((region) => (
          <span
            key={region.rowId}
            className="pt-pii-drag pt-pii-drawn"
            style={{
              left: `${region.left * 100}%`,
              top: `${region.top * 100}%`,
              width: `${(region.right - region.left) * 100}%`,
              height: `${(region.bottom - region.top) * 100}%`,
            }}
          />
        ))}
        {drag && (
          <span
            className="pt-pii-drag"
            style={{
              left: Math.min(drag.x0, drag.x1),
              top: Math.min(drag.y0, drag.y1),
              width: Math.abs(drag.x1 - drag.x0),
              height: Math.abs(drag.y1 - drag.y0),
            }}
          />
        )}
      </div>
    </div>
  ) : null

  return (
    <div
      className={`pt-pii${dragOver ? ' is-drag-over' : ''}`}
      onDragOver={(e) => {
        if (!busy) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        if (busy) return
        const files = e.dataTransfer.files
        if (files && files.length > 0) void addDropped(Array.from(files))
      }}
    >
      <section className="pt-pii-settings">
        <h3 className="pt-field-label pt-subhead">{t('piiFindKinds')}</h3>
        <div className="pt-pii-kinds">
          {PII_KINDS.map((kind) => (
            <label className="pt-check" key={kind}>
              <input
                type="checkbox"
                checked={settings.kinds.includes(kind)}
                onChange={(e) => toggleKind(kind, e.target.checked)}
              />
              {t(PII_KIND_TEXT[kind])}
            </label>
          ))}
        </div>
        <div className="pt-pii-level">
          <span className="pt-field-label">{t('piiLevelLabel')}</span>
          <label className="pt-check">
            <input
              type="radio"
              name="pii-level"
              checked={!settings.strict}
              onChange={() => setSettings((prev) => ({ ...prev, strict: false }))}
            />
            {t('piiLevelStandard')}
          </label>
          <label className="pt-check">
            <input
              type="radio"
              name="pii-level"
              checked={settings.strict}
              onChange={() => setSettings((prev) => ({ ...prev, strict: true }))}
            />
            {t('piiLevelStrict')}
          </label>
          <label className="pt-check">
            <input
              type="checkbox"
              checked={settings.classNo}
              onChange={(e) => setSettings((prev) => ({ ...prev, classNo: e.target.checked }))}
            />
            {t('piiKindClassNo')}
          </label>
        </div>
        <label className="pt-field">
          <span className="pt-field-label">{t('piiRosterLabel')}</span>
          <textarea
            className="pt-input pt-pii-roster"
            rows={4}
            value={settings.names}
            placeholder={t('piiRosterHint')}
            onChange={(e) => setSettings((prev) => ({ ...prev, names: e.target.value }))}
          />
        </label>
        <div className="pt-actions pt-actions-start">
          <button type="button" className="pt-btn" onClick={() => fileInput.current?.click()}>
            {t('piiRosterImport')}
          </button>
          <input
            ref={fileInput}
            type="file"
            className="pt-pii-file"
            accept=".txt,.csv,text/plain,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              void importRoster(file)
            }}
          />
        </div>
        <p className="pt-hint">{t('piiLimitNote')}</p>
      </section>

      {notice && (
        <p className="pt-note pt-note-error" role="alert">
          {notice}
        </p>
      )}

      {rejected.map((line) => (
        <p className="pt-note pt-note-error" key={line} role="alert">
          {line}
        </p>
      ))}

      <section className="pt-pii-files">
        <div className="pt-actions pt-actions-start">
          {(PII_MASK_MANY_FILES || !state) && (
            <button
              type="button"
              className="pt-btn"
              disabled={busy}
              onClick={() => void addFiles()}
            >
              {state || piiInputs.length > 0
                ? t(PII_MASK_MANY_FILES ? 'piiAddMoreFiles' : 'replaceFile')
                : t('pickFiles')}
            </button>
          )}
          <button
            type="button"
            className="pt-btn pt-btn-primary"
            disabled={busy}
            onClick={() => void findAll()}
          >
            {t('piiFind')}
          </button>
          {state && (
            <button type="button" className="pt-btn" disabled={busy} onClick={newJob}>
              {t('piiNewJob')}
            </button>
          )}
        </div>

        {finding && (
          <div className="pt-actions pt-actions-start" role="status">
            <span className="pt-hint">
              {t(PII_MASK_MANY_FILES ? 'piiFinding' : 'findingBlank', {
                fileDone: finding.fileDone,
                fileTotal: finding.fileTotal,
                done: finding.done,
                total: finding.total,
              })}
            </span>
            <button type="button" className="pt-btn" onClick={() => void api.cancelFind()}>
              {t('piiCancelFind')}
            </button>
          </div>
        )}

        {state ? (
          <ul className="pt-pii-file-list">
            {state.files.map((file) => {
              const status = statusOf(file)
              return (
                <li key={file.fileId}>
                  <button
                    type="button"
                    className={`pt-pii-file-row${openFile === file.fileId ? ' is-open' : ''}`}
                    onClick={() => setOpenFile(file.fileId)}
                  >
                    <span className="pt-pii-file-name" title={file.name}>
                      {file.name}
                    </span>
                    <span className="pt-pii-file-meta">
                      {file.pageCount > 0 ? t('piiFilePages', { n: file.pageCount }) : ''}
                    </span>
                    <span className="pt-pii-file-meta">
                      {t('piiFileCandidates', { n: file.candidates.length })}
                    </span>
                    {status ? (
                      <span className={`pt-pii-status ${status.cls}`}>{t(status.key)}</span>
                    ) : (
                      <span />
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          piiInputs.length > 0 && (
            <ul className="pt-pii-file-list">
              {piiInputs.map((input) => (
                <li key={input.id}>
                  <div className="pt-pii-file-row">
                    <span className="pt-pii-file-name">{input.name}</span>
                    <span className="pt-pii-file-meta">
                      {t('piiFilePages', { n: input.pages })}
                    </span>
                    <span className="pt-pii-file-meta" />
                    {finding && input.id === findingInputId ? (
                      <span className="pt-pii-status">{t('piiStatusFinding')}</span>
                    ) : (
                      <span />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        )}
      </section>

      {openFileRow && openFileRow.status === 'rejected' && (
        <p className="pt-note pt-note-warn" role="status">
          {rejectedText(openFileRow)}
        </p>
      )}
      {openFileRow && openFileRow.status === 'failed' && (
        <p className="pt-note pt-note-error" role="status">
          {rejectedText(openFileRow)}
        </p>
      )}

      {openFileRow && openIsFound && (
        <>
          <p className="pt-hint">
            {t('piiFoundSummary', {
              count: openRows.length,
              pages: new Set(openRows.map((row) => row.page)).size,
            })}
          </p>
          {openFileRow.noTextPages.map((page) => (
            <p className="pt-hint" key={page}>
              {t('piiPageNoText', { n: page + 1 })}
            </p>
          ))}
          {openRows.length === 0 ? (
            <>
              <p className="pt-note" role="status">
                {t('piiNoCandidates')}
              </p>
              <div className="pt-actions pt-actions-start">
                <button
                  type="button"
                  className="pt-btn pt-btn-sm"
                  aria-expanded={regionMode}
                  onClick={() => setRegionMode((prev) => !prev)}
                >
                  {t('piiAddRegion')}
                </button>
              </div>
              {regionPicker}
            </>
          ) : (
            <>
              <div className="pt-actions pt-actions-start">
                <button
                  type="button"
                  className="pt-btn pt-btn-sm"
                  onClick={() =>
                    setRows(
                      openRows.map((row) => row.id),
                      true,
                    )
                  }
                >
                  {t('piiSelectFileAll')}
                </button>
                <button
                  type="button"
                  className="pt-btn pt-btn-sm"
                  onClick={() =>
                    setRows(
                      openRows.map((row) => row.id),
                      false,
                    )
                  }
                >
                  {t('piiSelectFileNone')}
                </button>
                {PII_MASK_MANY_FILES && (
                  <>
                    <button
                      type="button"
                      className="pt-btn pt-btn-sm"
                      onClick={() => selectEveryFile(true)}
                    >
                      {t('piiSelectAllFiles')}
                    </button>
                    <button
                      type="button"
                      className="pt-btn pt-btn-sm"
                      onClick={() => selectEveryFile(false)}
                    >
                      {t('piiSelectNoneFiles')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="pt-btn pt-btn-sm"
                  aria-expanded={regionMode}
                  onClick={() => setRegionMode((prev) => !prev)}
                >
                  {t('piiAddRegion')}
                </button>
              </div>
              <p className="pt-hint">{t('piiReviewHint')}</p>
              {regionPicker}
              {openDoubts > 0 && (
                <p className="pt-note" role="status">
                  {t('piiDoubtfulNote', { n: openDoubts })}
                </p>
              )}
              <table className="pt-pii-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        checked={openAllPicked}
                        aria-label={t('piiSelectFileAll')}
                        onChange={(e) =>
                          setRows(
                            openRows.map((row) => row.id),
                            e.target.checked,
                          )
                        }
                      />
                    </th>
                    <th>{t('piiColumnPage')}</th>
                    <th>{t('piiColumnKind')}</th>
                    <th>{t('piiColumnValue')}</th>
                    <th>{t('piiColumnNote')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {openRows.map((row) => (
                    <tr key={row.id} className={row.weak ? 'is-weak' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={picked.has(row.id)}
                          aria-label={`${t('piiColumnValue')} ${row.page}`}
                          onChange={(e) => setRows([row.id], e.target.checked)}
                        />
                      </td>
                      <td className="pt-pii-num">{row.page}</td>
                      <td>{t(row.direct === true ? 'piiKindDirect' : PII_KIND_TEXT[row.kind])}</td>
                      <td className="pt-pii-value">
                        {row.rectOnly === true
                          ? t('piiShownRectOnly')
                          : (revealed[row.id] ?? row.shown)}
                        {(row.givenName === true || row.doubtful === true) && (
                          <span className="pt-pii-context">{row.context.trim()}</span>
                        )}
                      </td>
                      <td>
                        <span className="pt-pii-note">
                          {row.weak && (
                            <span className="pt-badge pt-badge-warn">{t('piiNeedCheck')}</span>
                          )}
                          {row.givenName === true && (
                            <span className="pt-badge">{t('piiGivenName')}</span>
                          )}
                          {row.occurrences > 1 && (
                            <span className="pt-badge">
                              {t('piiOccurrences', { n: row.occurrences })}
                            </span>
                          )}
                        </span>
                      </td>
                      <td>
                        <span className="pt-pii-row-actions">
                          {row.rectOnly !== true && (
                            <>
                              <button
                                type="button"
                                className="pt-btn pt-btn-sm"
                                onClick={() => void reveal(row)}
                              >
                                {t('piiShowValue')}
                              </button>
                              <button
                                type="button"
                                className="pt-btn pt-btn-sm"
                                onClick={() => toggleThisValue(row, !picked.has(row.id))}
                              >
                                {t('piiPickAllThisValue')}
                              </button>
                            </>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}

      {state && (
        <section className="pt-pii-run">
          <label className="pt-check">
            <input type="checkbox" checked={outPdf} onChange={(e) => setOutPdf(e.target.checked)} />
            {t('piiOutRedacted')}
          </label>
          <p className="pt-hint">{t('piiOutRedactedDesc')}</p>
          <label className="pt-check">
            <input
              type="checkbox"
              checked={outText}
              onChange={(e) => setOutText(e.target.checked)}
            />
            {t('piiOutPseudonym')}
          </label>
          <p className="pt-hint">{t('piiOutPseudonymDesc')}</p>
          {allDoubts > 0 && (
            <p className="pt-note" role="status">
              {t('piiDoubtfulNote', { n: allDoubts })}
            </p>
          )}
          <div className="pt-actions pt-actions-start">
            <button
              type="button"
              className="pt-btn pt-btn-primary"
              disabled={!canRun}
              onClick={() => void run()}
            >
              {t('piiRun')}
            </button>
            {running && (
              <button type="button" className="pt-btn" onClick={() => void api.cancelRun()}>
                {t('piiCancelRun')}
              </button>
            )}
          </div>
          {running && (
            <div role="status">
              <span className="pt-hint">
                {t(PII_MASK_MANY_FILES ? 'piiRunProgress' : 'workingProgress', {
                  fileDone: running.fileDone,
                  fileTotal: running.fileTotal,
                  done: running.done,
                  total: running.total,
                })}
              </span>
            </div>
          )}
        </section>
      )}

      {results && (
        <section className="pt-pii-results">
          {results.map((file) =>
            file.status === 'ok' ? (
              <div className="pt-note pt-note-done" key={file.fileId} role="status">
                <div className="pt-done-text">
                  <span>
                    {(() => {
                      const outs = file.outputs ?? []
                      const hasPdf = outs.some((out) => out.name.toLowerCase().endsWith('.pdf'))
                      const hasText = outs.some((out) => out.name.toLowerCase().endsWith('.txt'))
                      const key: PdfToolsStringKey =
                        hasPdf && hasText
                          ? 'piiResultLine'
                          : hasPdf
                            ? 'piiResultPdf'
                            : 'piiResultText'
                      return t(key, {
                        name: file.name,
                        redacted: file.counts?.redacted ?? 0,
                        pseudonym: runPicked[file.fileId] ?? 0,
                      })
                    })()}
                  </span>
                  {(file.outputs ?? []).map((out) => (
                    <span className="pt-pii-out" key={out.id}>
                      <span className="pt-done-sub">{out.name}</span>
                      <button
                        type="button"
                        className="pt-btn pt-btn-sm"
                        onClick={() => void api.openResult(out.id)}
                      >
                        {t('openResult')}
                      </button>
                      <button
                        type="button"
                        className="pt-btn pt-btn-sm"
                        onClick={() => void api.revealResult(out.id)}
                      >
                        {t('reveal')}
                      </button>
                    </span>
                  ))}
                  {(file.counts?.info ?? 0) +
                    (file.counts?.outlines ?? 0) +
                    (file.counts?.attachments ?? 0) >
                    0 && (
                    <span className="pt-done-sub">
                      {t('piiResidualRemoved', {
                        info: file.counts?.info ?? 0,
                        outlines: file.counts?.outlines ?? 0,
                        attachments: file.counts?.attachments ?? 0,
                      })}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="pt-note pt-note-error" key={file.fileId} role="alert">
                <div className="pt-done-text">
                  <span>{piiReasonText(t, file)}</span>
                  {file.page !== undefined && (
                    <span className="pt-done-sub">
                      {[`${t('piiColumnPage')} ${file.page}`, ...(file.values ?? [])].join(' · ')}
                    </span>
                  )}
                </div>
              </div>
            ),
          )}

          {mapping === 'idle' && (
            <div className="pt-actions pt-actions-start">
              <button type="button" className="pt-btn" onClick={() => setMapping('warn')}>
                {t('piiMappingSave')}
              </button>
            </div>
          )}
          {mapping === 'warn' && (
            <div className="pt-note pt-note-warn">
              <p>{t('piiMappingWarn')}</p>
              <div className="pt-actions pt-actions-start">
                <button type="button" className="pt-btn" onClick={() => void saveMapping()}>
                  {t('piiMappingSave')}
                </button>
                <button type="button" className="pt-btn" onClick={() => setMapping('idle')}>
                  {t('piiMappingDontSave')}
                </button>
              </div>
            </div>
          )}
          {mapping === 'saved' && <p className="pt-hint">{`${t('piiMappingSave')} ✓`}</p>}
          {mapping === 'failed' && (
            <p className="pt-note pt-note-error" role="alert">
              {t('errFailed')}
            </p>
          )}

          <details className="pt-pii-unmask">
            <summary>{t('piiUnmaskTitle')}</summary>
            <p className="pt-hint">{t('piiUnmaskHint')}</p>
            <textarea
              className="pt-input pt-pii-roster"
              rows={4}
              value={unmaskText}
              onChange={(e) => setUnmaskText(e.target.value)}
            />
            <div className="pt-actions pt-actions-start">
              <button
                type="button"
                className="pt-btn"
                disabled={!unmaskText.trim()}
                onClick={() => void unmask()}
              >
                {t('piiUnmaskTitle')}
              </button>
            </div>
            {unmaskOut && (
              <>
                <pre className="pt-pii-unmask-out">{unmaskOut.text}</pre>
                {unmaskOut.unknown > 0 && (
                  <p className="pt-hint">{t('piiUnknownCount', { n: unmaskOut.unknown })}</p>
                )}
              </>
            )}
          </details>
        </section>
      )}
    </div>
  )
}
