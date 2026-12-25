import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  SimplePrintDialog,
  printLayoutIssueText,
  printLayoutText,
  type OverlayBundle,
  type PrintJobSelection,
  type PrintLabelSpecStore,
  type PrintLayoutProgress,
  type SimplePrintDialogProps,
} from '@genoffice/ui'
import type {
  ImageExportOptions,
  PrintLayoutErrorCode,
  PrintLayoutOptions,
} from '@genoffice/print-layout/plan'
import type { ImagePrintJob } from '../../shared/print-api'
import { printPageOf } from '../../shared/print-page'
import { useI18n } from '../i18n/locale'

type Kind = 'print' | 'save' | 'save-images'

const GATHERING: PrintLayoutProgress = { done: 0, total: 0 }
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The print dialog of all editors, for a job of one page. */
export function PrintDialog({
  job,
  destination,
  onClose,
  onMessage,
}: {
  job: ImagePrintJob
  /** picked in the menu beside the print button */
  destination?: string
  onClose(): void
  onMessage(text: string): void
}): ReactElement {
  const { lang, t } = useI18n()
  const { plain, layout } = window.imageApi.print
  const [progress, setProgress] = useState<PrintLayoutProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (running.current) void layout.cancel()
    }
  }, [layout])

  const pages = useMemo(() => {
    const { width, height } = printPageOf(job)
    return [{ widthPt: width, heightPt: height }]
  }, [job])

  const failed = (kind: Kind, detail: string, code?: PrintLayoutErrorCode) =>
    setError(
      code
        ? printLayoutIssueText(lang, { code, message: detail }, { pageCount: 1 })
        : t(kind === 'print' ? 'failPrint' : 'failSaveDetail', { error: detail }),
    )

  const run = async (
    kind: Kind,
    options: PrintLayoutOptions,
    more: { job?: PrintJobSelection; image?: ImageExportOptions; overlays?: OverlayBundle },
  ): Promise<void> => {
    if (running.current) return
    running.current = true
    setError(null)
    setProgress(GATHERING)
    const off = layout.onProgress((next) => mounted.current && setProgress(next))
    const request = { options, editor: job, ...(more.overlays && { overlays: more.overlays }) }
    try {
      const result =
        kind === 'print'
          ? await layout.print({ ...request, ...(more.job && { job: more.job }) })
          : kind === 'save'
            ? await layout.savePdf(request)
            : await layout.saveImages!({ ...request, image: more.image! })
      if (!mounted.current) return
      if (!result.ok) {
        if (!('aborted' in result)) failed(kind, result.error, result.code)
      } else if (!('canceled' in result)) {
        onClose()
        if ('paths' in result) {
          onMessage(printLayoutText(lang, 'imagesSaved', { count: result.paths.length }))
        }
      }
    } catch (err) {
      if (mounted.current) failed(kind, messageOf(err))
    } finally {
      off()
      running.current = false
      if (mounted.current) setProgress(null)
    }
  }

  const previewFaces = useCallback<NonNullable<SimplePrintDialogProps['onPreviewFaces']>>(
    async (_range, options, faceIndices, longSidePx, overlays, signal) => {
      signal.throwIfAborted()
      const result = await layout.previewFaces!({
        options,
        editor: job,
        editorKey: job.title,
        optionsKey: `${JSON.stringify(options)}:${overlays ? overlays.stamps.length : 0}`,
        faceIndices,
        longSidePx,
        ...(overlays && { overlays }),
      })
      if (!result.ok) throw new Error('aborted' in result ? 'canceled' : result.error)
      return { totalFaces: result.totalFaces, faceSizes: result.faceSizes, faces: result.faces }
    },
    [job, layout],
  )
  const closePreview = useCallback(() => void layout.closePreview?.(), [layout])
  const labelSpecStore = useMemo(
    (): PrintLabelSpecStore => ({
      load: () => layout.getLabelSpec(),
      save: async (spec) => {
        const result = await layout.setLabelSpec(spec)
        if (!result.ok) throw new Error(result.error)
      },
    }),
    [layout],
  )

  return (
    <SimplePrintDialog
      lang={lang}
      rangeChoice="none"
      pages={pages}
      capabilities={{ showPaperAndFit: true }}
      documentTitle={job.title}
      initialDestination={destination}
      listPrinters={layout.listPrinters}
      onPlainPrint={() => {
        onClose()
        plain(job).then(
          (done) => done.ok || onMessage(t('failPrint', { error: done.error })),
          (err: unknown) => onMessage(t('failPrint', { error: messageOf(err) })),
        )
      }}
      onPrint={(_range, options, selection, overlays) =>
        void run('print', options, { job: selection, overlays })
      }
      onSavePdf={(_range, options, overlays) => void run('save', options, { overlays })}
      onSaveImages={(_range, options, image, overlays) =>
        void run('save-images', options, { image, overlays })
      }
      onCancel={onClose}
      labelSpecStore={labelSpecStore}
      onPreviewFaces={previewFaces}
      onClosePreview={closePreview}
      job={{ progress, onCancel: () => void layout.cancel(), error }}
    />
  )
}
