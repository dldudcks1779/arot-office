// Feature hook for V7 PDF permanent redaction: manages redaction mode, pending
// marks (text select, box drag, find-and-redact), pre-save gate for ordinary
// edits, proactive residual channel scan (Q2), irreversible confirmation (Q1),
// progress with Stop/dispose (Q3), and pending-mark AI/structure guards (Q4).
import './redact.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { foldCase } from '@genoffice/ui'
import { Sheet } from '../../../../components/Sheet'
import { Button, InlineNotice, StickyActions } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { useBackLayer } from '../../../../shell/backStack'
import { redactedPdfFileName } from '../../edit/saveRequest'
import type {
  EditSnapshot,
  PdfFeatureChrome,
  PdfFeatureContext,
  PdfFeaturePage,
  PdfRedactionFailureReason,
  PdfRedactionStage,
} from '../../edit/types'
import type { PdfSelectedText, PdfSelectionAction } from '../../view/textSelectionModel'
import { RedactBar } from './RedactBar'
import { RedactConfirmSheet } from './RedactConfirmSheet'
import { RedactFindSheet } from './RedactFindSheet'
import { RedactOverlay } from './RedactOverlay'
import { RedactProgressSheet } from './RedactProgressSheet'
import {
  appendMarksWithCap,
  countDistinctPages,
  extractTermsUnderMarks,
  findHitsToMarks,
  findRemainingTextOnPages,
  marksToRedactionInputs,
  selectionQuadsToMarks,
  uniqueSourceTerms,
  type PdfRect,
  type PendingRedactionMark,
  type RedactFindHit,
  type RedactToolMode,
} from './redactModel'
import { scanResidualChannelsFromProxy, type ResidualScanReport } from './residualScan'

const ERROR_TOAST_KEY: Readonly<Partial<Record<PdfRedactionFailureReason, MobileStringKey>>> = {
  'form-field': 'pdfRedactErrFormField',
  'shared-image': 'pdfRedactErrSharedImage',
  'form-xobject': 'pdfRedactErrFormXObject',
  'same-target': 'pdfRedactErrSameTarget',
  oom: 'pdfRedactErrOom',
  failed: 'pdfRedactErrFailed',
  'invalid-regions': 'pdfRedactErrFailed',
}

/** Whether unsaved page-index-shifting edits exist (marks are anchored to original page indices). */
function hasPendingPageStructureEdits(edits: EditSnapshot): boolean {
  return edits.deleted.size > 0 || edits.order !== null || edits.blankPages.length > 0
}

function mergeUniqueTerms(a: readonly string[], b: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of [...a, ...b]) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = foldCase(trimmed)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

export function useRedactFeature(ctx: PdfFeatureContext): PdfFeatureChrome {
  const { model, editing, activeTool, setActiveTool, services, t, viewer } = ctx
  const [active, setActive] = useState(false)
  const [toolMode, setToolMode] = useState<'text' | 'rect'>('rect')
  const [marks, setMarks] = useState<PendingRedactionMark[]>([])
  const [selectedMarkId, setSelectedMarkId] = useState<string | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [saveFirstOpen, setSaveFirstOpen] = useState(false)
  const [savingFirst, setSavingFirst] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [residualReport, setResidualReport] = useState<ResidualScanReport | null>(null)
  const [progressStage, setProgressStage] = useState<PdfRedactionStage | null>(null)
  const [findResetSeq, setFindResetSeq] = useState(0)
  const progressStageRef = useRef<PdfRedactionStage | null>(null)
  const applyingRef = useRef(false)
  const scanSeqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const marksRef = useRef(marks)
  marksRef.current = marks
  const preservingForPreSaveRef = useRef(false)

  const updateProgressStage = useCallback((stage: PdfRedactionStage | null) => {
    progressStageRef.current = stage
    setProgressStage(stage)
  }, [])

  // Reset all redaction UI state when leaving edit mode or switching document model.
  useEffect(() => {
    if (editing) return
    abortRef.current?.abort()
    abortRef.current = null
    setActive(false)
    setMarks([])
    setSelectedMarkId(null)
    setFindOpen(false)
    setSaveFirstOpen(false)
    setConfirmOpen(false)
    setLeaveOpen(false)
    setResidualReport(null)
    updateProgressStage(null)
  }, [editing, updateProgressStage])

  useEffect(() => {
    if (preservingForPreSaveRef.current) return
    abortRef.current?.abort()
    abortRef.current = null
    setActive(false)
    setMarks([])
    setSelectedMarkId(null)
    setFindOpen(false)
    setSaveFirstOpen(false)
    setConfirmOpen(false)
    setLeaveOpen(false)
    setResidualReport(null)
    updateProgressStage(null)
  }, [model, updateProgressStage])

  // If another bar tool becomes active externally, exit redaction mode cleanly when empty.
  useEffect(() => {
    if (activeTool !== null && active && marksRef.current.length === 0) {
      setActive(false)
    }
  }, [activeTool, active])

  // Sync pending redaction count to the edit session (AI block Q4 & structural page op guard).
  useEffect(() => {
    services.setPendingRedactions(marks.length)
  }, [services, marks.length])
  useEffect(() => () => services.setPendingRedactions(0), [services])

  const anySheetOpen =
    findOpen || saveFirstOpen || confirmOpen || leaveOpen || progressStage !== null

  const clearSelection = useCallback(() => setSelectedMarkId(null), [])
  useBackLayer(active && editing && selectedMarkId !== null && !anySheetOpen, clearSelection)

  const requestClose = useCallback(() => {
    if (progressStage !== null) return
    if (marksRef.current.length > 0) {
      setLeaveOpen(true)
      return
    }
    setActive(false)
    setSelectedMarkId(null)
    setFindOpen(false)
  }, [progressStage])

  useBackLayer(active && editing, requestClose)

  const appendMarks = useCallback(
    (incoming: readonly PendingRedactionMark[], selectSingle = false) => {
      if (incoming.length === 0) return
      let truncated = 0
      let firstAddedId: string | null = null
      setMarks((prev) => {
        const res = appendMarksWithCap(prev, incoming)
        truncated = res.truncated
        if (res.added === 1) firstAddedId = res.marks[res.marks.length - 1]?.id ?? null
        return res.marks
      })
      if (selectSingle && firstAddedId) setSelectedMarkId(firstAddedId)
      if (truncated > 0) {
        services.showToast({ message: t('pdfRedactCapReached'), tone: 'info' })
      }
    },
    [services, t],
  )

  const handleAddRect = useCallback(
    (pageIndex: number, rect: PdfRect) => {
      appendMarks([{ id: services.newId(), pageIndex, rect }], false)
      setSelectedMarkId(null)
    },
    [appendMarks, services],
  )

  const handleResizeMark = useCallback((id: string, rect: PdfRect) => {
    // Resizing changes the covered area; clear cached sourceText so pre-scan re-extracts page text.
    setMarks((prev) => prev.map((m) => (m.id === id ? { ...m, rect, sourceText: undefined } : m)))
  }, [])

  const handleDeleteMark = useCallback((id: string) => {
    setMarks((prev) => prev.filter((m) => m.id !== id))
    setSelectedMarkId((curr) => (curr === id ? null : curr))
  }, [])

  const handleClearAll = useCallback(() => {
    setMarks([])
    setSelectedMarkId(null)
  }, [])

  const handleMarkSelection = useCallback(
    (sel: PdfSelectedText, enterMode: boolean) => {
      if (!editing) return
      if (hasPendingPageStructureEdits(services.getEdits())) {
        services.showToast({ message: t('pdfRedactSaveStructureFirst'), tone: 'info' })
        return
      }
      const created = selectionQuadsToMarks(sel.pageIndex, sel.quads, sel.text, services.newId)
      if (created.length === 0) return
      if (enterMode) {
        setActiveTool(null)
        setActive(true)
        setToolMode('text')
      }
      appendMarks(created, false)
    },
    [editing, services, t, setActiveTool, appendMarks],
  )

  const handleMarkHits = useCallback(
    (hits: readonly RedactFindHit[]) => {
      const created = findHitsToMarks(hits, services.newId)
      appendMarks(created, false)
      const first = hits[0]
      if (first) {
        const rect = first.rects[0]
        if (rect) viewer?.scrollToPageRect(first.pageIndex, rect)
        else viewer?.scrollToPage(first.pageIndex)
      }
    },
    [services, appendMarks, viewer],
  )

  const openConfirmWithScan = useCallback(() => {
    const seq = ++scanSeqRef.current
    setResidualReport(null)
    setConfirmOpen(true)
    const currentMarks = marksRef.current
    const currentModel = services.getModel()
    const directTerms = uniqueSourceTerms(currentMarks)
    const boxMarks = currentMarks.filter((m) => !m.sourceText)
    void (async () => {
      const boxTerms =
        boxMarks.length > 0 ? await extractTermsUnderMarks(currentModel.proxy, boxMarks) : []
      const terms = mergeUniqueTerms(directTerms, boxTerms)
      const report = await scanResidualChannelsFromProxy(currentModel.proxy, terms)
      if (scanSeqRef.current === seq) setResidualReport(report)
    })().catch(() => {
      if (scanSeqRef.current === seq) {
        setResidualReport({ matches: [], attachmentCount: 0, attachmentNames: [] })
      }
    })
  }, [services])

  const handlePressApply = useCallback(() => {
    if (marksRef.current.length === 0 || progressStageRef.current !== null || applyingRef.current) {
      return
    }
    setSelectedMarkId(null)
    if (services.hasPendingEdits()) {
      setSaveFirstOpen(true)
      return
    }
    openConfirmWithScan()
  }, [services, openConfirmWithScan])

  const handleSaveFirstAndContinue = useCallback(async () => {
    if (savingFirst) return
    setSavingFirst(true)
    const hadStructureEdits = hasPendingPageStructureEdits(services.getEdits())
    const prevPageCount = services.getModel().pages.length
    preservingForPreSaveRef.current = true
    try {
      const ok = await services.saveNow()
      setSaveFirstOpen(false)
      if (ok) {
        if (hadStructureEdits || services.getModel().pages.length !== prevPageCount) {
          // Page indices shifted on save: discard stale marks so the wrong page is never redacted.
          setMarks([])
          setSelectedMarkId(null)
          setConfirmOpen(false)
          services.showToast({
            message: t('pdfRedactMarksClearedAfterStructureSave'),
            tone: 'info',
          })
        } else if (marksRef.current.length > 0) {
          openConfirmWithScan()
        }
      }
    } finally {
      setSavingFirst(false)
      setTimeout(() => {
        preservingForPreSaveRef.current = false
      }, 0)
    }
  }, [savingFirst, services, openConfirmWithScan, t])

  const handleStopApply = useCallback(() => {
    // Once saving has started, the file write cannot be cancelled mid-flight.
    if (progressStageRef.current === 'saving') return
    abortRef.current?.abort()
    abortRef.current = null
    updateProgressStage(null)
  }, [updateProgressStage])

  const handleConfirmApply = useCallback(async () => {
    if (applyingRef.current) return
    setConfirmOpen(false)
    const currentMarks = [...marksRef.current]
    if (currentMarks.length === 0) return
    applyingRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    updateProgressStage('checking')
    try {
      const res = await services.applyRedactions(marksToRedactionInputs(currentMarks), {
        onStage: (stage) => {
          if (stage === 'saving' || !controller.signal.aborted) updateProgressStage(stage)
        },
        signal: controller.signal,
      })
      if (res.ok) {
        setMarks([])
        setSelectedMarkId(null)
        setActive(false)
        setFindResetSeq((n) => n + 1)
        const nextModel = services.getModel()
        const remaining = await findRemainingTextOnPages(nextModel.proxy, currentMarks).catch(
          () => [],
        )
        if (remaining.length > 0) {
          const uniqueTerms = mergeUniqueTerms(
            remaining.map((r) => r.term),
            [],
          )
          services.showToast({
            message: t('pdfRedactPostCheckResidual', { terms: uniqueTerms.slice(0, 3).join(', ') }),
            tone: 'error',
          })
        } else {
          services.showToast(t(res.savedAsNew ? 'pdfRedactAppliedNew' : 'pdfRedactAppliedCopy'))
        }
      } else if (res.reason === 'reload-failed') {
        setMarks([])
        setSelectedMarkId(null)
        setActive(false)
        setFindResetSeq((n) => n + 1)
      } else if (res.reason === 'save-first') {
        setSaveFirstOpen(true)
      } else if (res.reason !== 'cancelled' && res.reason !== 'busy') {
        const key = ERROR_TOAST_KEY[res.reason] ?? 'pdfRedactErrFailed'
        services.showToast({ message: t(key), tone: 'error' })
      }
    } finally {
      applyingRef.current = false
      if (abortRef.current === controller) abortRef.current = null
      updateProgressStage(null)
    }
  }, [services, t, updateProgressStage])

  const handleBarModeChange = useCallback((next: RedactToolMode) => {
    if (next === 'find') {
      setSelectedMarkId(null)
      setFindOpen(true)
      return
    }
    setFindOpen(false)
    setToolMode(next)
  }, [])

  const marksByPage = useMemo(() => {
    const map = new Map<number, PendingRedactionMark[]>()
    for (const mark of marks) {
      const list = map.get(mark.pageIndex)
      if (list) list.push(mark)
      else map.set(mark.pageIndex, [mark])
    }
    return map
  }, [marks])

  const renderPageOverlay =
    active || marks.length > 0
      ? (page: PdfFeaturePage) => (
          <RedactOverlay
            page={page}
            marks={marksByPage.get(page.pageIndex) ?? []}
            active={active && editing}
            drawing={active && editing && toolMode === 'rect' && !anySheetOpen}
            selectedMarkId={selectedMarkId}
            t={t}
            onAddRect={handleAddRect}
            onTooSmall={() => services.showToast({ message: t('pdfRedactTooSmall'), tone: 'info' })}
            onSelectMark={setSelectedMarkId}
            onResizeMark={handleResizeMark}
            onDeleteMark={handleDeleteMark}
          />
        )
      : undefined

  // only the tool's text mode marks from the long-press menu (spec 3.4: the general
  // [Permanent redaction] entry is gone from it)
  const textSelectionActions: readonly PdfSelectionAction[] = useMemo(() => {
    if (!editing || !active || toolMode !== 'text') return []
    return [
      {
        id: 'redact-mark',
        label: t('pdfRedactMarkAction'),
        run: (sel) => handleMarkSelection(sel, false),
      },
    ]
  }, [editing, active, toolMode, t, handleMarkSelection])

  const suggestedCopyName = redactedPdfFileName(services.getSession().name)
  const barMode: RedactToolMode = findOpen ? 'find' : toolMode

  return {
    onMorePress: () => {
      if (!editing) return
      if (hasPendingPageStructureEdits(services.getEdits())) {
        services.showToast({ message: t('pdfRedactSaveStructureFirst'), tone: 'info' })
        return
      }
      setActiveTool(null)
      setActive(true)
      setToolMode('rect')
    },
    hideDefaultEditToolbar: active && editing,
    blocksTextSelection: active && editing && toolMode === 'rect',
    replaceTextSelectionActions: active && editing && toolMode === 'text',
    textSelectionActions,
    onNoTextAtHold:
      active && editing && toolMode === 'text'
        ? () => services.showToast({ message: t('pdfRedactNoTextOnPage'), tone: 'info' })
        : undefined,
    renderPageOverlay,
    redactionMarks: marks,
    stageExtras: (
      <>
        {active && editing && (
          <RedactBar
            mode={barMode}
            count={marks.length}
            busy={progressStage !== null || savingFirst}
            t={t}
            onModeChange={handleBarModeChange}
            onClearAll={handleClearAll}
            onApply={handlePressApply}
            onClose={requestClose}
          />
        )}
        <RedactFindSheet
          open={findOpen && active && editing}
          model={model}
          existingMarkCount={marks.length}
          resetSeq={findResetSeq}
          t={t}
          onMarkHits={handleMarkHits}
          onSwitchToRect={() => {
            setFindOpen(false)
            setToolMode('rect')
          }}
          onClose={() => setFindOpen(false)}
        />
        <Sheet
          open={saveFirstOpen && active && editing}
          title={t('pdfRedactSaveFirstTitle')}
          closeLabel={t('cancel')}
          onClose={() => setSaveFirstOpen(false)}
          initialDetent="auto"
          testId="pdf-redact-save-first-sheet"
        >
          <div className="m-pdf-redact-sheet-body">
            <p className="m-pdf-redact-note">{t('pdfRedactSaveFirstBody')}</p>
            <StickyActions>
              <Button
                variant="secondary"
                wide
                disabled={savingFirst}
                onClick={() => setSaveFirstOpen(false)}
                data-testid="pdf-redact-save-first-cancel"
              >
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                wide
                busy={savingFirst}
                onClick={() => void handleSaveFirstAndContinue()}
                data-testid="pdf-redact-save-first-confirm"
              >
                {t('pdfRedactSaveFirstConfirm')}
              </Button>
            </StickyActions>
          </div>
        </Sheet>
        <RedactConfirmSheet
          open={confirmOpen && active && editing}
          markCount={marks.length}
          pageCount={countDistinctPages(marks)}
          isRedactedCopy={services.isRedactedCopy()}
          suggestedCopyName={suggestedCopyName}
          residualReport={residualReport}
          t={t}
          onConfirm={() => void handleConfirmApply()}
          onCancel={() => setConfirmOpen(false)}
        />
        <RedactProgressSheet stage={progressStage} t={t} onStop={handleStopApply} />
        <Sheet
          open={leaveOpen && active && editing}
          title={t('pdfRedactLeaveTitle')}
          closeLabel={t('cancel')}
          onClose={() => setLeaveOpen(false)}
          initialDetent="auto"
          testId="pdf-redact-leave-sheet"
        >
          <div className="m-pdf-redact-sheet-body">
            <InlineNotice
              tone="warning"
              message={t('pdfRedactLeaveBody', { count: marks.length })}
            />
            <StickyActions>
              <Button
                variant="secondary"
                wide
                onClick={() => setLeaveOpen(false)}
                data-testid="pdf-redact-leave-continue"
              >
                {t('pdfRedactLeaveContinue')}
              </Button>
              <Button
                variant="danger"
                wide
                onClick={() => {
                  setLeaveOpen(false)
                  setMarks([])
                  setSelectedMarkId(null)
                  setFindOpen(false)
                  setActive(false)
                }}
                data-testid="pdf-redact-leave-discard"
              >
                {t('pdfRedactLeaveDiscard')}
              </Button>
            </StickyActions>
          </div>
        </Sheet>
      </>
    ),
  }
}
