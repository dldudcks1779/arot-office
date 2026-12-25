/// Excel's Print with Preview: settings on the left, the paginated pages on
/// the right. The preview is the very HTML the printer and the PDF export
/// receive (one paper-sized box per page), shown one page at a time; when
/// arrangement, grayscale, watermark or header/footer changes the output faces,
/// it switches to LivePrintPreview. Destination integrates installed printers,
/// Save as PDF, Save as images, and System print dialog.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  buildOverlayBundle,
  effectiveCollate,
  isCollateLocked,
  LivePrintPreview,
  PrintLayoutPanel,
  PrintLayoutSchematic,
  printLayoutIssueText,
  printLayoutProblem,
  duplexHintKey,
  printLayoutText,
  SAVE_IMAGES_DEST,
  SAVE_PDF_DEST,
  showsLayoutSchematic,
  showsLivePrintPreview,
  takesNewPrintRoute,
  useDuplexCoupling,
  usePrintLayoutOptions,
  type OverlayBundle,
  type PrintLayoutDuplex,
  type PrintLayoutProgress,
} from '@genoffice/ui'
import {
  createDefaultImageExportOptions,
  hasFaceOverlays,
  JPG_QUALITIES,
  planSheets,
  validateOptions,
  type ImageBundleMode,
  type ImageExportFormat,
  type ImageExportOptions,
  type JpgQuality,
  type PageSize,
  type PrintLayoutOptions,
} from '@genoffice/print-layout/plan'

import type { PrinterInfo } from '../shared/desktop-api'
import type { PageSetupJournalState } from './edit-journal'
import { useI18n } from './i18n/locale'
import { useModalDialog } from './modal-dialog'
import { type PrintJob, type PrintPreviewHost, type PrintRange } from './page-layout-actions'
import { assemblePrintHtml, type PaperGeometry } from './print-html'
import { printJobPageSizes } from './print-layout-pages'

type MarginsPreset = 'normal' | 'wide' | 'narrow' | 'custom'
type Scaling = 'none' | 'sheet' | 'columns' | 'rows' | 'fit-file' | 'custom'
type PagesMode = 'all' | 'current' | 'range'

interface Settings {
  readonly orientation: 'portrait' | 'landscape'
  readonly paperSize: number
  readonly margins: MarginsPreset
  readonly scaling: Scaling
  readonly scale: number
  readonly printGridlines: boolean
  readonly printHeadings: boolean
}

const PAPERS: readonly { readonly code: number; readonly label: string }[] = [
  { code: 1, label: 'Letter' },
  { code: 5, label: 'Legal' },
  { code: 3, label: 'Tabloid' },
  { code: 7, label: 'Executive' },
  { code: 8, label: 'A3' },
  { code: 9, label: 'A4' },
  { code: 11, label: 'A5' },
  { code: 12, label: 'B4' },
  { code: 13, label: 'B5' },
]

const PREVIEW_PADDING_PX = 24
/// Option values that are not printer names (Electron: '' = system default).
const DEFAULT_PRINTER = ''
const SYSTEM_DIALOG = '\u0000system-dialog'
/// The sheet's own paper, orientation, margins and scaling size the job's
/// pages (spec 4.5), so the panel shows no paper or fit field of its own.
const LAYOUT_CAPABILITIES = { showPaperAndFit: false } as const

function initialSettings(host: PrintPreviewHost): Settings {
  const { setup } = host
  const scaling: Scaling = !setup.fitToPage
    ? setup.scale === 100
      ? 'none'
      : 'custom'
    : setup.fitToWidth === 1 && setup.fitToHeight === 1
      ? 'sheet'
      : setup.fitToWidth === 1 && setup.fitToHeight === 0
        ? 'columns'
        : setup.fitToWidth === 0 && setup.fitToHeight === 1
          ? 'rows'
          : 'fit-file'
  return {
    orientation: setup.orientation,
    paperSize: setup.paperSize,
    margins: host.marginsPreset,
    scaling,
    scale: setup.fitToPage ? 100 : setup.scale,
    printGridlines: setup.printGridlines,
    printHeadings: setup.printHeadings,
  }
}

function fitFor(scaling: Scaling): { fitToWidth: number; fitToHeight: number } | null {
  switch (scaling) {
    case 'sheet':
      return { fitToWidth: 1, fitToHeight: 1 }
    case 'columns':
      return { fitToWidth: 1, fitToHeight: 0 }
    case 'rows':
      return { fitToWidth: 0, fitToHeight: 1 }
    default:
      return null
  }
}

/// The sheet's own fit-to-page page counts stay untouched under 'fit-file'.
function overridesFor(settings: Settings): PageSetupJournalState {
  const fit = fitFor(settings.scaling)
  return {
    orientation: settings.orientation,
    paperSize: settings.paperSize,
    ...(settings.margins === 'custom' ? {} : { margins: settings.margins }),
    ...(fit
      ? { ...fit, fitToPage: true }
      : settings.scaling === 'fit-file'
        ? {}
        : { scale: settings.scaling === 'none' ? 100 : settings.scale, fitToPage: false }),
    printGridlines: settings.printGridlines,
    printHeadings: settings.printHeadings,
  }
}

function plannedFaceSizes(
  pages: readonly PageSize[] | null,
  options: PrintLayoutOptions,
): PageSize[] {
  if (!pages || pages.length === 0) return []
  const checked = validateOptions(options, pages.length)
  if (!checked.ok) return []
  try {
    return planSheets(pages, checked.options).output.map((f) => ({
      widthPt: f.width,
      heightPt: f.height,
    }))
  } catch {
    return []
  }
}

export function PrintDialog({
  host,
  onClose,
  onPageSetup,
  revision,
  initialDestination,
}: {
  readonly host: PrintPreviewHost
  readonly onClose: () => void
  readonly onPageSetup: () => void
  /// Bumped when Page Setup (Header & Footer) closes so the preview re-lays out.
  readonly revision: number
  /// Optional initial destination pre-selected when opened from the Quick Print menu.
  readonly initialDestination?: string | undefined
}): React.JSX.Element {
  const { t, lang } = useI18n()
  const [settings, setSettings] = useState<Settings>(() => initialSettings(host))
  const [range, setRange] = useState<PrintRange>('active')
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [deviceName, setDeviceName] = useState(() => initialDestination ?? DEFAULT_PRINTER)
  const [copies, setCopies] = useState(1)
  const [collate, setCollate] = useState(true)
  const [imageOptions, setImageOptions] = useState<ImageExportOptions>(() =>
    createDefaultImageExportOptions(),
  )
  const [pagesMode, setPagesMode] = useState<PagesMode>('all')
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(1)
  const [job, setJob] = useState<PrintJob | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState(1)
  /// Once the user pages through the preview manually, keep their page on re-layouts.
  const userNavigatedRef = useRef(false)
  const [fit, setFit] = useState(true)
  const [paneSize, setPaneSize] = useState({ width: 0, height: 0 })
  const paneRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const modal = useModalDialog(onClose)
  // Mounted per open, so every print starts from the defaults (spec 4).
  const [layout, setLayout] = usePrintLayoutOptions(true)
  const documentTitle = job?.fileName.replace(/\.[^./\\]+$/, '')
  const effectiveLayout = useMemo<PrintLayoutOptions>(
    () =>
      documentTitle && layout.headerFooter.enabled
        ? { ...layout, headerFooter: { ...layout.headerFooter, documentTitle } }
        : layout,
    [layout, documentTitle],
  )
  const { duplex, setDuplex } = useDuplexCoupling(effectiveLayout, 'simplex')
  const [layoutProgress, setLayoutProgress] = useState<PrintLayoutProgress | null>(null)
  const layoutRunning = useRef(false)

  const isSavePdf = deviceName === SAVE_PDF_DEST
  const isSaveImages = deviceName === SAVE_IMAGES_DEST
  const isSave = isSavePdf || isSaveImages

  // Progress of a print or save; the result preview shows its own.
  useEffect(
    () =>
      host.onArrangedProgress((progress) => {
        if (layoutRunning.current) setLayoutProgress(progress)
      }),
    [host],
  )
  // Closing the dialog stops a layout job it started; nothing is sent then.
  useEffect(
    () => () => {
      if (layoutRunning.current) void host.cancelArranged()
      host.closeArrangedPreview?.()
    },
    [host],
  )

  useEffect(() => {
    let alive = true
    host
      .listPrinters()
      .then((list) => {
        if (alive) setPrinters(list)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [host])

  // The job rebuilds a beat after the last change so a slider drag does not
  // lay the sheet out on every tick.
  useEffect(() => {
    let alive = true
    const timer = window.setTimeout(() => {
      host
        .buildJob(range, overridesFor(settings))
        .then((built) => {
          if (!alive) return
          setJob(built)
          setError(null)
          setPage((shown) => {
            if (!userNavigatedRef.current) {
              const initial = built.activeCellPage ?? 1
              return Math.min(Math.max(initial, 1), built.pageCount)
            }
            return Math.min(Math.max(shown, 1), built.pageCount)
          })
          setTo((current) => (current > built.pageCount ? built.pageCount : current))
        })
        .catch((reason: unknown) => {
          if (!alive) return
          setJob(null)
          setError(reason instanceof Error ? reason.message : String(reason))
        })
    }, 120)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [host, range, settings, revision])

  useEffect(() => {
    const pane = paneRef.current
    if (!pane) return
    const measure = () => setPaneSize({ width: pane.clientWidth, height: pane.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])

  const assembled = useMemo(() => (job ? assemblePrintHtml(job.documents) : null), [job])
  const pageCount = job?.pageCount ?? 0
  const current = Math.min(Math.max(page, 1), Math.max(pageCount, 1))
  const paper: PaperGeometry | null = (() => {
    if (!job || !assembled) return null
    const entry = assembled.pages[current - 1]
    return entry ? (job.documents[entry.document]?.paper ?? null) : null
  })()

  // Only the current page shows; the others stay laid out so page numbers
  // and the printed HTML never diverge from what is on screen.
  useEffect(() => {
    const frame = frameRef.current
    const doc = frame?.contentDocument
    if (!frame || !doc) return
    const apply = () => {
      const target = frame.contentDocument
      if (!target) return
      let style = target.getElementById('pv-page')
      if (!style) {
        style = target.createElement('style')
        style.id = 'pv-page'
        target.head?.appendChild(style)
      }
      style.textContent = `.page{display:none}.page:nth-child(${current}){display:block}`
    }
    apply()
    frame.addEventListener('load', apply)
    return () => frame.removeEventListener('load', apply)
  }, [assembled, current])

  const pageWidthPx = (paper?.widthIn ?? 8.27) * 96
  const pageHeightPx = (paper?.heightIn ?? 11.69) * 96
  const zoom = fit
    ? Math.max(
        0.05,
        Math.min(
          (paneSize.width - PREVIEW_PADDING_PX) / pageWidthPx,
          (paneSize.height - PREVIEW_PADDING_PX) / pageHeightPx,
        ),
      )
    : 1

  const update = (patch: Partial<Settings>, command: string | null): void => {
    setSettings((prev) => ({ ...prev, ...patch }))
    if (command !== null) host.applySetting(command)
  }
  const setScaling = (scaling: Scaling, scale = settings.scale): void => {
    const fitPages = fitFor(scaling)
    update(
      { scaling, scale },
      fitPages
        ? `fit:${fitPages.fitToWidth},${fitPages.fitToHeight}`
        : scaling === 'fit-file'
          ? `fit:${host.setup.fitToWidth},${host.setup.fitToHeight}`
          : `scale:${scaling === 'none' ? 100 : scale}`,
    )
  }

  const goToPage = (nextPage: number): void => {
    userNavigatedRef.current = true
    setPage(nextPage)
  }

  const pages =
    pagesMode === 'all'
      ? null
      : pagesMode === 'current'
        ? { from: current, to: current }
        : { from, to }
  const rangeInvalid =
    pagesMode === 'range' && (from < 1 || to < from || (pageCount > 0 && to > pageCount))
  const canOutput = job !== null && !busy && !rangeInvalid
  const arranged = takesNewPrintRoute(effectiveLayout)
  const useLivePreview = !!host.previewArrangedFaces && showsLivePrintPreview(effectiveLayout)
  const schematic = useLivePreview || showsLayoutSchematic(effectiveLayout)
  const pageFrom = pages?.from ?? 0
  const pageTo = pages?.to ?? 0
  const jobPages = useMemo(
    () => (job && !rangeInvalid ? printJobPageSizes(job.documents, pages) : null),
    // `pages` is a fresh object every render; its parts are the dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [job, rangeInvalid, pagesMode, pageFrom, pageTo],
  )
  const faceSizes = useMemo(
    () => plannedFaceSizes(jobPages, effectiveLayout),
    [jobPages, effectiveLayout],
  )
  const layoutProblem = arranged || isSave ? printLayoutProblem(effectiveLayout, jobPages) : null
  const problemText = layoutProblem
    ? printLayoutIssueText(lang, layoutProblem, {
        ...(jobPages ? { pageCount: jobPages.length } : {}),
      })
    : null

  /// A null message: the user stopped a layout job, so the dialog stays open.
  const run = async (action: (built: PrintJob) => Promise<string | null>): Promise<void> => {
    if (!job) return
    setBusy(true)
    try {
      const message = await action(job)
      if (message === null) return
      host.setMessage(message)
      onClose()
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const runLayout = (action: (built: PrintJob) => Promise<string | null>): Promise<void> => {
    layoutRunning.current = true
    setLayoutProgress(null)
    setError(null)
    return run(action).finally(() => {
      layoutRunning.current = false
      setLayoutProgress(null)
    })
  }

  const dispatchAction = (overlays: OverlayBundle | undefined): void => {
    if (isSavePdf) {
      void runLayout((built) => host.saveArrangedPdf(built, pages, effectiveLayout, overlays))
      return
    }
    if (isSaveImages) {
      if (!host.saveArrangedImages) return
      void runLayout((built) =>
        host.saveArrangedImages!(built, pages, effectiveLayout, imageOptions, overlays),
      )
      return
    }
    const systemDialog = deviceName === SYSTEM_DIALOG
    const output = {
      deviceName: systemDialog ? null : deviceName,
      copies,
      collate,
      ...(systemDialog ? {} : { duplex }),
      pages,
    }
    void (arranged
      ? runLayout((built) => host.printArranged(built, output, effectiveLayout, overlays))
      : run((built) => host.print(built, output)))
  }

  const print = (): void => {
    if (!hasFaceOverlays(effectiveLayout)) {
      dispatchAction(undefined)
      return
    }
    void buildOverlayBundle(effectiveLayout, faceSizes).then((overlays) => dispatchAction(overlays))
  }

  const pagesKey = pages === null ? 'all' : `${pages.from}-${pages.to}`
  const editorKey = `${range}|${pagesMode}:${pagesKey}|${JSON.stringify(settings)}|rev:${revision}`
  const previewCacheKey = `${editorKey}|${JSON.stringify(effectiveLayout)}`
  const fetchFaces = useCallback(
    async (faceIndices: number[], longSidePx: number, signal: AbortSignal) => {
      if (!job || !host.previewArrangedFaces) throw new Error('preview unavailable')
      const overlays = await buildOverlayBundle(effectiveLayout, faceSizes)
      signal.throwIfAborted()
      const optionsKey = `${JSON.stringify(effectiveLayout)}:${overlays ? overlays.stamps.length : 0}`
      return host.previewArrangedFaces(
        job,
        pages,
        effectiveLayout,
        editorKey,
        optionsKey,
        faceIndices,
        longSidePx,
        overlays,
        signal,
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pages fields tracked via editorKey
    [job, host, effectiveLayout, faceSizes, editorKey],
  )

  const duplexHint = deviceName === SYSTEM_DIALOG ? null : duplexHintKey(duplex, faceSizes)
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="format-cells-dialog print-dialog"
        role="dialog"
        {...modal}
        aria-label={t('dlgPrintTitle')}
        onClick={(event) => event.stopPropagation()}
      >
        <header>{t('dlgPrintTitle')}</header>
        <div className="print-dialog-body">
          <div className="print-settings">
            <div className="dialog-grid">
              <label className="dialog-span">
                {t('dlgPrintPrinter')}
                <select
                  data-print="printer"
                  value={deviceName}
                  onChange={(event) => setDeviceName(event.target.value)}
                >
                  <option value={DEFAULT_PRINTER}>{t('dlgPrintDefaultPrinter')}</option>
                  {printers.map((printer) => (
                    <option key={printer.name} value={printer.name}>
                      {printer.displayName}
                    </option>
                  ))}
                  <option value={SAVE_PDF_DEST}>{printLayoutText(lang, 'destSavePdf')}</option>
                  <option value={SAVE_IMAGES_DEST}>
                    {printLayoutText(lang, 'destSaveImages')}
                  </option>
                  <option value={SYSTEM_DIALOG}>{t('dlgPrintSystemDialog')}</option>
                </select>
              </label>
              {!isSave && (
                <>
                  <label>
                    {t('dlgPrintCopies')}
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={copies}
                      disabled={deviceName === SYSTEM_DIALOG}
                      onChange={(event) =>
                        setCopies(Math.min(999, Math.max(1, Number(event.target.value) || 1)))
                      }
                    />
                  </label>
                  <label className="dialog-check">
                    <input
                      type="checkbox"
                      checked={effectiveCollate(effectiveLayout, collate)}
                      disabled={deviceName === SYSTEM_DIALOG || isCollateLocked(effectiveLayout)}
                      onChange={(event) => setCollate(event.target.checked)}
                    />
                    {t('dlgPrintCollate')}
                  </label>
                  <label className="dialog-span">
                    {printLayoutText(lang, 'duplex')}
                    <select
                      data-print="duplex"
                      value={duplex}
                      disabled={deviceName === SYSTEM_DIALOG}
                      onChange={(event) => setDuplex(event.target.value as PrintLayoutDuplex)}
                    >
                      <option value="simplex">{printLayoutText(lang, 'duplexOff')}</option>
                      <option value="longEdge">{printLayoutText(lang, 'duplexLong')}</option>
                      <option value="shortEdge">{printLayoutText(lang, 'duplexShort')}</option>
                    </select>
                  </label>
                  {duplexHint && (
                    <p className="gs-pl-note dialog-span" data-print="duplex-hint">
                      {printLayoutText(lang, duplexHint)}
                    </p>
                  )}
                </>
              )}
              {isSavePdf && effectiveLayout.grayscale && (
                <p className="gs-pl-note dialog-span">{printLayoutText(lang, 'savePdfGrayNote')}</p>
              )}
              {isSaveImages && (
                <>
                  <label className="dialog-span">
                    {printLayoutText(lang, 'imageFormat')}
                    <select
                      data-print="image-format"
                      value={imageOptions.format}
                      disabled={busy}
                      onChange={(event) =>
                        setImageOptions((cur) => ({
                          ...cur,
                          format: event.target.value as ImageExportFormat,
                        }))
                      }
                    >
                      <option value="png">PNG</option>
                      <option value="jpg">JPG</option>
                    </select>
                  </label>
                  {imageOptions.format === 'jpg' && (
                    <label className="dialog-span">
                      {printLayoutText(lang, 'imageQuality')}
                      <select
                        data-print="image-quality"
                        value={String(imageOptions.quality)}
                        disabled={busy}
                        onChange={(event) =>
                          setImageOptions((cur) => ({
                            ...cur,
                            quality: Number(event.target.value) as JpgQuality,
                          }))
                        }
                      >
                        {JPG_QUALITIES.map((q) => (
                          <option key={q} value={String(q)}>
                            {printLayoutText(
                              lang,
                              q === 90
                                ? 'imageQualityHigh'
                                : q === 80
                                  ? 'imageQualityMedium'
                                  : 'imageQualitySmall',
                            )}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {faceSizes.length >= 2 && (
                    <label className="dialog-span">
                      {printLayoutText(lang, 'imageBundle')}
                      <select
                        data-print="image-bundle"
                        value={imageOptions.bundle}
                        disabled={busy}
                        onChange={(event) =>
                          setImageOptions((cur) => ({
                            ...cur,
                            bundle: event.target.value as ImageBundleMode,
                          }))
                        }
                      >
                        <option value="files">{printLayoutText(lang, 'imageBundleFiles')}</option>
                        <option value="zip">{printLayoutText(lang, 'imageBundleZip')}</option>
                      </select>
                    </label>
                  )}
                </>
              )}
              <label className="dialog-span">
                {t('dlgPrintRange')}
                <select
                  data-print="range"
                  value={range}
                  onChange={(event) => {
                    userNavigatedRef.current = false
                    setRange(event.target.value as PrintRange)
                  }}
                >
                  <option value="active">{t('dlgPrintActiveSheets')}</option>
                  <option value="workbook">{t('dlgPrintEntireWorkbook')}</option>
                  <option value="selection" disabled={!host.hasSelection}>
                    {t('dlgPrintSelection')}
                  </option>
                </select>
              </label>
              <label className="dialog-span">
                {t('dlgPrintPages')}
                <span className="print-pages-row">
                  <select
                    data-print="pages-mode"
                    value={pagesMode}
                    onChange={(event) => setPagesMode(event.target.value as PagesMode)}
                  >
                    <option value="all">{t('dlgPrintAllPages')}</option>
                    <option value="current">{printLayoutText(lang, 'rangeCurrentPage')}</option>
                    <option value="range">{t('dlgPrintPageRange')}</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(pageCount, 1)}
                    value={pagesMode === 'current' ? current : from}
                    disabled={pagesMode !== 'range'}
                    aria-label={t('dlgPrintPagesFrom')}
                    onChange={(event) => setFrom(Number(event.target.value) || 1)}
                  />
                  <input
                    type="number"
                    min={1}
                    max={Math.max(pageCount, 1)}
                    value={pagesMode === 'current' ? current : to}
                    disabled={pagesMode !== 'range'}
                    aria-label={t('dlgPrintPagesTo')}
                    onChange={(event) => setTo(Number(event.target.value) || 1)}
                  />
                </span>
              </label>
              <label>
                {t('dlgPrintOrientation')}
                <select
                  value={settings.orientation}
                  onChange={(event) => {
                    const orientation = event.target.value as Settings['orientation']
                    update({ orientation }, `orientation:${orientation}`)
                  }}
                >
                  <option value="portrait">{t('dlgPrintPortrait')}</option>
                  <option value="landscape">{t('dlgPrintLandscape')}</option>
                </select>
              </label>
              <label>
                {t('dlgPrintPaper')}
                <select
                  value={settings.paperSize}
                  onChange={(event) => {
                    const paperSize = Number(event.target.value)
                    update({ paperSize }, `paper:${paperSize}`)
                  }}
                >
                  {PAPERS.map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {entry.label}
                    </option>
                  ))}
                  {PAPERS.some((entry) => entry.code === settings.paperSize) ? null : (
                    <option value={settings.paperSize}>{t('dlgPrintPaperFromFile')}</option>
                  )}
                </select>
              </label>
              <label>
                {t('dlgPrintMargins')}
                <select
                  value={settings.margins}
                  onChange={(event) => {
                    const margins = event.target.value as MarginsPreset
                    update({ margins }, margins === 'custom' ? null : `margins:${margins}`)
                  }}
                >
                  <option value="normal">{t('dlgPrintMarginsNormal')}</option>
                  <option value="wide">{t('dlgPrintMarginsWide')}</option>
                  <option value="narrow">{t('dlgPrintMarginsNarrow')}</option>
                  {host.marginsPreset === 'custom' && (
                    <option value="custom">{t('dlgPrintMarginsCustom')}</option>
                  )}
                </select>
              </label>
              <label>
                {t('dlgPrintScaling')}
                <select
                  value={settings.scaling}
                  onChange={(event) => setScaling(event.target.value as Scaling)}
                >
                  <option value="none">{t('dlgPrintNoScaling')}</option>
                  <option value="sheet">{t('dlgPrintFitSheet')}</option>
                  <option value="columns">{t('dlgPrintFitColumns')}</option>
                  <option value="rows">{t('dlgPrintFitRows')}</option>
                  {host.setup.fitToPage && (
                    <option value="fit-file">
                      {t('dlgPrintFitFile', {
                        width: host.setup.fitToWidth || '*',
                        height: host.setup.fitToHeight || '*',
                      })}
                    </option>
                  )}
                  <option value="custom">{t('dlgPrintCustomScale')}</option>
                </select>
              </label>
              {settings.scaling === 'custom' && (
                <label className="dialog-span">
                  {t('dlgPrintCustomScalePercent')}
                  <input
                    type="number"
                    min={10}
                    max={400}
                    value={settings.scale}
                    onChange={(event) => {
                      const scale = Math.min(400, Math.max(10, Number(event.target.value) || 100))
                      setScaling('custom', scale)
                    }}
                  />
                </label>
              )}
              <label className="dialog-check">
                <input
                  type="checkbox"
                  checked={settings.printGridlines}
                  onChange={(event) =>
                    update(
                      { printGridlines: event.target.checked },
                      `print-gridlines:${event.target.checked ? '1' : '0'}`,
                    )
                  }
                />
                {t('dlgPrintGridlines')}
              </label>
              <label className="dialog-check">
                <input
                  type="checkbox"
                  checked={settings.printHeadings}
                  onChange={(event) =>
                    update(
                      { printHeadings: event.target.checked },
                      `print-headings:${event.target.checked ? '1' : '0'}`,
                    )
                  }
                />
                {t('dlgPrintHeadings')}
              </label>
            </div>
            <PrintLayoutPanel
              lang={lang}
              value={effectiveLayout}
              onChange={setLayout}
              pages={jobPages}
              capabilities={LAYOUT_CAPABILITIES}
              labelSpecStore={host.labelSpecStore}
              showSchematic={false}
              job={{
                progress: layoutProgress,
                onCancel: () => void host.cancelArranged(),
              }}
              disabled={busy}
            />
          </div>
          <div className="print-preview">
            {/* The page preview stays mounted under the diagram/live preview so its size
                tracking and laid-out frame are ready when the native preview returns. */}
            {schematic && (
              <div className="print-preview-schematic" data-print-preview="schematic">
                {useLivePreview ? (
                  <LivePrintPreview
                    lang={lang}
                    pages={jobPages}
                    options={effectiveLayout}
                    cacheKey={previewCacheKey}
                    fetchFaces={job ? fetchFaces : undefined}
                    problemText={problemText}
                  />
                ) : (
                  <PrintLayoutSchematic lang={lang} pages={jobPages} options={effectiveLayout} />
                )}
              </div>
            )}
            <div className="print-preview-bar" hidden={schematic}>
              <button
                className="secondary"
                disabled={current <= 1}
                aria-label={t('dlgPrintPrevPage')}
                onClick={() => goToPage(current - 1)}
              >
                ‹
              </button>
              <span>
                {pageCount > 0
                  ? t('dlgPrintPageOf', { page: current, total: pageCount })
                  : error
                    ? t('dlgPrintNoPages')
                    : t('dlgPrintRendering')}
              </span>
              <button
                className="secondary"
                disabled={current >= pageCount}
                aria-label={t('dlgPrintNextPage')}
                onClick={() => goToPage(current + 1)}
              >
                ›
              </button>
              <span className="print-preview-spacer" />
              <button
                className="secondary"
                aria-pressed={fit}
                onClick={() => setFit((value) => !value)}
              >
                {fit ? t('dlgPrintZoomActual') : t('dlgPrintZoomFit')}
              </button>
            </div>
            <div
              className="print-preview-pane"
              ref={paneRef}
              hidden={schematic}
              data-print-preview="pages"
            >
              {assembled && (
                <div
                  className="print-preview-page"
                  style={{
                    width: pageWidthPx * zoom,
                    height: pageHeightPx * zoom,
                  }}
                >
                  <iframe
                    ref={frameRef}
                    title={t('dlgPrintTitle')}
                    sandbox="allow-same-origin"
                    srcDoc={assembled.html}
                    style={{
                      width: pageWidthPx,
                      height: pageHeightPx,
                      transform: `scale(${zoom})`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
        {error && (
          <p className="dialog-note" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="secondary" onClick={onPageSetup}>
            {t('dlgPrintPageSetup')}
          </button>
          <span className="print-preview-spacer" />
          <button className="secondary" onClick={onClose}>
            {t('dlgCancel')}
          </button>
          <button
            className="secondary"
            disabled={!canOutput}
            onClick={() => void run((built) => host.exportPdf(built, pages))}
          >
            {t('dlgPrintToPdf')}
          </button>
          <button
            className="primary-action"
            data-print-action="print"
            disabled={
              !canOutput || layoutProblem !== null || (isSaveImages && !host.saveArrangedImages)
            }
            onClick={print}
          >
            {isSave ? printLayoutText(lang, 'save') : t('dlgPrintButton')}
          </button>
        </div>
      </div>
    </div>
  )
}
