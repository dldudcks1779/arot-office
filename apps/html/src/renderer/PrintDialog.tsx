import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  createDefaultOptions,
  type ImageExportOptions,
  type PageSize,
  type PrintLayoutErrorCode,
  type PrintLayoutOptions,
} from '@genoffice/print-layout/plan'
import {
  SimplePrintDialog,
  printLayoutIssueText,
  printLayoutText,
  type OverlayBundle,
  type PrintJobSelection,
  type PrintLabelSpecStore,
  type PrintLayoutPreviewRequest,
  type PrintLayoutProgress,
  type SimplePrintDialogProps,
  type SimplePrintRange,
} from '@genoffice/ui'
import { useI18n } from './i18n/locale'
import { pickPrintPages } from '../shared/print-range'
import type { HtmlApi, HtmlPrintJob } from '../shared/ipc'
import type { HtmlCursorProbe } from './print-cursor'

export interface HtmlPrintDialogProps {
  api: Pick<HtmlApi, 'printJobPages' | 'printLayout'>
  /** the document as the print serializes it, read at the moment it is needed */
  documentText: () => string
  /** optional preview-only cursor marker probe used once to find the initial page */
  cursorProbe?: () => HtmlCursorProbe | null
  /** optional 1-based fallback page (e.g. paper view's visible page) when no cursor marker resolves */
  fallbackPage?: number
  /** file name (no extension) the save dialog suggests */
  suggestedName: () => string
  /** all pages and nothing changed: the print as it was before this dialog */
  onPlainPrint: () => void
  onClose: () => void
  /** a line on the editor's status bar */
  onNotice: (text: string) => void
  /** optional initial destination pre-selected when opened from the Quick Print menu */
  initialDestination?: string
}

interface LayoutFailure {
  kind: 'print' | 'save' | 'save-images'
  detail: string
  code?: PrintLayoutErrorCode
}

/**
 * The HTML editor's print dialog (decision 0141): live preview, unified
 * destination (printer / Save as PDF / Save as images / System dialog), all
 * pages or a typed range, and the shared page layout options.
 */
export function HtmlPrintDialog(props: HtmlPrintDialogProps): ReactElement {
  const {
    api,
    documentText,
    cursorProbe,
    fallbackPage,
    suggestedName,
    onPlainPrint,
    onClose,
    onNotice,
    initialDestination,
  } = props
  const { lang, t } = useI18n()
  const [allPages, setAllPages] = useState<PageSize[] | null>(null)
  const [pagesError, setPagesError] = useState<string | null>(null)
  const [initialPage, setInitialPage] = useState<number | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [range, setRange] = useState<SimplePrintRange>({ kind: 'all' })
  const [progress, setProgress] = useState<PrintLayoutProgress | null>(null)
  const [failure, setFailure] = useState<LayoutFailure | null>(null)
  const [rangeEmpty, setRangeEmpty] = useState(false)
  const runningRef = useRef(false)
  const mountedRef = useRef(true)
  const userNavigatedRef = useRef(false)

  // Every page's size, once per dialog: a typed range picks its pages out of these.
  useEffect(() => {
    mountedRef.current = true
    let live = true
    const probe = cursorProbe?.() ?? null
    void api
      .printJobPages({
        html: documentText(),
        ...(probe ? { cursorHtml: probe.cursorHtml, cursorMarkerId: probe.cursorMarkerId } : {}),
      })
      .then((result) => {
        if (!live) return
        if (result.ok) {
          setAllPages(result.pages)
          const resolved = result.initialPage ?? fallbackPage ?? null
          if (result.pages.length > 0 && resolved !== null && resolved >= 1) {
            const clamped = Math.min(Math.max(Math.round(resolved), 1), result.pages.length)
            setInitialPage(clamped)
            setCurrentPage((shown) => (!userNavigatedRef.current && shown === 1 ? clamped : shown))
          }
        } else setPagesError(result.error)
      })
      .catch((err: unknown) => {
        if (live) setPagesError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      live = false
      mountedRef.current = false
      // a job still running when the dialog goes away is stopped: nothing is sent
      if (runningRef.current) void api.printLayout.cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- counted once per dialog
  }, [])

  const clampedCurrentPage =
    allPages && allPages.length > 0
      ? Math.min(Math.max(currentPage, 1), allPages.length)
      : Math.max(1, currentPage)

  const handlePreviewFaceChange = useCallback(
    (faceIndex: number) => {
      userNavigatedRef.current = true
      const next = faceIndex + 1
      setCurrentPage(
        allPages && allPages.length > 0
          ? Math.min(Math.max(next, 1), allPages.length)
          : Math.max(1, next),
      )
    },
    [allPages],
  )

  const pickedOf = useCallback(
    (r: SimplePrintRange): number[] | null => {
      if (!allPages) return null
      if (r.kind === 'custom') return pickPrintPages(r.ranges, allPages.length)
      if (r.kind === 'current') return allPages.length > 0 ? [clampedCurrentPage] : []
      return null
    },
    [allPages, clampedCurrentPage],
  )
  const pages = useMemo(() => {
    if (!allPages) return null
    const picked = pickedOf(range)
    return picked ? picked.map((n) => allPages[n - 1]!) : allPages
  }, [allPages, range, pickedOf])

  const jobOf = useCallback(
    (r: SimplePrintRange): HtmlPrintJob => ({
      html: documentText(),
      suggestedName: suggestedName(),
      ...(r.kind === 'custom'
        ? { ranges: r.ranges.map(({ from, to }) => ({ from, to })) }
        : r.kind === 'current'
          ? { ranges: [{ from: clampedCurrentPage, to: clampedCurrentPage }] }
          : {}),
    }),
    [documentText, suggestedName, clampedCurrentPage],
  )

  /** A typed range with no page of the document is refused before anything is built. */
  const refusesRange = useCallback(
    (r: SimplePrintRange): boolean => {
      const picked = pickedOf(r)
      const empty = picked !== null && picked.length === 0
      setRangeEmpty(empty)
      return empty
    },
    [pickedOf],
  )

  const runLayout = async (
    kind: 'print' | 'save' | 'save-images',
    r: SimplePrintRange,
    options: PrintLayoutOptions,
    opts?: {
      job?: PrintJobSelection
      image?: ImageExportOptions
      overlays?: OverlayBundle
    },
  ): Promise<void> => {
    if (runningRef.current || refusesRange(r)) return
    runningRef.current = true
    setFailure(null)
    setProgress({ done: 0, total: 0 })
    const off = api.printLayout.onProgress((next) => {
      if (mountedRef.current) setProgress(next)
    })
    try {
      const base = {
        options,
        editor: jobOf(r),
        ...(opts?.overlays ? { overlays: opts.overlays } : {}),
      }
      const result =
        kind === 'print'
          ? await api.printLayout.print({ ...base, ...(opts?.job ? { job: opts.job } : {}) })
          : kind === 'save'
            ? await api.printLayout.savePdf(base)
            : await api.printLayout.saveImages!({ ...base, image: opts!.image! })
      if (!mountedRef.current) return
      if (!result.ok) {
        if (!('aborted' in result)) {
          setFailure({ kind, detail: result.error, ...(result.code ? { code: result.code } : {}) })
        }
        return
      }
      if (kind === 'save') {
        if ('path' in result) onNotice(t('printLayoutSaved'))
        return
      }
      if (kind === 'save-images') {
        if ('paths' in result) {
          onNotice(printLayoutText(lang, 'imagesSaved', { count: result.paths.length }))
        }
        return
      }
      // printed; a cancel in the system dialog keeps this dialog open
      if (!('canceled' in result)) onClose()
    } catch (err) {
      if (mountedRef.current) {
        setFailure({ kind, detail: err instanceof Error ? err.message : String(err) })
      }
    } finally {
      off()
      runningRef.current = false
      if (mountedRef.current) setProgress(null)
    }
  }

  const plainPrint = (r: SimplePrintRange) => {
    if (r.kind === 'all') {
      onClose()
      onPlainPrint()
      return
    }
    // The system dialog does not take ranges on every platform: a typed range
    // goes the arranged route with the options at their defaults.
    void runLayout('print', r, createDefaultOptions())
  }

  const preview: (
    r: SimplePrintRange,
    ...request: Parameters<PrintLayoutPreviewRequest>
  ) => ReturnType<PrintLayoutPreviewRequest> = async (r, options, { signal, onProgress }) => {
    if (refusesRange(r)) throw new Error(t('printRangeEmpty', { count: allPages?.length ?? 0 }))
    const off = api.printLayout.onProgress(onProgress)
    const stop = () => void api.printLayout.cancel()
    signal.addEventListener('abort', stop, { once: true })
    try {
      const result = await api.printLayout.preview({ options, editor: jobOf(r) })
      if (!result.ok) throw new Error('aborted' in result ? 'canceled' : result.error)
      return result.faces.map((face) => face.png)
    } finally {
      off()
      signal.removeEventListener('abort', stop)
    }
  }

  const previewFaces = useCallback<NonNullable<SimplePrintDialogProps['onPreviewFaces']>>(
    async (r, options, faceIndices, longSidePx, overlays, signal) => {
      if (refusesRange(r)) throw new Error(t('printRangeEmpty', { count: allPages?.length ?? 0 }))
      signal.throwIfAborted()
      const editorKey =
        r.kind === 'custom'
          ? `custom:${r.text}`
          : r.kind === 'current'
            ? `current:${clampedCurrentPage}`
            : r.kind
      const optionsKey = `${JSON.stringify(options)}:${overlays ? overlays.stamps.length : 0}`
      const result = await api.printLayout.previewFaces!({
        options,
        editor: jobOf(r),
        editorKey,
        optionsKey,
        faceIndices,
        longSidePx,
        ...(overlays ? { overlays } : {}),
      })
      if (!result.ok) throw new Error('aborted' in result ? 'canceled' : result.error)
      return { totalFaces: result.totalFaces, faceSizes: result.faceSizes, faces: result.faces }
    },
    [allPages, api.printLayout, clampedCurrentPage, jobOf, refusesRange, t],
  )

  const closePreview = useCallback(() => {
    void api.printLayout.closePreview?.()
  }, [api.printLayout])

  const labelSpecStore = useMemo<PrintLabelSpecStore>(
    () => ({
      load: () => api.printLayout.getLabelSpec(),
      save: async (spec) => {
        const result = await api.printLayout.setLabelSpec(spec)
        if (!result.ok) throw new Error(result.error)
      },
    }),
    [api],
  )

  const error = rangeEmpty
    ? t('printRangeEmpty', { count: allPages?.length ?? 0 })
    : failure
      ? failure.code
        ? printLayoutIssueText(
            lang,
            { code: failure.code, message: failure.detail },
            { pageCount: pages?.length },
          )
        : t(failure.kind === 'print' ? 'printFailed' : 'printLayoutSaveFailed', {
            error: failure.detail,
          })
      : pagesError
        ? t('printPagesFailed', { error: pagesError })
        : null

  return (
    <SimplePrintDialog
      lang={lang}
      rangeChoice="all-current-custom"
      pages={pages}
      capabilities={{ showPaperAndFit: true }}
      documentTitle={suggestedName()}
      initialDestination={initialDestination}
      initialPreviewFace={initialPage !== null ? initialPage - 1 : undefined}
      onPreviewFaceChange={handlePreviewFaceChange}
      listPrinters={api.printLayout.listPrinters}
      onRangeChange={(next) => {
        setRange(next)
        setRangeEmpty(false)
      }}
      onPlainPrint={plainPrint}
      onPrint={(r, options, job, overlays) =>
        void runLayout('print', r, options, { job, overlays })
      }
      onSavePdf={(r, options, overlays) => void runLayout('save', r, options, { overlays })}
      onSaveImages={
        api.printLayout.saveImages
          ? (r, options, image, overlays) =>
              void runLayout('save-images', r, options, { image, overlays })
          : undefined
      }
      onCancel={() => {
        if (runningRef.current) void api.printLayout.cancel()
        onClose()
      }}
      labelSpecStore={labelSpecStore}
      onPreviewFaces={api.printLayout.previewFaces ? previewFaces : undefined}
      onClosePreview={api.printLayout.closePreview ? closePreview : undefined}
      onPreviewRequest={preview}
      job={{ progress, onCancel: () => void api.printLayout.cancel(), error }}
    />
  )
}
