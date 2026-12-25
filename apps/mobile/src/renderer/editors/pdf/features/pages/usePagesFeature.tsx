// The "pages" feature slot (spec 3.9): [⋯] Organize pages opens the organizer sheet;
// rotate, delete, reorder and blank pages are pending edits through the PC ops; pages
// from another PDF are written into the file at once after the edits are saved.
//
// The viewer still draws the document's pages in file order, pending deletions included: each
// page pending deletion gets a cover saying so, and a moved page says where it goes. Added
// blank and note pages show in their place among them (edit/shownPages.ts).
import './pages.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Params } from '@genoffice/i18n'
import {
  isScanOfflineModelError,
  recognizeScanDraftPage,
  renderScanDraftPage,
} from '@genoffice/mobile-bridge/scan'
import { Spinner } from '../../../../ds'
import { useHomeRuntime } from '../../../../home/homeRuntime'
import type { MobileStringKey } from '../../../../i18n/strings'
import { useScanEnv } from '../../../../tools/scan/scanEnv'
import { scanBuildFailureErrorKey } from '../../../../tools/scan/scanOutputActions'
import { ScanInsertFlow, type ScanInsertReadyPayload } from '../../../../tools/scan/ScanInsertFlow'
import { shownPageSlots } from '../../edit/shownPages'
import { slotIndex } from '../../view/pendingPages'
import type { PdfPageNote } from '../../view/thumbs/pageMarks'
import type { Op, PdfFeatureChrome, PdfFeatureContext, PdfFeaturePage } from '../../edit/types'
import { ImportSheet, type ImportDraft } from './ImportSheet'
import {
  allPageCount,
  anchorVisiblePage,
  blankPageOp,
  checkPickedPdf,
  deleteOps,
  fileWriterOf,
  importBlockReason,
  inVisibleOrder,
  moveOps,
  rotateOps,
  runPdfImport,
  visiblePages,
  type ImportPlace,
} from './pageOps'
import { PagesSheet } from './PagesSheet'
import { usePageToolSheets } from '../ink/tools/pageTools'
import { buildScanInsertPdf, scanInsertTargetSize } from './scanInsertPdf'

export function usePagesFeature(ctx: PdfFeatureContext): PdfFeatureChrome {
  const { model, edits, editing, t, services, pageGeom } = ctx
  const homeHost = useHomeRuntime()
  const scanEnv = useScanEnv()
  const [open, setOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set())
  const [draft, setDraft] = useState<ImportDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [scanPreparing, setScanPreparing] = useState(false)
  const pendingOpen = useRef<{ model: typeof model; page: number } | null>(null)
  const pendingScanDisposeRef = useRef<(() => Promise<void>) | null>(null)
  // async steps (picker, save) check the mode they finish in, not the one they began in
  const editingRef = useRef(editing)
  editingRef.current = editing

  /**
   * Opens the organizer once a text box still being typed in is in the document: the page
   * operations turn, delete and count what is there. A box the document cannot take has said why,
   * and the organizer stays closed.
   */
  const openOrganizer = useCallback(
    (page?: number) => {
      const show = () => {
        if (!editingRef.current) return
        if (page !== undefined) setPicked(new Set([page]))
        setOpen(true)
      }
      const typed = services.settleDrafts()
      if (typed) void typed.then((settled) => settled && show())
      else show()
    },
    [services],
  )

  const documentPages = model.pages.length
  const visible = useMemo(() => visiblePages(edits, documentPages), [edits, documentPages])
  const selected = useMemo(() => inVisibleOrder(visible, picked), [visible, picked])
  // where each page shows in the viewer (added pages in place); a page shown where it will
  // be after the save carries no "moved" mark
  const shownOrder = useMemo(
    () => shownPageSlots(edits, documentPages)?.order ?? null,
    [edits, documentPages],
  )
  // what the viewer's cover and moved mark say, for the page previews
  const pageNotes = useMemo(() => {
    const notes = new Map<number, PdfPageNote>()
    if (edits.order !== null) {
      const shownAt = shownOrder ? slotIndex(shownOrder) : null
      visible.forEach((page, pos) => {
        if (pos === (shownAt ? shownAt.get(page) : page)) return
        notes.set(page, { text: t('pdfPagesMovedLabel', { n: pos + 1 }), deleted: false })
      })
    }
    for (const page of edits.deleted) {
      notes.set(page, { text: t('pdfPagesDeletedLabel'), deleted: true })
    }
    return notes.size > 0 ? notes : undefined
  }, [edits.deleted, edits.order, shownOrder, t, visible])
  const writer = fileWriterOf(services)

  const disposePendingScan = useCallback(() => {
    const fn = pendingScanDisposeRef.current
    pendingScanDisposeRef.current = null
    if (fn) void fn().catch(() => undefined)
  }, [])

  useEffect(() => {
    if (editing) return
    setOpen(false)
    setScanOpen(false)
    setScanPreparing(false)
    setDraft(null)
    disposePendingScan()
  }, [disposePendingScan, editing])
  useEffect(() => () => disposePendingScan(), [disposePendingScan])
  // another document model (after a save or an import): the old picks mean nothing
  useEffect(() => setPicked(new Set()), [model])
  useEffect(() => {
    const request = pendingOpen.current
    if (!request) return
    if (request.model !== model || !ctx.canEdit) {
      pendingOpen.current = null
    } else if (editing) {
      pendingOpen.current = null
      openOrganizer(request.page)
    }
  }, [editing, model, ctx.canEdit, openOrganizer])

  const say = useCallback(
    (key: MobileStringKey, params?: Params, tone: 'info' | 'error' = 'info') =>
      services.showToast({ message: t(key, params), tone }),
    [services, t],
  )

  /** Applies ops as one undo step; false when nothing changed. */
  const apply = (ops: Op[]): boolean => {
    if (!editingRef.current || ops.length === 0) return false
    const plan = services.dispatch(ops)
    if (plan.failures.length > 0) {
      say('pdfPagesActionFailed', undefined, 'error')
      return false
    }
    return true
  }

  const onRotate = () => void apply(rotateOps(selected))

  const onDelete = () => {
    const ops = deleteOps(visible, selected)
    if (ops === null) {
      say('pdfPagesKeepOne', undefined, 'error')
      return
    }
    if (apply(ops)) setPicked(new Set())
  }

  const onMove = (moving: ReadonlySet<number>, gap: number) => {
    const ops = moveOps(visible, moving, gap, allPageCount(edits, documentPages))
    if (ops) apply(ops)
  }

  const onMoveEarlier = () => {
    if (selected.length === 0) return
    onMove(new Set(selected), Math.max(0, visible.indexOf(selected[0]!) - 1))
  }

  const onMoveLater = () => {
    if (selected.length === 0) return
    onMove(new Set(selected), visible.indexOf(selected[selected.length - 1]!) + 2)
  }

  const onBlank = (side: 'before' | 'after') => {
    const anchor =
      side === 'after'
        ? (selected[selected.length - 1] ?? visible[visible.length - 1])
        : (selected[0] ?? visible[0])
    if (anchor === undefined) return
    const { op, pageIndex } = blankPageOp(edits, documentPages, pageGeom, anchor, side)
    if (apply([op])) setPicked(new Set([pageIndex]))
  }

  const startImport = async () => {
    if (!editingRef.current || !writer || busy) return
    const reason = importBlockReason(services.getModel(), services.getSession())
    if (reason) {
      say(reason, undefined, 'error')
      return
    }
    const other = await services.pickPdfFile()
    if (!other || !editingRef.current) return
    const check = await checkPickedPdf(other)
    if (!check.ok) {
      say(
        check.reason === 'encrypted'
          ? 'pdfPagesImportPickEncrypted'
          : 'pdfPagesImportPickUnreadable',
        undefined,
        'error',
      )
      return
    }
    const last = selected[selected.length - 1]
    const anchor = last === undefined ? null : { page: last, number: visible.indexOf(last) + 1 }
    setOpen(false)
    setDraft({
      kind: 'pdf',
      other,
      pageCount: check.pageCount,
      place: anchor ? { kind: 'after', page: anchor.page } : { kind: 'end' },
      anchor,
    })
  }

  const startScanInsert = () => {
    if (!editingRef.current || !writer || !homeHost || busy) return
    const reason = importBlockReason(services.getModel(), services.getSession())
    if (reason) {
      say(reason, undefined, 'error')
      return
    }
    setOpen(false)
    setScanOpen(true)
  }

  const handleScanInsertReady = (payload: ScanInsertReadyPayload) => {
    setScanOpen(false)
    const readableCount = payload.draft.pages.filter((p) => !p.damaged).length
    if (!editingRef.current || readableCount === 0) {
      void payload.disposeTempDraft().catch(() => undefined)
      return
    }
    disposePendingScan()
    pendingScanDisposeRef.current = payload.disposeTempDraft
    const last = selected[selected.length - 1]
    const anchor = last === undefined ? null : { page: last, number: visible.indexOf(last) + 1 }
    setDraft({
      kind: 'scan',
      scan: payload,
      pageCount: readableCount,
      place: anchor ? { kind: 'after', page: anchor.page } : { kind: 'end' },
      anchor,
    })
  }

  const cancelImport = () => {
    setDraft(null)
    disposePendingScan()
  }

  const confirmImport = async () => {
    const current = draft
    setDraft(null)
    if (!current || !writer || !editingRef.current) {
      disposePendingScan()
      return
    }
    setBusy(true)
    if (current.kind === 'scan') setScanPreparing(true)
    try {
      let otherBytes = current.other
      if (current.kind === 'scan' && current.scan) {
        const scanPayload = current.scan
        pendingScanDisposeRef.current = null
        try {
          if (!homeHost) {
            say('scanInsertFailed', undefined, 'error')
            return
          }
          const curModel = services.getModel()
          const curEdits = services.getEdits()
          const curVisible = visiblePages(curEdits, curModel.pages.length)
          const targetSize = scanInsertTargetSize(
            curEdits,
            curModel.pages.length,
            pageGeom,
            curVisible,
            current.place,
          )
          const renderFn =
            scanEnv.renderDraftPage ??
            ((h, did, pid, q) => renderScanDraftPage(h.client, did, pid, q))
          const recognizeFn =
            scanEnv.recognizeDraftPage ??
            ((h, did, pid, langs) => recognizeScanDraftPage(h.client, did, pid, langs))

          const built = await buildScanInsertPdf({
            pages: scanPayload.draft.pages,
            targetSize,
            ocrEnabled: scanPayload.ocrEnabled,
            preferredLangs: scanPayload.preferredLangs,
            readPageBytes: async (page) => {
              const rendered = await renderFn(
                homeHost,
                scanPayload.draft.id,
                page.id,
                scanPayload.quality,
              )
              return rendered.bytes
            },
            recognizePage: async (page, langs) => {
              const res = await recognizeFn(homeHost, scanPayload.draft.id, page.id, langs)
              return res.lines
            },
            bakePdfText: (pdfBytes, inserts) =>
              services.engine().applyEdits(pdfBytes, {
                path: '',
                markups: [],
                drawings: [],
                formValues: [],
                stamps: [],
                textInserts: inserts,
              }),
            isOfflineOcrError: isScanOfflineModelError,
          })
          if (!built.ok) {
            say(scanBuildFailureErrorKey(built.reason, 'scanInsertFailed'), undefined, 'error')
            return
          }
          otherBytes = built.bytes
        } finally {
          await scanPayload.disposeTempDraft().catch(() => undefined)
        }
      }

      if (!otherBytes || !editingRef.current) return
      const { outcome, count } = await runPdfImport({
        services,
        write: writer,
        other: otherBytes,
        place: current.place,
      })
      if (outcome === 'done') {
        say('pdfPagesImportDone', { n: count })
        openOrganizer()
      } else if (outcome === 'blocked') {
        const reason = importBlockReason(services.getModel(), services.getSession())
        if (reason) say(reason, undefined, 'error')
      } else if (outcome === 'insertFailed') {
        say('pdfPagesImportFailed', undefined, 'error')
      }
      // a failed save or write already told the person why
    } finally {
      setScanPreparing(false)
      setBusy(false)
    }
  }

  const renderPageOverlay = (page: PdfFeaturePage) => {
    if (edits.deleted.has(page.pageIndex)) {
      return (
        <div
          className="m-pdf-pages-deleted"
          role="note"
          data-testid={`pdf-pages-deleted-${page.pageIndex}`}
        >
          <strong>{t('pdfPagesDeletedLabel')}</strong>
          <span>{t('pdfPagesDeletedHint')}</span>
        </div>
      )
    }
    if (edits.order === null) return null
    const pos = visible.indexOf(page.pageIndex)
    const shownAt = shownOrder ? shownOrder.indexOf(page.pageIndex) : page.pageIndex
    if (pos < 0 || pos === shownAt) return null
    return (
      <div className="m-pdf-pages-moved" data-testid={`pdf-pages-moved-${page.pageIndex}`}>
        {t('pdfPagesMovedLabel', { n: pos + 1 })}
      </div>
    )
  }

  // the handwriting tools' Add margin and Insert a note page after (spec S11)
  const pageTools = usePageToolSheets(ctx, {
    anchorPage: () =>
      selected[selected.length - 1] ??
      anchorVisiblePage(
        ctx.viewer?.getCurrentPage(),
        visible,
        shownOrder ?? model.pages.map((_, i) => i),
      ),
    closeOrganizer: () => setOpen(false),
  })

  const pendingMarks = edits.deleted.size > 0 || edits.order !== null

  return {
    onMorePress: () => {
      if (editingRef.current) {
        openOrganizer()
      } else if (ctx.canEdit && documentPages > 0) {
        pendingOpen.current = { model, page: ctx.viewer?.getCurrentPage() ?? 0 }
        ctx.enterEdit()
      }
    },
    renderPageOverlay: pendingMarks ? renderPageOverlay : undefined,
    pageNotes,
    stageExtras: (
      <>
        <PagesSheet
          open={open && editing}
          t={t}
          model={model}
          edits={edits}
          pageGeom={pageGeom}
          visible={visible}
          selected={selected}
          busy={busy}
          onClose={() => setOpen(false)}
          onToggle={(page) =>
            setPicked((prev) => {
              const next = new Set(prev)
              if (next.has(page)) next.delete(page)
              else next.add(page)
              return next
            })
          }
          onSelectAll={() => setPicked(new Set(visible))}
          onClearSelection={() => setPicked(new Set())}
          onRotate={onRotate}
          onDelete={onDelete}
          onMoveEarlier={onMoveEarlier}
          onMoveLater={onMoveLater}
          onMove={onMove}
          onBlank={onBlank}
          onImport={writer ? () => void startImport() : null}
          onScanInsert={writer && homeHost ? startScanInsert : null}
          extraActions={pageTools.actions}
        />
        {pageTools.sheets}
        <ImportSheet
          draft={editing ? draft : null}
          t={t}
          busy={busy}
          onPlace={(place: ImportPlace) => setDraft((prev) => (prev ? { ...prev, place } : prev))}
          onConfirm={() => void confirmImport()}
          onCancel={cancelImport}
        />
        {scanOpen && editing && homeHost ? (
          <ScanInsertFlow
            host={homeHost}
            onClose={() => setScanOpen(false)}
            onInsertReady={handleScanInsertReady}
          />
        ) : null}
        {scanPreparing && editing ? (
          <div
            className="m-pdf-pages-scan-preparing"
            role="status"
            data-testid="pdf-pages-scan-preparing"
          >
            <Spinner label={t('scanInsertPreparing')} immediate />
            <p className="m-pdf-pages-scan-preparing-text">{t('scanInsertPreparing')}</p>
          </div>
        ) : null}
      </>
    ),
  }
}
