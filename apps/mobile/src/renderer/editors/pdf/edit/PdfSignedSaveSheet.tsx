// Writing over a certificate-signed PDF (PC: signature-guard.ts): the signature stops
// being valid, so the person decides first. Closing the sheet leaves the file alone.
import type { Params } from '@genoffice/i18n'
import { Button } from '../../../ds'
import { Sheet } from '../../../components/Sheet'
import type { MobileStringKey } from '../../../i18n/strings'
import type { PdfSignedWriteChoice } from './types'

export function PdfSignedSaveSheet({
  open,
  canCopy,
  t,
  onChoose,
  onCancel,
}: {
  readonly open: boolean
  /** Save As is offered; a page import writes the open file only, so it has no copy. */
  readonly canCopy: boolean
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onChoose: (choice: PdfSignedWriteChoice) => void
  readonly onCancel: () => void
}) {
  return (
    <Sheet
      open={open}
      title={t('pdfEditSignedTitle')}
      closeLabel={t('cancel')}
      onClose={onCancel}
      testId="pdf-signed-save-sheet"
    >
      <div className="mobile-choice-sheet">
        <p className="m-pdf-edit-hint">{t('pdfEditSignedHint')}</p>
        <div className="mobile-row-actions">
          <Button
            type="button"
            variant={canCopy ? 'secondary' : 'primary'}
            onClick={() => onChoose('overwrite')}
            data-testid="pdf-signed-save-overwrite"
          >
            {t('pdfEditSignedOverwrite')}
          </Button>
          {canCopy ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => onChoose('copy')}
              data-testid="pdf-signed-save-copy"
            >
              {t('saveAs')}
            </Button>
          ) : null}
        </div>
      </div>
    </Sheet>
  )
}
