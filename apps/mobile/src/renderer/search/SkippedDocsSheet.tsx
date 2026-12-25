import type { MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import type { SkipReason, SkippedDoc } from '@genoffice/mobile-bridge/search'
import { DocTypeIcon, IconFileText } from '../components/MobileIcons'
import { Sheet } from '../components/Sheet'
import { Button, iconPx } from '../ds'
import { useMobileLocale } from '../i18n'
import type { MobileStringKey } from '../i18n/strings'

const SKIP_REASON_KEYS: Record<SkipReason, MobileStringKey> = {
  scanned_pdf: 'docSearchSkipScannedPdf',
  encrypted: 'docSearchSkipEncrypted',
  distribution: 'docSearchSkipDistribution',
  cloud_only: 'docSearchSkipCloudOnly',
  too_large: 'docSearchSkipTooLarge',
  corrupt: 'docSearchSkipCorrupt',
  unsupported: 'docSearchSkipUnsupported',
  read_error: 'docSearchSkipReadError',
}

export interface SkippedDocsSheetProps {
  readonly open: boolean
  readonly skipped: readonly SkippedDoc[]
  readonly onClose: () => void
  readonly onOpenDoc: (docId: string) => void
}

export function SkippedDocsSheet({ open, skipped, onClose, onOpenDoc }: SkippedDocsSheetProps) {
  const { t } = useMobileLocale()

  return (
    <Sheet
      open={open}
      title={t('docSearchSkippedTitle')}
      closeLabel={t('cancel')}
      onClose={onClose}
    >
      {skipped.length === 0 ? (
        <p className="mobile-muted">{t('docSearchSkippedEmpty')}</p>
      ) : (
        <ul className="doc-search-skipped-list" data-testid="doc-search-skipped-list">
          {skipped.map((item) => (
            <li key={item.docId} className="doc-search-skipped-row">
              {item.format ? (
                <DocTypeIcon format={item.format as MobileDocFormat} size={28} />
              ) : (
                <IconFileText size={iconPx('l')} />
              )}
              <div className="doc-search-skipped-info">
                <span className="doc-search-doc-name">{item.name}</span>
                <span className="doc-search-skipped-reason">
                  {t(SKIP_REASON_KEYS[item.reason])}
                  {item.relativePath ? ` · ${item.relativePath}` : ''}
                </span>
              </div>
              {item.canOpen && (
                <Button
                  data-testid={`doc-search-skipped-open-${item.docId}`}
                  onClick={() => onOpenDoc(item.docId)}
                >
                  {t('docSearchOpenFile')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
