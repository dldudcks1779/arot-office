/**
 * Fallback view when camera permission is denied, the device does not support the OS
 * document scanner, or first-run offline setup blocks scanner download (design doc 3.2).
 *
 * Always provides [Import from photos] as the primary action and never pushes the user
 * to the OS Settings app (design system 5.14, Apple 5.1.1).
 */
import type { ScanUnavailableReason } from '@genoffice/mobile-bridge/scan'
import { ScanDocumentIcon } from '../../components/icons/scan'
import { Button, EmptyState, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

export type ScanFallbackKind = ScanUnavailableReason | 'offlineScanner'

export interface ScanUnavailableViewProps {
  readonly reason: ScanFallbackKind
  readonly onImportPhotos: () => void
  readonly onRetry?: () => void
}

function copyFor(reason: ScanFallbackKind): {
  readonly title: MobileStringKey
  readonly body: MobileStringKey
  readonly canRetry: boolean
} {
  switch (reason) {
    case 'permissionDenied':
      return {
        title: 'scanUnavailablePermissionTitle',
        body: 'scanUnavailablePermissionBody',
        canRetry: false,
      }
    case 'noGooglePlayServices':
      return {
        title: 'scanUnavailableDeviceTitle',
        body: 'scanUnavailableNoGms',
        canRetry: false,
      }
    case 'lowMemory':
      return {
        title: 'scanUnavailableDeviceTitle',
        body: 'scanUnavailableLowMemory',
        canRetry: false,
      }
    case 'noCamera':
      return {
        title: 'scanUnavailableDeviceTitle',
        body: 'scanUnavailableNoCamera',
        canRetry: false,
      }
    case 'offlineScanner':
      return {
        title: 'scanUnavailableOfflineTitle',
        body: 'scanUnavailableOfflineBody',
        canRetry: true,
      }
    default:
      return {
        title: 'scanUnavailableDeviceTitle',
        body: 'scanUnavailableGeneric',
        canRetry: false,
      }
  }
}

export function ScanUnavailableView({ reason, onImportPhotos, onRetry }: ScanUnavailableViewProps) {
  const { t } = useMobileLocale()
  const copy = copyFor(reason)
  return (
    <div className="scan-unavailable" data-testid="scan-unavailable-view" data-reason={reason}>
      <EmptyState
        icon={<ScanDocumentIcon size={iconPx('xl')} />}
        title={t(copy.title)}
        body={t(copy.body)}
        action={
          <Button variant="primary" onClick={onImportPhotos} data-testid="scan-fallback-import">
            {t('scanNoticeImportPhotos')}
          </Button>
        }
        secondaryAction={
          copy.canRetry && onRetry ? (
            <Button variant="secondary" onClick={onRetry} data-testid="scan-fallback-retry">
              {t('scanRetry')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}
