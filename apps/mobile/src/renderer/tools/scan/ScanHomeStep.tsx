/**
 * Scan home screen (spec section 4.1, section 10):
 *   - Entry actions: [Document] (OS scanner), [Book] (gated by `canShowScanHomeBookAction`
 *     and device book availability), and [Import from photos].
 *   - In-progress scan bundles list: name, page count, modified time, first-page thumbnail,
 *     "Exported" badge, tap to open review (or focus existing view), and row menu [Delete]
 *     with permanent deletion confirmation.
 */
import { htmlLang, type Lang } from '@genoffice/i18n'
import type { ScanCapability, ScanDraftSummary } from '@genoffice/mobile-bridge/scan'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { ScanDeleteIcon, ScanDocumentIcon, ScanPhotoIcon } from '../../components/icons/scan'
import { ScanMoreIcon } from '../../components/icons/scanHome'
import { ScanBookIcon } from '../../components/icons/scanReview'
import { Button, EmptyState, IconButton, SettingsGroup, Spinner, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { ConfirmDialog } from '../flow/ConfirmDialog'
import { isBookScanAvailable, type BookScanAvailabilityOptions } from './bookAvailability'
import './scan-home.css'

/**
 * Single compile-time gate for the [Book] button on the scan home screen.
 * Enabled once the book camera bridge is wired so visibility follows `isBookScanAvailable`.
 */
export const SCAN_HOME_BOOK_CAMERA_READY = true

export interface ScanHomeBookGateOptions extends BookScanAvailabilityOptions {
  /** Test override for `SCAN_HOME_BOOK_CAMERA_READY`. */
  readonly bookCameraReady?: boolean
}

/**
 * Single visibility gate for the scan home [Book] button.
 * Requires the camera-wired gate, a non-null handler, and device book availability.
 */
export function canShowScanHomeBookAction(
  capability: ScanCapability | null | undefined,
  onScanBook: (() => void) | undefined,
  options?: ScanHomeBookGateOptions,
): boolean {
  const ready = options?.bookCameraReady ?? SCAN_HOME_BOOK_CAMERA_READY
  return ready && Boolean(onScanBook) && isBookScanAvailable(capability, options)
}

function formatModifiedTime(timestamp: number, lang: Lang): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  try {
    return new Intl.DateTimeFormat(htmlLang(lang), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(timestamp))
  } catch {
    return new Date(timestamp).toLocaleString()
  }
}

export interface ScanHomeStepProps {
  readonly capability: ScanCapability | null
  readonly drafts: readonly ScanDraftSummary[]
  readonly loadingDrafts: boolean
  /** True on Android when the user declined Google scanner's first-use notice (spec 4.1). */
  readonly mlKitDeclined: boolean
  readonly busy?: boolean
  /** Test override passed through to `canShowScanHomeBookAction`. */
  readonly bookCameraReady?: boolean
  readonly onScanDocument: () => void
  /** Opens the book camera; hidden when omitted or unavailable via `canShowScanHomeBookAction`. */
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
  readonly onOpenDraft: (draft: ScanDraftSummary) => void
  readonly onDeleteDraft: (draft: ScanDraftSummary) => void
}

export function ScanHomeStep({
  capability,
  drafts,
  loadingDrafts,
  mlKitDeclined,
  busy = false,
  bookCameraReady,
  onScanDocument,
  onScanBook,
  onImportPhotos,
  onOpenDraft,
  onDeleteDraft,
}: ScanHomeStepProps) {
  const { t, lang } = useMobileLocale()
  const [menuDraft, setMenuDraft] = useState<ScanDraftSummary | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ScanDraftSummary | null>(null)

  const showBook = canShowScanHomeBookAction(capability, onScanBook, { bookCameraReady })

  return (
    <div className="scan-home" data-testid="scan-home-step">
      <div className="scan-home-actions" data-testid="scan-home-actions">
        <Button
          variant="primary"
          disabled={busy}
          onClick={onScanDocument}
          data-testid="scan-home-doc"
        >
          <ScanDocumentIcon size={iconPx('m')} />
          <span>{t('scanHomeActionDocument')}</span>
        </Button>

        {showBook && onScanBook && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onScanBook}
            data-testid="scan-home-book"
          >
            <ScanBookIcon size={iconPx('m')} />
            <span>{t('scanHomeActionBook')}</span>
          </Button>
        )}

        <Button
          variant="secondary"
          disabled={busy}
          onClick={onImportPhotos}
          data-testid="scan-home-photos"
        >
          <ScanPhotoIcon size={iconPx('m')} />
          <span>{t('scanHomeActionPhotos')}</span>
        </Button>
      </div>

      {mlKitDeclined && (
        <p className="scan-home-declined-hint" data-testid="scan-home-mlkit-declined-hint">
          {t('scanHomeMlKitDeclinedHint')}
        </p>
      )}

      <SettingsGroup title={t('scanHomeDraftsHeading')} testId="scan-home-drafts-group">
        {loadingDrafts ? (
          <div className="scan-loading" data-testid="scan-home-drafts-loading">
            <Spinner label={t('scanHomeDraftsHeading')} />
          </div>
        ) : drafts.length === 0 ? (
          <div className="scan-home-empty" data-testid="scan-home-empty">
            <EmptyState
              icon={<ScanDocumentIcon size={iconPx('xl')} />}
              title={t('scanHomeEmptyTitle')}
              body={t('scanHomeEmptyBody')}
            />
          </div>
        ) : (
          <ul className="scan-draft-list" data-testid="scan-home-draft-list">
            {drafts.map((draft) => {
              const updatedText = formatModifiedTime(draft.updatedAt, lang)
              const pageText = t('scanHomeDraftPages', { n: draft.pageCount })
              const metaText = updatedText ? `${pageText} · ${updatedText}` : pageText
              return (
                <li
                  key={draft.id}
                  className="scan-draft-row"
                  data-testid={`scan-draft-row-${draft.id}`}
                >
                  <button
                    type="button"
                    className="scan-draft-row-main"
                    disabled={busy}
                    onClick={() => onOpenDraft(draft)}
                    data-testid={`scan-draft-open-${draft.id}`}
                  >
                    <span className="scan-draft-thumb" aria-hidden="true">
                      {draft.thumbBase64 ? (
                        <img
                          className="scan-draft-thumb-img"
                          src={`data:image/jpeg;base64,${draft.thumbBase64}`}
                          alt=""
                        />
                      ) : (
                        <ScanDocumentIcon size={iconPx('m')} />
                      )}
                    </span>
                    <span className="scan-draft-text">
                      <span className="scan-draft-title-line">
                        <span className="scan-draft-name">{draft.name}</span>
                        {draft.exportedAt !== undefined && (
                          <span
                            className="scan-draft-exported-badge"
                            data-testid={`scan-draft-exported-${draft.id}`}
                          >
                            {t('scanHomeDraftExported')}
                          </span>
                        )}
                      </span>
                      <span className="scan-draft-meta">{metaText}</span>
                    </span>
                  </button>
                  <IconButton
                    label={t('scanHomeDraftMenu', { name: draft.name })}
                    icon={<ScanMoreIcon size={iconPx('m')} />}
                    disabled={busy}
                    onClick={() => setMenuDraft(draft)}
                    data-testid={`scan-draft-menu-${draft.id}`}
                  />
                </li>
              )
            })}
          </ul>
        )}
      </SettingsGroup>

      <Sheet
        open={menuDraft !== null}
        title={menuDraft?.name ?? ''}
        closeLabel={t('scanNoticeCancel')}
        onClose={() => setMenuDraft(null)}
        initialDetent="auto"
        testId="scan-draft-menu-sheet"
      >
        <div className="mobile-menu-stack">
          {menuDraft && (
            <button
              type="button"
              className="mobile-menu-row-btn mobile-btn-danger-text"
              data-testid="scan-draft-menu-delete"
              onClick={() => {
                const target = menuDraft
                setMenuDraft(null)
                setConfirmDelete(target)
              }}
            >
              <ScanDeleteIcon size={iconPx('m')} />
              <span>{t('scanHomeDraftDelete')}</span>
            </button>
          )}
        </div>
      </Sheet>

      {confirmDelete && (
        <ConfirmDialog
          testId="scan-draft-delete-confirm"
          message={t('scanHomeDraftDeleteConfirm', { name: confirmDelete.name })}
          cancelLabel={t('scanNoticeCancel')}
          actionLabel={t('scanHomeDraftDelete')}
          danger
          onCancel={() => setConfirmDelete(null)}
          onAction={() => {
            const target = confirmDelete
            setConfirmDelete(null)
            onDeleteDraft(target)
          }}
        />
      )}
    </div>
  )
}
