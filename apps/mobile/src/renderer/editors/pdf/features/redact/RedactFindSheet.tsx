// Modal find-and-redact sheet: scans pages sequentially (O(1) page memory,
// cancellable with Stop), groups matches by page with checkable rows, enforces
// the 500-region PC cap notice, and falls back cleanly on textless scanned PDFs.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import {
  Button,
  Chip,
  EmptyState,
  InlineNotice,
  LinearProgress,
  ListRow,
  StickyActions,
  iconPx,
} from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { PdfOpenedDocument } from '../../view/model'
import { IconRedactBox, IconRedactFind } from './icons'
import {
  MAX_REDACTION_REGIONS,
  searchPagesSequentially,
  type RedactFindHit,
  type SequentialSearchProgress,
} from './redactModel'

export interface RedactFindSheetProps {
  readonly open: boolean
  readonly model: PdfOpenedDocument
  readonly existingMarkCount: number
  /** Incremented after redaction is applied to ensure the query input is always cleared. */
  readonly resetSeq?: number
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onMarkHits: (hits: readonly RedactFindHit[]) => void
  readonly onSwitchToRect: () => void
  readonly onClose: () => void
}

export function RedactFindSheet({
  open,
  model,
  existingMarkCount,
  resetSeq = 0,
  t,
  onMarkHits,
  onSwitchToRect,
  onClose,
}: RedactFindSheetProps) {
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState<SequentialSearchProgress | null>(null)
  const [searched, setSearched] = useState(false)
  const [hasTextLayer, setHasTextLayer] = useState(true)
  const [skippedCount, setSkippedCount] = useState(0)
  const [hits, setHits] = useState<readonly RedactFindHit[]>([])
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(() => new Set())
  const abortRef = useRef<AbortController | null>(null)

  const stopScan = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setScanning(false)
  }

  useEffect(() => {
    if (!open) stopScan()
  }, [open])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  // Reset query and search results whenever the underlying document model changes or redaction completes.
  useEffect(() => {
    stopScan()
    setQuery('')
    setHits([])
    setCheckedIds(new Set())
    setSkippedCount(0)
    setSearched(false)
    setHasTextLayer(true)
    setProgress(null)
  }, [model, resetSeq])

  const runSearch = async (e?: FormEvent) => {
    e?.preventDefault()
    const trimmed = query.trim()
    stopScan()
    if (!trimmed) {
      setHits([])
      setCheckedIds(new Set())
      setSkippedCount(0)
      setSearched(false)
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setScanning(true)
    setSearched(false)
    setHits([])
    setCheckedIds(new Set())
    setSkippedCount(0)
    setProgress({ scanned: 0, total: model.pages.length, hitsCount: 0 })

    const res = await searchPagesSequentially(
      model.proxy,
      trimmed,
      { matchCase, wholeWord },
      {
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) setProgress(p)
        },
      },
    )
    if (abortRef.current === controller) {
      abortRef.current = null
      setScanning(false)
    }
    if (res.cancelled) return
    setHasTextLayer(res.hasTextLayer)
    setSkippedCount(res.skippedCount)
    setHits(res.hits)
    setCheckedIds(new Set(res.hits.map((h) => h.id)))
    setSearched(true)
  }

  const grouped = useMemo(() => {
    const map = new Map<number, RedactFindHit[]>()
    for (const hit of hits) {
      const list = map.get(hit.pageIndex)
      if (list) list.push(hit)
      else map.set(hit.pageIndex, [hit])
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0])
  }, [hits])

  const selectedHits = useMemo(() => hits.filter((h) => checkedIds.has(h.id)), [hits, checkedIds])
  const selectedRectCount = useMemo(
    () => selectedHits.reduce((sum, h) => sum + h.rects.length, 0),
    [selectedHits],
  )
  const exceedsCap = existingMarkCount + selectedRectCount > MAX_REDACTION_REGIONS
  const allSelected = hits.length > 0 && selectedHits.length === hits.length

  const toggleHit = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setCheckedIds(allSelected ? new Set() : new Set(hits.map((h) => h.id)))
  }

  const handleClose = () => {
    stopScan()
    onClose()
  }

  return (
    <Sheet
      open={open}
      title={t('pdfRedactFindTitle')}
      closeLabel={t('pdfRedactClose')}
      onClose={handleClose}
      initialDetent="large"
      testId="pdf-redact-find-sheet"
    >
      <div className="m-pdf-redact-find">
        <form className="m-pdf-redact-find-form" onSubmit={(e) => void runSearch(e)}>
          <input
            type="search"
            enterKeyHint="search"
            className="m-pdf-redact-find-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('pdfRedactFindPlaceholder')}
            aria-label={t('pdfRedactFindPlaceholder')}
            data-testid="pdf-redact-find-input"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={!query.trim() || scanning}
            data-testid="pdf-redact-find-submit"
          >
            {t('pdfRedactFindRun')}
          </Button>
        </form>

        <div className="m-pdf-redact-find-options">
          <Chip
            selected={matchCase}
            onClick={() => setMatchCase((v) => !v)}
            data-testid="pdf-redact-find-case"
          >
            {t('pdfRedactFindMatchCase')}
          </Chip>
          <Chip
            selected={wholeWord}
            onClick={() => setWholeWord((v) => !v)}
            data-testid="pdf-redact-find-word"
          >
            {t('pdfRedactFindWholeWord')}
          </Chip>
          {hits.length > 0 && !scanning && (
            <Chip
              selected={allSelected}
              onClick={toggleAll}
              data-testid="pdf-redact-find-select-all"
            >
              {t('pdfRedactFindSelectAll')}
            </Chip>
          )}
        </div>

        {scanning && progress && (
          <div className="m-pdf-redact-find-progress" data-testid="pdf-redact-find-progress">
            <LinearProgress
              label={t('pdfRedactFindScanning', {
                scanned: progress.scanned,
                total: progress.total,
              })}
              value={progress.total > 0 ? progress.scanned / progress.total : undefined}
            />
            <div className="m-pdf-redact-find-progress-row">
              <span role="status" aria-live="polite">
                {t('pdfRedactFindScanning', {
                  scanned: progress.scanned,
                  total: progress.total,
                })}
              </span>
              <Button variant="secondary" onClick={stopScan} data-testid="pdf-redact-find-stop">
                {t('pdfRedactFindStop')}
              </Button>
            </div>
          </div>
        )}

        {!scanning && !searched && (
          <EmptyState
            plain
            icon={<IconRedactFind size={iconPx('xl')} />}
            title={t('pdfRedactFindTitle')}
            body={t('pdfRedactFindEmptyQuery')}
            testId="pdf-redact-find-idle"
          />
        )}

        {!scanning && searched && !hasTextLayer && (
          <EmptyState
            plain
            icon={<IconRedactBox size={iconPx('xl')} />}
            title={t('pdfRedactFindNoHits')}
            body={t('pdfRedactFindNoTextLayer')}
            action={
              <Button
                variant="primary"
                onClick={() => {
                  handleClose()
                  onSwitchToRect()
                }}
                data-testid="pdf-redact-find-switch-rect"
              >
                {t('pdfRedactFindSwitchRect')}
              </Button>
            }
            testId="pdf-redact-find-no-text"
          />
        )}

        {!scanning && searched && skippedCount > 0 && (
          <InlineNotice
            tone="warning"
            message={t('pdfRedactFindSkipped', { count: skippedCount })}
            testId="pdf-redact-find-skipped"
          />
        )}

        {!scanning && searched && hasTextLayer && hits.length === 0 && (
          <EmptyState
            plain
            icon={<IconRedactFind size={iconPx('xl')} />}
            title={t('pdfRedactFindNoHits')}
            action={
              skippedCount > 0 ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    handleClose()
                    onSwitchToRect()
                  }}
                  data-testid="pdf-redact-find-switch-rect"
                >
                  {t('pdfRedactFindSwitchRect')}
                </Button>
              ) : undefined
            }
            testId="pdf-redact-find-empty"
          />
        )}

        {!scanning && hits.length > 0 && (
          <>
            {exceedsCap && (
              <InlineNotice
                tone="warning"
                message={t('pdfRedactCapReached')}
                testId="pdf-redact-find-cap-notice"
              />
            )}
            <div className="m-pdf-redact-find-list" data-testid="pdf-redact-find-results">
              {grouped.map(([pageIndex, pageHits]) => (
                <section key={pageIndex} className="m-pdf-redact-find-group">
                  <h3 className="m-pdf-redact-find-page-heading">
                    {t('pdfRedactFindPageHeader', { page: pageIndex + 1 })}
                  </h3>
                  {pageHits.map((hit) => {
                    const checked = checkedIds.has(hit.id)
                    return (
                      <ListRow
                        key={hit.id}
                        title={hit.excerpt}
                        selected={checked}
                        leading={
                          <span
                            className="m-pdf-redact-check"
                            data-checked={checked || undefined}
                            aria-hidden="true"
                          >
                            {checked ? '✓' : ''}
                          </span>
                        }
                        onPress={() => toggleHit(hit.id)}
                        testId={`pdf-redact-hit-${hit.id}`}
                      />
                    )
                  })}
                </section>
              ))}
            </div>
            <StickyActions>
              <Button
                variant="primary"
                wide
                disabled={selectedHits.length === 0}
                onClick={() => {
                  onMarkHits(selectedHits)
                  handleClose()
                }}
                data-testid="pdf-redact-find-mark"
              >
                {allSelected
                  ? t('pdfRedactFindMarkAll', { count: selectedHits.length })
                  : t('pdfRedactFindMarkSelected', { count: selectedHits.length })}
              </Button>
            </StickyActions>
          </>
        )}
      </div>
    </Sheet>
  )
}
