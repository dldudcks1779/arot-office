/**
 * Draft-backed review & output configuration screen for scanned or imported pages
 * (spec sections 4.2, 6.1, 6.2, 6.3, 6.4, 11).
 *
 * Supports drag-and-drop reordering (plus move-earlier/later buttons), multi-select batch
 * rotate/look/delete, tap-to-open large page editor, diagnostic flag badges, damaged-page
 * handling, and explicit [Discard bundle] while preserving the bundle on normal close.
 */
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanLook,
} from '@genoffice/mobile-bridge/scan'
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import {
  ScanCameraIcon,
  ScanDeleteIcon,
  ScanMoveNextIcon,
  ScanMovePrevIcon,
  ScanPhotoIcon,
  ScanRotateIcon,
} from '../../components/icons/scan'
import {
  ScanBookIcon,
  ScanCheckIcon,
  ScanDragHandleIcon,
  ScanEditPageIcon,
  ScanLookIcon,
  ScanMultiSelectIcon,
  ScanWarningIcon,
} from '../../components/icons/scanReview'
import { Button, IconButton, InlineNotice, StickyActions, SwitchRow, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { isBookScanAvailable, type BookScanAvailabilityOptions } from './bookAvailability'
import { resolveScanOcrSwitchState } from './ScanOutputOptions'
import { ScanPageFlagBadge, ScanPageFlagExplainBar } from './ScanPageFlagBadge'
import './scan-review.css'
import './scan-insert.css'

/**
 * Single visibility gate for the [Continue scanning - Book] button.
 * Follows `isBookScanAvailable(capability)` whenever a book capture handler is attached.
 */
export function canShowBookScanAction(
  capability: ScanCapability | null | undefined,
  onScanBook: (() => void) | undefined,
  options?: BookScanAvailabilityOptions,
): boolean {
  return Boolean(onScanBook) && isBookScanAvailable(capability, options)
}

export interface ScanReviewStepProps {
  /** `'normal'` (default) shows output settings & discard bundle; `'insert'` hides them and shows [Cancel]/[Insert]. */
  readonly mode?: 'normal' | 'insert'
  readonly draft: ScanDraftDetail
  /** Thumbnail JPEG base64 map keyed by page ID. */
  readonly thumbnails: Readonly<Record<string, string>>
  readonly capability: ScanCapability | null
  readonly selectedIndex: number
  readonly ocrEnabled: boolean
  /** False when OCR is unavailable on the device or ML Kit was explicitly bypassed. */
  readonly ocrAllowed: boolean
  /** True on iOS 15 where Vision only supports English/numbers. */
  readonly ios15LatinOnly: boolean
  /** True when the user bypassed ML Kit from the Android first-use notice sheet. */
  readonly mlKitBypassed: boolean
  /** True when the OS document scanner can be launched again for [Scan more - Document]. */
  readonly canScanMore: boolean
  readonly busy?: boolean
  readonly errorKey: MobileStringKey | null
  readonly onSelectPage: (index: number) => void
  readonly onOpenPageEditor: (index: number) => void
  readonly onReorderPages: (pageIds: readonly string[]) => void
  readonly onRotatePage: (pageId: string) => void
  readonly onDeletePages: (pageIds: readonly string[]) => void
  readonly onBatchRotatePages: (pageIds: readonly string[]) => void
  readonly onBatchSetLook: (pageIds: readonly string[], look: ScanLook) => void
  readonly onScanMore: () => void
  /** Opens the book camera; when omitted, the Book button stays hidden via `canShowBookScanAction`. */
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
  readonly onDiscardDraft: () => void
  readonly onChangeOcr: (enabled: boolean) => void
  readonly onCancel: () => void
  readonly onCreate: () => void
  /** Output settings panel rendered in normal mode (`ScanOutputOptions`). */
  readonly renderOutputOptions?: () => ReactNode
}

interface PointerDragState {
  readonly fromIndex: number
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  active: boolean
  overIndex: number
}

const POINTER_DRAG_THRESHOLD_PX = 8

const LOOK_ITEMS: readonly { readonly value: ScanLook; readonly labelKey: MobileStringKey }[] = [
  { value: 'original', labelKey: 'scanLookOriginal' },
  { value: 'clear', labelKey: 'scanLookClear' },
  { value: 'gray', labelKey: 'scanLookGray' },
  { value: 'bw', labelKey: 'scanLookBw' },
]

function reorderIdList(pages: readonly ScanDraftPage[], from: number, to: number): string[] {
  const ids = pages.map((p) => p.id)
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return ids
  const [moved] = ids.splice(from, 1)
  if (moved !== undefined) ids.splice(to, 0, moved)
  return ids
}

export function ScanReviewStep({
  mode = 'normal',
  draft,
  thumbnails,
  capability,
  selectedIndex,
  ocrEnabled,
  ocrAllowed,
  ios15LatinOnly,
  mlKitBypassed,
  canScanMore,
  busy = false,
  errorKey,
  onSelectPage,
  onOpenPageEditor,
  onReorderPages,
  onRotatePage,
  onDeletePages,
  onBatchRotatePages,
  onBatchSetLook,
  onScanMore,
  onScanBook,
  onImportPhotos,
  onDiscardDraft,
  onChangeOcr,
  onCancel,
  onCreate,
  renderOutputOptions,
}: ScanReviewStepProps) {
  const { t } = useMobileLocale()
  const isInsertMode = mode === 'insert'
  const pages = draft.pages
  const safeIdx = Math.max(0, Math.min(selectedIndex, pages.length - 1))
  const hasPages = pages.length > 0
  const activePage = hasPages ? pages[safeIdx] : undefined
  const readablePages = pages.filter((p) => !p.damaged)
  const hasReadablePages = readablePages.length > 0

  const [multiSelectMode, setMultiSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set())
  const [batchLookOpen, setBatchLookOpen] = useState(false)
  const [explainedFlagPageId, setExplainedFlagPageId] = useState<string | null>(null)
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const dragFromRef = useRef<number | null>(null)
  const pointerDragRef = useRef<PointerDragState | null>(null)
  const suppressClickRef = useRef(false)
  const itemRefs = useRef(new Map<number, HTMLLIElement>())

  // Drop stale multi-select IDs and exit multi-select when all pages are removed.
  useEffect(() => {
    const validIds = new Set(pages.map((p) => p.id))
    setSelectedIds((prev) => {
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (validIds.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
    if (pages.length === 0) {
      setMultiSelectMode(false)
      setBatchLookOpen(false)
    }
    if (explainedFlagPageId && !validIds.has(explainedFlagPageId)) {
      setExplainedFlagPageId(null)
    }
  }, [explainedFlagPageId, pages])

  const showBookAction = canShowBookScanAction(capability, onScanBook)

  const toggleMultiSelectMode = () => {
    setMultiSelectMode((prev) => {
      if (prev) {
        setSelectedIds(new Set())
        setBatchLookOpen(false)
      }
      return !prev
    })
  }

  const togglePageSelected = (pageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(pageId)) next.delete(pageId)
      else next.add(pageId)
      return next
    })
  }

  const allSelected = hasPages && selectedIds.size === pages.length
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set())
    else setSelectedIds(new Set(pages.map((p) => p.id)))
  }

  const selectedOrderedIds = pages.filter((p) => selectedIds.has(p.id)).map((p) => p.id)
  const selectedReadableIds = pages
    .filter((p) => selectedIds.has(p.id) && !p.damaged)
    .map((p) => p.id)

  const explainedPage = explainedFlagPageId
    ? pages.find((p) => p.id === explainedFlagPageId && p.flags.length > 0)
    : undefined

  const hitTestItemIndex = (clientX: number, clientY: number): number | null => {
    let nearestIndex: number | null = null
    let nearestDistSq = Number.POSITIVE_INFINITY
    for (let i = 0; i < pages.length; i++) {
      const el = itemRefs.current.get(i)
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 0 && r.height <= 0) continue
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return i
      }
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const dSq = (clientX - cx) ** 2 + (clientY - cy) ** 2
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq
        nearestIndex = i
      }
    }
    return nearestIndex
  }

  const handlePointerDown = (
    index: number,
    startedFromHandle: boolean,
    e: ReactPointerEvent<HTMLElement>,
  ) => {
    if (multiSelectMode || busy || pages.length <= 1) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!startedFromHandle && (e.target as HTMLElement | null)?.closest('.scan-flag-badge-btn')) {
      return
    }
    if (startedFromHandle) {
      e.preventDefault()
      e.stopPropagation()
      e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    pointerDragRef.current = {
      fromIndex: index,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: startedFromHandle,
      overIndex: index,
    }
    if (startedFromHandle) {
      setDragFromIndex(index)
      setDragOverIndex(index)
    }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const state = pointerDragRef.current
    if (!state || state.pointerId !== e.pointerId) return
    if (!state.active) {
      const dist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY)
      if (dist < POINTER_DRAG_THRESHOLD_PX) return
      state.active = true
      e.currentTarget.setPointerCapture?.(e.pointerId)
      setDragFromIndex(state.fromIndex)
    }
    const hit = hitTestItemIndex(e.clientX, e.clientY)
    if (hit !== null && hit !== state.overIndex) {
      state.overIndex = hit
      setDragOverIndex(hit)
    }
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const state = pointerDragRef.current
    if (!state || state.pointerId !== e.pointerId) return
    pointerDragRef.current = null
    setDragFromIndex(null)
    setDragOverIndex(null)
    if (!state.active) return
    suppressClickRef.current = true
    setTimeout(() => {
      suppressClickRef.current = false
    }, 0)
    if (state.overIndex !== state.fromIndex) {
      const nextIds = reorderIdList(pages, state.fromIndex, state.overIndex)
      onReorderPages(nextIds)
      onSelectPage(state.overIndex)
    }
  }

  const handlePointerCancel = (e: ReactPointerEvent<HTMLElement>) => {
    const state = pointerDragRef.current
    if (!state || state.pointerId !== e.pointerId) return
    pointerDragRef.current = null
    setDragFromIndex(null)
    setDragOverIndex(null)
  }

  const handleDragStart = (index: number, e: DragEvent<HTMLLIElement>) => {
    if (multiSelectMode || busy || pointerDragRef.current?.active) {
      e.preventDefault()
      return
    }
    dragFromRef.current = index
    setDragFromIndex(index)
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(index))
    }
  }

  const handleDragOver = (index: number, e: DragEvent<HTMLLIElement>) => {
    if (dragFromRef.current === null) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    if (dragOverIndex !== index) setDragOverIndex(index)
  }

  const handleDrop = (targetIndex: number, e: DragEvent<HTMLLIElement>) => {
    e.preventDefault()
    const fromIndex = dragFromRef.current
    dragFromRef.current = null
    setDragFromIndex(null)
    setDragOverIndex(null)
    if (fromIndex === null || fromIndex === targetIndex) return
    const nextIds = reorderIdList(pages, fromIndex, targetIndex)
    onReorderPages(nextIds)
    onSelectPage(targetIndex)
  }

  const handleDragEnd = () => {
    dragFromRef.current = null
    setDragFromIndex(null)
    setDragOverIndex(null)
  }

  const moveSelectedBy = (delta: -1 | 1) => {
    const target = safeIdx + delta
    if (target < 0 || target >= pages.length) return
    const nextIds = reorderIdList(pages, safeIdx, target)
    onReorderPages(nextIds)
    onSelectPage(target)
  }

  const insertOcrSwitch = resolveScanOcrSwitchState({
    format: 'pdf',
    ocrEnabled,
    ocrAllowed,
    ios15LatinOnly,
    mlKitBypassed,
    insertMode: true,
  })

  return (
    <div
      className="scan-review"
      data-testid={isInsertMode ? 'scan-insert-review-step' : 'scan-review-step'}
    >
      <section
        className="scan-pages-section"
        aria-label={t('scanPagesHeading', { n: pages.length })}
      >
        <div className="scan-pages-header">
          <div className="scan-pages-header-left">
            <h2 className="mobile-section-title">{t('scanPagesHeading', { n: pages.length })}</h2>
            {hasPages && (
              <Button
                variant="ghost"
                pressed={multiSelectMode}
                icon={<ScanMultiSelectIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={toggleMultiSelectMode}
                data-testid="scan-multiselect-toggle"
              >
                {t(multiSelectMode ? 'scanMultiSelectDone' : 'scanMultiSelect')}
              </Button>
            )}
          </div>
          <div className="scan-pages-add-actions">
            {canScanMore && (
              <Button
                variant="secondary"
                icon={<ScanCameraIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={onScanMore}
                data-testid="scan-add-more"
              >
                {t('scanAddDocument')}
              </Button>
            )}
            {showBookAction && onScanBook && (
              <Button
                variant="secondary"
                icon={<ScanBookIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={onScanBook}
                data-testid="scan-add-book"
              >
                {t('scanAddBook')}
              </Button>
            )}
            <Button
              variant="ghost"
              icon={<ScanPhotoIcon size={iconPx('s')} />}
              disabled={busy}
              onClick={onImportPhotos}
              data-testid="scan-add-photos"
            >
              {t('scanAddPhotos')}
            </Button>
          </div>
        </div>

        {draft.hasDamagedPages && (
          <InlineNotice
            tone="warning"
            message={t('scanDamagedPagesNotice')}
            testId="scan-damaged-pages-notice"
          />
        )}

        <ul className="scan-thumb-list" data-testid="scan-thumb-list">
          {pages.map((page, index) => {
            const isSelected = index === safeIdx
            const isMultiSelected = selectedIds.has(page.id)
            const pageNo = index + 1
            const thumbBase64 = thumbnails[page.id]
            const itemClasses = ['scan-thumb-item']
            if (dragFromIndex === index) itemClasses.push('is-dragging')
            if (dragOverIndex === index && dragFromIndex !== index) {
              itemClasses.push('is-drop-target')
            }

            return (
              <li
                key={page.id}
                ref={(el) => {
                  if (el) itemRefs.current.set(index, el)
                  else itemRefs.current.delete(index)
                }}
                className={itemClasses.join(' ')}
                draggable={!multiSelectMode && !busy}
                onPointerDown={(e) => handlePointerDown(index, false, e)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onDragStart={(e) => handleDragStart(index, e)}
                onDragOver={(e) => handleDragOver(index, e)}
                onDrop={(e) => handleDrop(index, e)}
                onDragEnd={handleDragEnd}
                data-testid={`scan-thumb-item-${index}`}
              >
                <button
                  type="button"
                  className="scan-thumb-btn"
                  aria-current={!multiSelectMode && isSelected ? 'true' : undefined}
                  aria-pressed={multiSelectMode ? isMultiSelected : undefined}
                  aria-label={t(
                    (multiSelectMode ? isMultiSelected : isSelected)
                      ? 'scanPageSelected'
                      : 'scanPageLabel',
                    { n: pageNo },
                  )}
                  data-damaged={page.damaged ? 'true' : undefined}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false
                      return
                    }
                    if (multiSelectMode) {
                      togglePageSelected(page.id)
                      return
                    }
                    onSelectPage(index)
                    if (!page.damaged) {
                      onOpenPageEditor(index)
                    }
                  }}
                  data-testid={`scan-thumb-${index}`}
                >
                  {multiSelectMode && (
                    <span className="scan-thumb-check" aria-hidden="true">
                      {isMultiSelected && <ScanCheckIcon size={iconPx('s')} />}
                    </span>
                  )}
                  <span className="scan-thumb-frame">
                    {page.damaged ? (
                      <span className="scan-thumb-damaged">
                        <ScanWarningIcon size={iconPx('l')} />
                        <span className="scan-thumb-damaged-label">
                          {t('scanPageDamagedLabel')}
                        </span>
                      </span>
                    ) : thumbBase64 ? (
                      <img
                        src={`data:image/jpeg;base64,${thumbBase64}`}
                        alt=""
                        className="scan-thumb-img"
                        data-rot={page.settings.rotation90}
                      />
                    ) : (
                      <span className="scan-thumb-placeholder" aria-hidden="true">
                        {pageNo}
                      </span>
                    )}
                  </span>
                  <span className="scan-thumb-caption">{t('scanPageLabel', { n: pageNo })}</span>
                </button>

                {!multiSelectMode && pages.length > 1 && (
                  <span
                    className="scan-thumb-drag-handle"
                    aria-hidden="true"
                    onPointerDown={(e) => handlePointerDown(index, true, e)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                    data-testid={`scan-thumb-drag-handle-${index}`}
                  >
                    <ScanDragHandleIcon size={iconPx('s')} />
                  </span>
                )}

                {!multiSelectMode && !page.damaged && page.flags.length > 0 && (
                  <ScanPageFlagBadge
                    flags={page.flags}
                    pageIndex={index}
                    active={explainedFlagPageId === page.id}
                    onToggle={() =>
                      setExplainedFlagPageId((cur) => (cur === page.id ? null : page.id))
                    }
                  />
                )}
              </li>
            )
          })}
        </ul>

        {explainedPage && <ScanPageFlagExplainBar flags={explainedPage.flags} />}

        {hasPages && multiSelectMode && (
          <div className="scan-batch-bar" data-testid="scan-batch-toolbar">
            <div className="scan-batch-bar-top">
              <span className="scan-batch-count">
                {t('scanMultiSelectCount', { n: selectedOrderedIds.length })}
              </span>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={toggleSelectAll}
                data-testid="scan-batch-select-all"
              >
                {t(allSelected ? 'scanDeselectAll' : 'scanSelectAll')}
              </Button>
            </div>
            <div className="scan-batch-actions">
              <Button
                variant="secondary"
                icon={<ScanRotateIcon size={iconPx('s')} />}
                disabled={busy || selectedReadableIds.length === 0}
                onClick={() => onBatchRotatePages(selectedReadableIds)}
                data-testid="scan-batch-rotate"
              >
                {t('scanBatchRotate')}
              </Button>
              <Button
                variant="secondary"
                pressed={batchLookOpen}
                icon={<ScanLookIcon size={iconPx('s')} />}
                disabled={busy || selectedReadableIds.length === 0}
                onClick={() => setBatchLookOpen((v) => !v)}
                data-testid="scan-batch-look"
              >
                {t('scanBatchLook')}
              </Button>
              <Button
                variant="danger"
                icon={<ScanDeleteIcon size={iconPx('s')} />}
                disabled={busy || selectedOrderedIds.length === 0}
                onClick={() => {
                  onDeletePages(selectedOrderedIds)
                  setSelectedIds(new Set())
                  setBatchLookOpen(false)
                }}
                data-testid="scan-batch-delete"
              >
                {t('scanBatchDelete')}
              </Button>
            </div>
            {batchLookOpen && selectedReadableIds.length > 0 && (
              <div className="scan-batch-look-row" data-testid="scan-batch-look-options">
                {LOOK_ITEMS.map(({ value, labelKey }) => (
                  <Button
                    key={value}
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      onBatchSetLook(selectedReadableIds, value)
                      setBatchLookOpen(false)
                    }}
                    data-testid={`scan-batch-look-${value}`}
                  >
                    {t(labelKey)}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {hasPages && !multiSelectMode && activePage && (
          <div className="scan-page-toolbar" data-testid="scan-page-toolbar">
            <IconButton
              label={t('scanMovePrev')}
              disabled={busy || safeIdx <= 0}
              onClick={() => moveSelectedBy(-1)}
              icon={<ScanMovePrevIcon size={iconPx('m')} />}
              data-testid="scan-page-move-prev"
            />
            <IconButton
              label={t('scanMoveNext')}
              disabled={busy || safeIdx >= pages.length - 1}
              onClick={() => moveSelectedBy(1)}
              icon={<ScanMoveNextIcon size={iconPx('m')} />}
              data-testid="scan-page-move-next"
            />
            <IconButton
              label={t('scanEditPage')}
              disabled={busy || activePage.damaged}
              onClick={() => onOpenPageEditor(safeIdx)}
              icon={<ScanEditPageIcon size={iconPx('m')} />}
              data-testid="scan-page-edit"
            />
            <IconButton
              label={t('scanRotatePage')}
              disabled={busy || activePage.damaged}
              onClick={() => onRotatePage(activePage.id)}
              icon={<ScanRotateIcon size={iconPx('m')} />}
              data-testid="scan-page-rotate"
            />
            <IconButton
              label={t('scanDeletePage')}
              disabled={busy}
              onClick={() => onDeletePages([activePage.id])}
              icon={<ScanDeleteIcon size={iconPx('m')} />}
              data-testid="scan-page-delete"
            />
          </div>
        )}
      </section>

      <section className="scan-options-section">
        {isInsertMode ? (
          <>
            <div className="mobile-set-card">
              <SwitchRow
                title={t('scanOcrTitle')}
                hint={t(insertOcrSwitch.hintKey)}
                checked={insertOcrSwitch.checked}
                disabled={insertOcrSwitch.disabled || busy}
                onChange={onChangeOcr}
                testId="scan-ocr-switch"
              />
            </div>

            <p className="scan-insert-hint" data-testid="scan-insert-page-size-hint">
              {t('scanInsertPageSizeHint')}
            </p>
          </>
        ) : (
          renderOutputOptions?.()
        )}

        {errorKey && (
          <InlineNotice tone="warning" message={t(errorKey)} testId="scan-review-error" />
        )}

        {!isInsertMode && (
          <div className="scan-review-danger-row">
            <Button
              variant="danger"
              disabled={busy}
              onClick={onDiscardDraft}
              data-testid="scan-discard-draft"
            >
              {t('scanDiscardDraft')}
            </Button>
          </div>
        )}
      </section>

      <StickyActions testId={isInsertMode ? 'scan-insert-actions' : 'scan-review-actions'}>
        <Button
          variant="secondary"
          onClick={onCancel}
          data-testid={isInsertMode ? 'scan-insert-cancel' : 'scan-review-cancel'}
        >
          {t(isInsertMode ? 'scanNoticeCancel' : 'scanClose')}
        </Button>
        <Button
          variant="primary"
          disabled={busy || !hasReadablePages}
          onClick={onCreate}
          data-testid={isInsertMode ? 'scan-insert-confirm' : 'scan-review-create'}
        >
          {t(isInsertMode ? 'scanInsertAction' : 'scanCreate')}
        </Button>
      </StickyActions>
    </div>
  )
}
