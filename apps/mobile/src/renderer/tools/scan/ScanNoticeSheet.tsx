/**
 * Android first-use ML Kit notice sheet (decision 0194, design doc 3.2).
 *
 * Explains that scanned photos and recognized text stay strictly on the device, while
 * Google ML Kit on Android sends diagnostic and usage metrics to Google, and offers
 * an immediate ML-Kit-free [Import from photos] path as well as [Cancel].
 */
import { Button } from '../../ds'
import { Sheet } from '../../components/Sheet'
import { useMobileLocale } from '../../i18n'

export interface ScanNoticeSheetProps {
  readonly open: boolean
  readonly onStartScan: () => void
  readonly onImportPhotos: () => void
  readonly onCancel: () => void
}

export function ScanNoticeSheet({
  open,
  onStartScan,
  onImportPhotos,
  onCancel,
}: ScanNoticeSheetProps) {
  const { t } = useMobileLocale()
  return (
    <Sheet
      open={open}
      title={t('scanNoticeTitle')}
      closeLabel={t('scanNoticeCancel')}
      onClose={onCancel}
      initialDetent="auto"
      testId="scan-notice-sheet"
    >
      <div className="scan-notice-body">
        <p className="scan-notice-text" data-testid="scan-notice-text">
          {t('scanNoticeBody')}
        </p>
        <div className="scan-notice-actions">
          <Button variant="primary" onClick={onStartScan} data-testid="scan-notice-start">
            {t('scanNoticeStart')}
          </Button>
          <Button variant="secondary" onClick={onImportPhotos} data-testid="scan-notice-import">
            {t('scanNoticeImportPhotos')}
          </Button>
          <Button variant="ghost" onClick={onCancel} data-testid="scan-notice-cancel">
            {t('scanNoticeCancel')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
