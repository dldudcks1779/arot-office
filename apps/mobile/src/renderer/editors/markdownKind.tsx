import { Button, iconPx } from '../ds'
import { IconFileText } from '../components/MobileIcons'
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { ConversionReport } from '@genoffice/odt-engine'
import { WEB_EXPORT_MIME, saveNewFile } from '@genoffice/mobile-bridge/html'
import {
  base64ToBytes,
  createMobileMarkdownApi,
  createMobileMarkdownSkill,
  hiddenSpanAt,
  hideSelection,
  nextHiddenLabel,
  unhideSpan,
  type HideRefusal,
  type MobileMarkdownApi,
  type MobileMarkdownOpenedDocument,
  type MobileTextChunkSource,
  scanHiddenSpans,
} from '@genoffice/mobile-bridge/markdown'
import { isMobileCommandError, type MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import {
  BUNDLED_DOCUMENT_FONT_NAMES,
  documentFontChoices,
  fontChoiceStrings,
} from '../assets/fonts/fontChoices'
import { Sheet } from '../components/Sheet'
import { IconReaderSettings } from '../components/icons/readers'
import { FontChoices } from '../ds/FontChoices'
import { translateMobile } from '../i18n'
import type { MobileStringKey } from '../i18n/strings'
import {
  EditorShell,
  type EditorFormatGroup,
  type EditorQuickActionItem,
} from '../shell/EditorShell'
import type {
  EditorAiUndo,
  EditorDocument,
  EditorHost,
  EditorKind,
  EditorWorkspaceProps,
} from './editorKind'
import { ChunkedTextViewer } from './ChunkedTextViewer'
import {
  MarkdownMobileEditor,
  type MarkdownMobileEditorHandle,
  type MarkdownQuickAction,
} from './MarkdownMobileEditor'
import { LARGE_MARKDOWN_PREVIEW_CHARS } from './markdownLimits'
import { MarkdownFindSheet } from './markdownFindSheet'
import { clearFindHighlights, findInRenderedText, paintFindHighlights } from './markdownFind'
import { MarkdownHideSheet } from './markdownHideSheet'
import { OdtConfirmSheet } from './markdownOdtConfirmSheet'
import { IconWebFind, IconWebHide, IconWebUnhide } from '../components/icons/web'
import { createAiTextEdits } from './shared/aiTextEdits'
import { selectedTextIn } from './shared/selectedText'

const DISPLAY_FONT_KEY = 'ieum.mobile.markdownTextDisplayFont'

function readDisplayFont(): string {
  try {
    const stored = window.localStorage.getItem(DISPLAY_FONT_KEY)
    return BUNDLED_DOCUMENT_FONT_NAMES.find((name) => name === stored) ?? ''
  } catch {
    return ''
  }
}

/** Values of one open document that outlive its Workspace (unmounted on the settings screen). */
interface MarkdownKeptState {
  readonly markdownText: string
  readonly zoomScale: number
  /** The ODT conversion report waiting for [Save] or [Cancel]; null when nothing is asked. */
  readonly odtReport: ConversionReport | null
}

/** The formats a Markdown document exports to, each written as a new file (spec 3.2). */
type MarkdownExportFormat = 'hwpx' | 'docx' | 'odt'

const EXPORT_TEXT: Record<
  MarkdownExportFormat,
  { readonly working: MobileStringKey; readonly failed: MobileStringKey }
> = {
  hwpx: { working: 'markdownToHwpWorking', failed: 'markdownToHwpFailed' },
  docx: { working: 'webExportDocxWorking', failed: 'webExportDocxFailed' },
  odt: { working: 'webExportOdtWorking', failed: 'webExportOdtFailed' },
}

/** Why "hide from AI" did nothing, as told to the reader. */
const HIDE_REFUSAL_TEXT: Record<HideRefusal, MobileStringKey> = {
  empty: 'webHideNoSelection',
  multiline: 'webHideMultiLine',
  overlap: 'webHideOverlap',
  unreadable: 'webHideCannot',
}

interface ConvertedExport {
  readonly bytes: Uint8Array
  /** Something could not be carried over exactly. */
  readonly lossy: boolean
  /** ODT only: what changes or is left out, confirmed before anything is written. */
  readonly report?: ConversionReport
}

/** Converts on demand; the converters are a chunk loaded only here. */
async function convertMarkdown(
  format: MarkdownExportFormat,
  markdown: string,
): Promise<ConvertedExport> {
  const converters = await import('./markdownToHwp')
  if (format === 'docx') return { bytes: await converters.markdownToDocx(markdown), lossy: false }
  if (format === 'odt') {
    const { bytes, report } = await converters.markdownToOdt(markdown)
    return { bytes, lossy: report.length > 0, report }
  }
  const { bytes, lossCount } = await converters.markdownToHwpx(markdown)
  return { bytes, lossy: lossCount > 0 }
}

/** What became of the unsaved edits when the editor area failed. */
type CrashRecoveryOutcome = 'clean' | 'saved' | 'failed'

/** Name, message and stack of a render crash: never the document text or backend URI paths. */
function describeRenderError(error: unknown): string {
  if (isMobileCommandError(error)) {
    return `${error.name} (${error.code}/${error.messageKey})`
  }
  if (error instanceof Error) return error.stack ?? `${error.name}: ${error.message}`
  return `non-Error value thrown (${typeof error})`
}

/** Safe diagnostic summary for backend open/share errors (code/key/name only, never URI messages). */
function describeCommandError(error: unknown): string {
  if (isMobileCommandError(error)) {
    return `${error.name} (${error.code}/${error.messageKey})`
  }
  if (error instanceof Error) return error.name
  return `non-Error value thrown (${typeof error})`
}

/**
 * Catches what the editor area throws while rendering (on open and later, while editing) and
 * shows `fallback` instead of leaving the dark background with nothing on it.
 */
class MarkdownErrorBoundary extends Component<
  { readonly children: ReactNode; readonly fallback: () => ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override componentDidCatch(error: unknown): void {
    console.error('[mobile markdown] the editor area failed to render', describeRenderError(error))
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback() : this.props.children
  }
}

function createKeptState<T extends object>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: (): T => value,
    set(patch: Partial<T>): void {
      value = { ...value, ...patch }
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const markdownEditorKind: EditorKind = {
  id: 'markdown',
  formats: ['md', 'txt'],
  openExtensions: ['md', 'markdown', 'txt'],
  createFormats: ['md'],
  editable: true,
  hasAi: true,
  aiEditing: 'text',
  recoveryFormat: (format) => (format === 'txt' ? 'txt' : 'md'),
  async open({ session, client, isUntitled, recoveryBytesBase64, initialLocation }) {
    const markdownApi = createMobileMarkdownApi(client)
    // A recovery copy's own bytes decide its envelope (BOM, line ends), like a file's do.
    let opened: MobileMarkdownOpenedDocument
    try {
      if (recoveryBytesBase64) {
        const inline = markdownApi.openFromBytes(session, base64ToBytes(recoveryBytesBase64))
        opened = { kind: 'inline', ...inline }
      } else if (isUntitled) {
        opened = { kind: 'inline', text: '' }
      } else {
        opened = await markdownApi.openDocument(session)
      }
    } catch (error) {
      console.error(
        '[mobile markdown] failed to open document',
        {
          format: session.format,
          ephemeral: session.ephemeral,
          hasRecovery: Boolean(recoveryBytesBase64),
        },
        describeCommandError(error),
      )
      throw error
    }
    if (opened.kind === 'chunked') {
      return {
        noticeKey: 'webLargeTextChunkedNotice',
        start: (host) => startChunkedTextDocument(host, markdownApi, opened.source),
      }
    }
    // Not UTF-8: edited text would be saved garbled, so this document is view and share only.
    const readOnly = opened.utf8 === false
    const largePlainMd =
      session.format === 'md' && opened.text.length > LARGE_MARKDOWN_PREVIEW_CHARS
    return {
      noticeKey: readOnly ? 'webNotUtf8Notice' : largePlainMd ? 'webLargeTextChunkedNotice' : null,
      start: (host) =>
        startMarkdownDocument(host, markdownApi, session, opened.text, readOnly, initialLocation),
    }
  },
}

/**
 * Virtualized read-only session for large `.md`/`.txt` files (> 256 KiB). Reads byte ranges on
 * demand from Rust without loading the full file into WebView memory; sharing streams the
 * original file directly from disk.
 */
function startChunkedTextDocument(
  host: EditorHost,
  markdownApi: MobileMarkdownApi,
  source: MobileTextChunkSource,
): EditorDocument {
  const kept = createKeptState<{ readonly zoomScale: number }>({ zoomScale: 1 })

  function ChunkedErrorScreen({ frame, lang }: Pick<EditorWorkspaceProps, 'frame' | 'lang'>) {
    const t = (key: MobileStringKey) => translateMobile(lang, key)
    return (
      <div className="mobile-md-error" role="alert" data-testid="md-error-screen">
        <p className="mobile-md-error-title">{t('webEditorCrashed')}</p>
        <Button variant="primary" data-testid="md-error-back" onClick={() => frame.onBack()}>
          {t('webEditorCrashBack')}
        </Button>
      </div>
    )
  }

  function ChunkedWorkspace(props: EditorWorkspaceProps) {
    return (
      <MarkdownErrorBoundary
        fallback={() => <ChunkedErrorScreen frame={props.frame} lang={props.lang} />}
      >
        <ChunkedWorkspaceContent {...props} />
      </MarkdownErrorBoundary>
    )
  }

  function ChunkedWorkspaceContent({ frame, lang }: EditorWorkspaceProps) {
    const { zoomScale } = useSyncExternalStore(kept.subscribe, kept.get)
    const [fontOpen, setFontOpen] = useState(false)
    const [displayFont, setDisplayFont] = useState(readDisplayFont)
    const font = fontChoiceStrings(lang)
    const displayChoices = documentFontChoices(null)
    const displayFamily = displayChoices.find(
      (option) => option.value === displayFont,
    )?.previewFamily
    const pickDisplayFont = (value: string) => {
      setDisplayFont(value)
      setFontOpen(false)
      try {
        window.localStorage.setItem(DISPLAY_FONT_KEY, value)
      } catch {
        // The choice still applies on this screen when device storage is unavailable.
      }
    }
    const tNow = useCallback(
      (key: Parameters<typeof translateMobile>[1]) => translateMobile(lang, key),
      [lang],
    )

    return (
      <>
        <EditorShell
          {...frame}
          quickActions={[]}
          formatGroups={[]}
          moreItems={[
            {
              id: 'markdown-display-font',
              label: font.displayFont,
              icon: <IconReaderSettings size={iconPx('m')} />,
              onPress: () => setFontOpen(true),
            },
          ]}
          viewTools={[]}
          onFitToWidth={() => {
            kept.set({ zoomScale: 1 })
          }}
        >
          <ChunkedTextViewer
            source={source}
            zoomScale={zoomScale}
            displayFontFamily={displayFamily}
            onZoomChange={(next) => kept.set({ zoomScale: next })}
            emptyText={tNow('markdownEmptyDocument')}
            loadFailedText={tNow('webChunkLoadFailed')}
            retryLabel={tNow('webChunkRetry')}
          />
        </EditorShell>
        <Sheet
          open={fontOpen}
          title={font.displayFont}
          closeLabel={tNow('webFindClose')}
          onClose={() => setFontOpen(false)}
          testId="markdown-display-font-sheet"
        >
          <FontChoices
            label={font.displayFont}
            options={[{ value: '', label: font.defaultFont }, ...displayChoices]}
            value={displayFont}
            onChange={pickDisplayFont}
            testId="markdown-display-font-choices"
          />
        </Sheet>
      </>
    )
  }

  return {
    editable: false,
    aiAvailable: false,
    async share(doc) {
      try {
        await markdownApi.shareOriginalDocument(doc.session)
      } catch (err) {
        if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
        console.error('[mobile markdown] failed to share document', describeCommandError(err))
        host.showToast({ message: host.translate('webShareFailed'), tone: 'error' })
      }
    },
    Workspace: ChunkedWorkspace,
  }
}

function startMarkdownDocument(
  host: EditorHost,
  markdownApi: MobileMarkdownApi,
  openedSession: MobileDocSession,
  openedText: string,
  readOnly: boolean,
  initialLocation?: DocumentJumpTarget,
): EditorDocument {
  let pendingSearchJump = initialLocation?.kind === 'text' ? initialLocation : null
  const tNow = host.translate
  const showToast = host.showToast
  const setNoticeBanner = host.setNotice
  const refreshHomeData = host.refreshHome

  /** Whether this document last told App it has unsaved edits (App may also mark it on its own). */
  let dirtyKnown = false
  const markDirty = (dirty: boolean) => {
    dirtyKnown = dirty
    host.markDirty(dirty)
  }
  /** The recovery copy made after the editor area failed; once per failure. */
  let crashRecovery: Promise<CrashRecoveryOutcome> | null = null
  /**
   * Keeps unsaved edits as a recovery copy. The text comes from the app's last text state, not
   * from the editor, which may be broken after the error. Its result is checked, unlike the
   * timer's copy, so a failure is told rather than dropped.
   */
  const keepCrashRecovery = (dirty: boolean): Promise<CrashRecoveryOutcome> => {
    crashRecovery ??= dirty
      ? markdownApi.writeRecovery(currentSession, kept.get().markdownText).then(
          (result): CrashRecoveryOutcome => (result.ok ? 'saved' : 'failed'),
          (): CrashRecoveryOutcome => 'failed',
        )
      : Promise.resolve<CrashRecoveryOutcome>('clean')
    return crashRecovery
  }

  // The session of this document as App's active document has it; this object
  // lives only while the document is the active one.
  let currentSession = openedSession
  const updateSessionMetadata = (meta: {
    session: MobileDocSession
    dirty: boolean
    isUntitled: boolean
  }) => {
    currentSession = meta.session
    dirtyKnown = meta.dirty
    host.updateSession(meta)
  }

  const kept = createKeptState<MarkdownKeptState>({
    markdownText: openedText,
    zoomScale: 1,
    odtReport: null,
  })
  const setMarkdownText = (markdownText: string) => kept.set({ markdownText })
  const markdownEditorRef: { current: MarkdownMobileEditorHandle | null } = { current: null }
  /** The editor's text while it is mounted, else the last text it had (e.g. on the settings screen). */
  const readMarkdown = () => markdownEditorRef.current?.getMarkdown() ?? kept.get().markdownText

  /** Every change of the text: unsaved, and the recovery copy waits for the next pause. */
  const textChanged = () => {
    crashRecovery = null
    markDirty(true)
    host.contentChanged()
  }

  /** The file holds `text`; what was typed since is unsaved, and gets a recovery copy again. */
  const changedSince = (text: string): boolean => {
    const changed = readMarkdown() !== text
    if (changed) host.contentChanged()
    return changed
  }

  const saveDocumentInternal: NonNullable<EditorDocument['save']> = async (
    doc,
    forceSaveAs = false,
  ) => {
    const { session } = doc
    const currentText = readMarkdown()
    if (forceSaveAs || !session.writable || session.ephemeral) {
      try {
        const nextSession = await markdownApi.saveAsDocument(session, session.name, currentText)
        updateSessionMetadata({
          session: nextSession,
          dirty: changedSince(currentText),
          isUntitled: false,
        })
        showToast(tNow('savedNotice'))
        await refreshHomeData()
        return true
      } catch (err) {
        if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return false
        setNoticeBanner(tNow('readonlyShareNotice'))
        return false
      }
    }
    try {
      await markdownApi.saveDocument(session, currentText)
      markDirty(changedSince(currentText))
      showToast(tNow('savedNotice'))
      await refreshHomeData()
      return true
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'READ_ONLY_URI') {
        setNoticeBanner(tNow('readonlyShareNotice'))
        return saveDocumentInternal(doc, true)
      }
      return false
    }
  }

  /** The answer to the ODT confirm sheet that is open now. */
  let resolveOdtConfirm: ((save: boolean) => void) | null = null
  const confirmOdtReport = (report: ConversionReport) =>
    new Promise<boolean>((resolve) => {
      resolveOdtConfirm?.(false)
      resolveOdtConfirm = resolve
      kept.set({ odtReport: report })
    })
  const answerOdtConfirm = (save: boolean) => {
    const resolve = resolveOdtConfirm
    resolveOdtConfirm = null
    if (kept.get().odtReport !== null) kept.set({ odtReport: null })
    resolve?.(save)
  }

  /**
   * Markdown → Hangul, Word or ODT, written as a new file with the system save dialog.
   * The open document keeps its session, so saving and sharing it go on to the original file.
   */
  const exportMarkdown = async (format: MarkdownExportFormat) => {
    // the text on screen, unsaved edits included
    const text = readMarkdown()
    const { working, failed } = EXPORT_TEXT[format]
    showToast(tNow(working))
    let converted: ConvertedExport
    try {
      converted = await convertMarkdown(format, text)
    } catch {
      showToast({ message: tNow(failed), tone: 'error' })
      return
    }
    if (converted.report && converted.report.length > 0) {
      if (!(await confirmOdtReport(converted.report))) return
    }
    try {
      const suggestedName = `${currentSession.name.replace(/\.(md|markdown|txt)$/i, '')}.${format}`
      const { name } =
        format === 'hwpx'
          ? await markdownApi.saveConvertedHwpx(suggestedName, converted.bytes)
          : await saveNewFile(host.client, {
              suggestedName,
              mime: WEB_EXPORT_MIME[format],
              bytes: converted.bytes,
            })
      showToast(tNow(converted.lossy ? 'webExportSavedLoss' : 'webExportSaved', { name }))
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
      showToast({ message: tNow(failed), tone: 'error' })
    }
  }

  /** Shown in place of the editor area after it failed to render. */
  function MarkdownErrorScreen({ frame, lang }: Pick<EditorWorkspaceProps, 'frame' | 'lang'>) {
    const t = (key: MobileStringKey) => translateMobile(lang, key)
    // decided once, when the error is shown: nothing can be edited any more
    const [dirty] = useState(() => dirtyKnown || frame.saveState !== 'saved')
    const [outcome, setOutcome] = useState<CrashRecoveryOutcome | 'saving'>(
      dirty ? 'saving' : 'clean',
    )
    useEffect(() => {
      let live = true
      void keepCrashRecovery(dirty).then((next) => {
        if (live) setOutcome(next)
      })
      return () => {
        live = false
      }
    }, [dirty])
    const goBack = async () => {
      // A kept copy holds the edits: leave without the unsaved prompt (the copy is not
      // discarded on this path). Otherwise the usual prompt asks, so nothing is dropped silently.
      if ((await keepCrashRecovery(dirty)) === 'saved') markDirty(false)
      frame.onBack()
    }
    return (
      <div className="mobile-md-error" role="alert" data-testid="md-error-screen">
        <p className="mobile-md-error-title">{t('webEditorCrashed')}</p>
        {outcome === 'saving' && (
          <p className="mobile-md-error-detail">{t('webEditorCrashSavingRecovery')}</p>
        )}
        {outcome === 'saved' && (
          <p className="mobile-md-error-detail">{t('webEditorCrashRecoverySaved')}</p>
        )}
        {outcome === 'failed' && (
          <p className="mobile-md-error-detail" data-tone="error">
            {t('webEditorCrashRecoveryFailed')}
          </p>
        )}
        <Button
          variant="primary"
          data-testid="md-error-back"
          busy={outcome === 'saving'}
          busyLabel={t('webEditorCrashSavingRecovery')}
          onClick={() => void goBack()}
        >
          {t('webEditorCrashBack')}
        </Button>
      </div>
    )
  }

  function MarkdownWorkspace(props: EditorWorkspaceProps) {
    return (
      <MarkdownErrorBoundary
        fallback={() => <MarkdownErrorScreen frame={props.frame} lang={props.lang} />}
      >
        <MarkdownWorkspaceContent {...props} />
      </MarkdownErrorBoundary>
    )
  }

  function MarkdownWorkspaceContent({ frame, mode, canEdit, lang }: EditorWorkspaceProps) {
    const { markdownText, zoomScale, odtReport } = useSyncExternalStore(kept.subscribe, kept.get)
    const [findOpen, setFindOpen] = useState(false)
    const [fontOpen, setFontOpen] = useState(false)
    const [displayFont, setDisplayFont] = useState(readDisplayFont)
    const font = fontChoiceStrings(lang)
    const displayChoices = documentFontChoices(null)
    const displayFamily = displayChoices.find(
      (option) => option.value === displayFont,
    )?.previewFamily
    const pickDisplayFont = (value: string) => {
      setDisplayFont(value)
      setFontOpen(false)
      try {
        window.localStorage.setItem(DISPLAY_FONT_KEY, value)
      } catch {
        // The choice still applies on this screen when device storage is unavailable.
      }
    }
    const closeFind = useCallback(() => setFindOpen(false), [])
    const getEditor = useCallback(() => markdownEditorRef.current, [])

    useEffect(() => {
      const target = pendingSearchJump
      if (!target) return
      pendingSearchJump = null
      let previewWin: Window | null = null
      const raf = requestAnimationFrame(() => {
        const editor = markdownEditorRef.current
        if (!editor) return
        if (mode === 'edit') {
          const start = Math.max(0, Math.min(markdownText.length, target.charOffset))
          const end = Math.max(
            start,
            Math.min(markdownText.length, start + Math.max(1, target.charLength)),
          )
          editor.selectRange(start, end, { focus: false })
          return
        }
        const root = editor.getPreviewElement()
        const needle = target.query.trim()
        if (!root || !needle) return
        const ranges = findInRenderedText(root, needle)
        if (ranges.length === 0) return
        previewWin = root.ownerDocument.defaultView ?? window
        paintFindHighlights(previewWin, ranges, 0)
        ranges[0]?.startContainer.parentElement?.scrollIntoView?.({ block: 'center' })
      })
      return () => {
        cancelAnimationFrame(raf)
        if (previewWin) clearFindHighlights(previewWin)
      }
    }, [mode, markdownText])
    const activeFormat = frame.docFormat
    const tNow = useCallback(
      (key: Parameters<typeof translateMobile>[1]) => translateMobile(lang, key),
      [lang],
    )

    // ---- hide from AI (spec 4.4): only while editing with the AI turned on ----
    const hideAvailable = frame.aiEnabled && mode === 'edit' && canEdit
    const [selection, setSelection] = useState({ start: 0, end: 0 })
    const onSelectionChange = useCallback(
      (start: number, end: number) => {
        if (!hideAvailable) return
        setSelection((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
      },
      [hideAvailable],
    )
    const caretInHidden = useMemo(
      () => hideAvailable && hiddenSpanAt(markdownText, selection.start, selection.end) !== null,
      [hideAvailable, markdownText, selection],
    )
    /** The selection waiting for a name in the hide sheet. */
    const [hidePending, setHidePending] = useState<{
      readonly start: number
      readonly end: number
      readonly defaultLabel: string
    } | null>(null)
    /** Selects `[start, end)` once the editor shows `text` (a write re-renders the textarea first). */
    const selectAfterWrite = useRef<{ text: string; start: number; end: number } | null>(null)
    useEffect(() => {
      const pending = selectAfterWrite.current
      if (!pending || pending.text !== markdownText) return
      selectAfterWrite.current = null
      markdownEditorRef.current?.selectRange(pending.start, pending.end, { focus: true })
      onSelectionChange(pending.start, pending.end)
    }, [markdownText, onSelectionChange])
    const writeWithSelection = useCallback((text: string, start: number, end: number) => {
      selectAfterWrite.current = { text, start, end }
      // one undo step, like every other edit of the source
      markdownEditorRef.current?.setMarkdown(text)
    }, [])
    const refuseHide = useCallback(
      (reason: HideRefusal) =>
        showToast({ message: tNow(HIDE_REFUSAL_TEXT[reason]), tone: 'error' }),
      [tNow],
    )

    const pressHide = useCallback(() => {
      const sel = markdownEditorRef.current?.getSelection()
      if (!sel) return
      const text = readMarkdown()
      const span = hiddenSpanAt(text, sel.start, sel.end)
      if (span) {
        // the caret is in a hidden span: the entry is "unhide"
        const shown = unhideSpan(text, span)
        writeWithSelection(shown.source, shown.wordsStart, shown.wordsEnd)
        return
      }
      const defaultLabel = nextHiddenLabel(text, tNow('webHideLabelPrefix'))
      const check = hideSelection(text, sel.start, sel.end, defaultLabel)
      if (!check.ok) {
        refuseHide(check.reason)
        return
      }
      setHidePending({ start: sel.start, end: sel.end, defaultLabel })
    }, [refuseHide, tNow, writeWithSelection])

    const confirmHide = useCallback(
      (label: string) => {
        const pending = hidePending
        setHidePending(null)
        if (!pending) return
        const hidden = hideSelection(readMarkdown(), pending.start, pending.end, label)
        if (!hidden.ok) {
          refuseHide(hidden.reason)
          return
        }
        writeWithSelection(hidden.source, hidden.wordsStart, hidden.wordsEnd)
      },
      [hidePending, refuseHide, writeWithSelection],
    )
    const cancelHide = useCallback(() => setHidePending(null), [])

    const hideItem = useMemo((): EditorQuickActionItem | null => {
      if (!hideAvailable) return null
      return caretInHidden
        ? {
            id: 'webUnhide',
            label: tNow('webUnhide'),
            icon: <IconWebUnhide size={iconPx('m')} />,
            onPress: pressHide,
          }
        : {
            id: 'webHideFromAi',
            label: tNow('webHideFromAi'),
            icon: <IconWebHide size={iconPx('m')} />,
            onPress: pressHide,
          }
    }, [hideAvailable, caretInHidden, tNow, pressHide])

    // Toolbar actions and the format panel ([Aa]) of the editor.
    const { quickActions, formatGroups } = useMemo((): {
      quickActions: EditorQuickActionItem[]
      formatGroups: EditorFormatGroup[]
    } => {
      const md = (id: MarkdownQuickAction, label: MobileStringKey): EditorQuickActionItem => ({
        id,
        label: tNow(label),
        onPress: () => markdownEditorRef.current?.runAction(id),
      })
      const quick = [
        md('undo', 'undo'),
        md('redo', 'redo'),
        md('bold', 'bold'),
        md('italic', 'italic'),
        md('heading', 'heading'),
        md('list', 'bulletList'),
        { ...md('insertImage', 'insertImage'), id: 'image' },
      ]
      if (activeFormat === 'txt') return { quickActions: quick.slice(0, 2), formatGroups: [] }
      return {
        quickActions: quick,
        formatGroups: [
          {
            id: 'text',
            title: tNow('fmtGroupText'),
            items: [
              md('bold', 'bold'),
              md('italic', 'italic'),
              md('strikethrough', 'strikethrough'),
              md('link', 'link'),
              ...(hideItem ? [hideItem] : []),
            ],
          },
          {
            id: 'paragraph',
            title: tNow('fmtGroupParagraph'),
            items: [
              md('heading', 'heading'),
              md('heading2', 'heading2'),
              md('heading3', 'heading3'),
              md('list', 'bulletList'),
              md('numberedList', 'numberedList'),
              md('taskList', 'taskList'),
              md('quote', 'quote'),
              md('codeBlock', 'codeBlock'),
            ],
          },
          {
            id: 'insert',
            title: tNow('fmtGroupInsert'),
            items: [{ ...md('insertImage', 'insertImage'), id: 'image' }],
          },
        ],
      }
    }, [activeFormat, tNow, hideItem])

    return (
      <>
        <EditorShell
          {...frame}
          quickActions={quickActions}
          formatGroups={formatGroups}
          moreItems={[
            ...(mode === 'view'
              ? [
                  {
                    id: 'markdown-display-font',
                    label: font.displayFont,
                    icon: <IconReaderSettings size={iconPx('m')} />,
                    onPress: () => setFontOpen(true),
                  },
                ]
              : []),
            {
              id: 'webFindReplace',
              label: tNow('webFindReplace'),
              icon: <IconWebFind size={iconPx('m')} />,
              onPress: () => setFindOpen(true),
            },
            ...(hideItem ? [hideItem] : []),
            ...(activeFormat === 'md'
              ? [
                  {
                    id: 'markdownToHwp',
                    label: tNow('markdownToHwp'),
                    icon: <IconFileText size={iconPx('m')} />,
                    section: 'file' as const,
                    onPress: () => void exportMarkdown('hwpx'),
                  },
                  {
                    id: 'webExportDocx',
                    label: tNow('webExportDocx'),
                    icon: <IconFileText size={iconPx('m')} />,
                    section: 'file' as const,
                    onPress: () => void exportMarkdown('docx'),
                  },
                  {
                    id: 'webExportOdt',
                    label: tNow('webExportOdt'),
                    icon: <IconFileText size={iconPx('m')} />,
                    section: 'file' as const,
                    onPress: () => void exportMarkdown('odt'),
                  },
                ]
              : []),
          ]}
          viewTools={[]}
          onFitToWidth={() => {
            kept.set({ zoomScale: 1 })
          }}
        >
          <MarkdownMobileEditor
            ref={markdownEditorRef}
            value={markdownText}
            mode={mode}
            isPlainText={activeFormat === 'txt'}
            zoomScale={zoomScale}
            displayFontFamily={displayFamily}
            onZoomChange={(next) => kept.set({ zoomScale: next })}
            onChange={(next) => {
              setMarkdownText(next)
              textChanged()
            }}
            onErrorNotice={(key) => setNoticeBanner(tNow(key))}
            onSelectionChange={hideAvailable ? onSelectionChange : undefined}
            editorLabel={tNow('webMarkdownEditorLabel')}
            imageInputLabel={tNow('insertImage')}
            emptyText={tNow('markdownEmptyDocument')}
          />
        </EditorShell>
        <Sheet
          open={mode === 'view' && fontOpen}
          title={font.displayFont}
          closeLabel={tNow('webFindClose')}
          onClose={() => setFontOpen(false)}
          testId="markdown-display-font-sheet"
        >
          <FontChoices
            label={font.displayFont}
            options={[{ value: '', label: font.defaultFont }, ...displayChoices]}
            value={displayFont}
            onChange={pickDisplayFont}
            testId="markdown-display-font-choices"
          />
        </Sheet>
        <MarkdownFindSheet
          open={findOpen}
          onClose={closeFind}
          mode={mode}
          canEdit={canEdit}
          text={markdownText}
          getEditor={getEditor}
          onEnterEdit={frame.onEnterEdit}
          notify={showToast}
        />
        <MarkdownHideSheet
          open={hidePending !== null}
          defaultLabel={hidePending?.defaultLabel ?? ''}
          onConfirm={confirmHide}
          onCancel={cancelHide}
        />
        <OdtConfirmSheet
          open={odtReport !== null}
          items={odtReport ?? []}
          onConfirm={() => answerOdtConfirm(true)}
          onCancel={() => answerOdtConfirm(false)}
        />
      </>
    )
  }

  return {
    save: saveDocumentInternal,
    editable: !readOnly,

    async share(doc) {
      const text = readMarkdown()
      try {
        await markdownApi.shareDocument(doc.session, text)
      } catch (err) {
        if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
        console.error('[mobile markdown] failed to share document', describeCommandError(err))
        showToast({ message: tNow('webShareFailed'), tone: 'error' })
      }
    },

    async exportPdf(doc) {
      const { markdownToPrintHtml, renderHtmlToPdfBytes } = await import('./shared/pdfExport')
      const html = markdownToPrintHtml(readMarkdown(), doc.session.name)
      const result = await renderHtmlToPdfBytes(html, { title: doc.session.name })
      return {
        kind: 'bytes',
        bytes: result.bytes,
        fileName: doc.session.name,
        ...(result.missingGlyphs > 0 ? { noticeKey: 'homePdfMissingGlyphs' as const } : {}),
      }
    },

    async writeRecovery(doc) {
      const text = readMarkdown()
      await markdownApi.writeRecovery(doc.session, text).catch(() => {})
    },

    keepsAiChat: true,

    readAiSelection() {
      const editor = markdownEditorRef.current
      const source = readMarkdown()
      const { spans, unpairedAt } = scanHiddenSpans(source)
      if (unpairedAt !== null) return null
      const preview = editor?.getPreviewElement()
      if (preview) {
        // the preview shows hidden words as plain text, and a selection there cannot be told
        // from them: such a document gives none
        const text = spans.length === 0 ? selectedTextIn(preview) : ''
        return text ? { text } : null
      }
      const range = editor?.getSelection()
      if (!range || range.start === range.end) return null
      if (spans.some((span) => span.start < range.end && span.end > range.start)) return null
      const text = source.slice(range.start, range.end)
      return text.trim() ? { text } : null
    },

    async createAiRun(ctx) {
      // Throws before anything is sent when the hidden spans cannot be verified
      // (spec 4.4); the AI panel shows that, not this editor.
      // one run is taken back as a whole, and what was typed after it stays
      const edits = createAiTextEdits()
      let places = 0
      const skill = createMobileMarkdownSkill(
        {
          getMarkdown: () => readMarkdown(),
          setMarkdown: (next) => {
            markdownEditorRef.current?.setMarkdown(next)
            setMarkdownText(next)
            textChanged()
          },
        },
        {
          getMode: () => ctx.getMode(),
          getCapabilities: () => ctx.getCapabilities(),
          switchToEdit: () => {
            // the person may be typing the next message: the document must not take the focus
            markdownEditorRef.current?.keepFocusOnEdit()
            ctx.switchToEdit()
          },
          onDocumentMutated: (changed, prev, next) => {
            edits.add(prev, next)
            places += changed
            const lines = edits.lines()
            const entry: EditorAiUndo = {
              // one replacement over several lines is told line by line: never fewer than shown
              summary: translateMobile(ctx.getLang(), 'aiChangedPlaces', {
                count: Math.max(places, lines.length),
              }),
              changes: {
                lines,
                show: (index) => {
                  const place = edits.placeOf(index, readMarkdown())
                  if (!place) return
                  // without the focus: the keyboard would cover what is being looked at
                  markdownEditorRef.current?.markRange(place.start, place.end)
                },
                clearMarks: () => markdownEditorRef.current?.clearMark(),
              },
              undo: () => {
                const text = edits.without(readMarkdown())
                if (text === null) {
                  showToast({
                    message: translateMobile(ctx.getLang(), 'aiUndoRefused'),
                    tone: 'error',
                  })
                  return false
                }
                markdownEditorRef.current?.setMarkdown(text)
                setMarkdownText(text)
                textChanged()
                ctx.setUndo(null)
              },
            }
            ctx.setUndo(entry)
          },
        },
      )
      return { skill }
    },

    Workspace: MarkdownWorkspace,

    dispose() {
      // a confirm sheet still open when the document closes writes nothing
      answerOdtConfirm(false)
    },
  }
}
