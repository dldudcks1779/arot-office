/**
 * Start screen for PDF editor "Scan to insert" (spec §3, §8).
 *
 * Offers [Document], [Book] (only when available via the shared single gate), and
 * [Import from photos]. Never displays the in-progress draft list because insert mode
 * uses an ephemeral hidden temporary draft.
 */
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'
import { ScanDocumentIcon, ScanPhotoIcon } from '../../components/icons/scan'
import { ScanBookIcon } from '../../components/icons/scanReview'
import { Button, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { canShowScanHomeBookAction } from './ScanHomeStep'
import './scan-home.css'
import './scan-insert.css'

export interface ScanInsertStartStepProps {
  readonly capability: ScanCapability | null
  readonly mlKitDeclined: boolean
  readonly busy?: boolean
  readonly bookCameraReady?: boolean
  readonly onScanDocument: () => void
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
}

export function ScanInsertStartStep({
  capability,
  mlKitDeclined,
  busy = false,
  bookCameraReady,
  onScanDocument,
  onScanBook,
  onImportPhotos,
}: ScanInsertStartStepProps) {
  const { t } = useMobileLocale()
  const showBook = canShowScanHomeBookAction(capability, onScanBook, { bookCameraReady })

  return (
    <div className="scan-home" data-testid="scan-insert-start-step">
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

      <p className="scan-insert-hint" data-testid="scan-insert-start-hint">
        {t('scanInsertStartHint')}
      </p>
    </div>
  )
}
