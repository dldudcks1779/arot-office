import { Button, iconPx } from '../ds'
import { useMobileLocale, type MobileStringKey } from '../i18n'
import { formatBytes } from '../tools/flow/format'
import { IconSave, IconShare } from './MobileIcons'
import { Sheet } from './Sheet'
import './pdfExport.css'

export interface PdfExportResultSheetProps {
  /** The PDF's file name (the document's name ending in .pdf). */
  readonly fileName: string
  readonly sizeBytes: number
  /** A non-fatal note of the maker (e.g. glyphs drawn with a stand-in). */
  readonly noticeKey?: MobileStringKey
  /** A share or save is on its way: both buttons wait. */
  readonly busy: boolean
  onShare(): void
  onSave(): void
  /** Closing drops the PDF, without asking. */
  onClose(): void
}

/** The made PDF, held in memory while this sheet is open, with [Share] and [Save]. */
export function PdfExportResultSheet({
  fileName,
  sizeBytes,
  noticeKey,
  busy,
  onShare,
  onSave,
  onClose,
}: PdfExportResultSheetProps) {
  const { t, lang } = useMobileLocale()
  return (
    <Sheet
      open
      title={t('homePdfResultTitle')}
      closeLabel={t('homePdfResultClose')}
      onClose={onClose}
      initialDetent="auto"
      testId="pdf-export-result-sheet"
    >
      <div className="mobile-pdf-export-result" aria-busy={busy ? 'true' : undefined}>
        <p className="mobile-pdf-export-result-name" data-testid="pdf-export-result-name">
          {fileName}
        </p>
        <p className="mobile-muted" data-testid="pdf-export-result-size">
          {formatBytes(sizeBytes, lang)}
        </p>
        {noticeKey && (
          <p className="mobile-muted" data-testid="pdf-export-result-notice">
            {t(noticeKey)}
          </p>
        )}
        <div className="mobile-pdf-export-result-actions">
          <Button
            wide
            icon={<IconShare size={iconPx('m')} />}
            disabled={busy}
            onClick={onShare}
            data-testid="pdf-export-share"
          >
            {t('share')}
          </Button>
          <Button
            wide
            variant="primary"
            icon={<IconSave size={iconPx('m')} />}
            disabled={busy}
            onClick={onSave}
            data-testid="pdf-export-save"
          >
            {t('save')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
