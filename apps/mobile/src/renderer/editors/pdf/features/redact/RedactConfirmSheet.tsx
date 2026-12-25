// Irreversible confirmation sheet for V7 PDF permanent redaction:
// - Displays page & region count and irreversibility warning
// - Proactively reports any redacted terms found in /Info, XMP, /Outlines, and
//   lists embedded attachment counts (Q2)
// - Clearly explains Q1 save behavior (new {name}-redacted.pdf vs in-place copy)
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import { Button, InlineNotice, StickyActions } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { ResidualChannelKind, ResidualScanReport } from './residualScan'

const CHANNEL_LABEL_KEY: Readonly<Record<ResidualChannelKind, MobileStringKey>> = {
  title: 'pdfRedactChannelTitle',
  author: 'pdfRedactChannelAuthor',
  subject: 'pdfRedactChannelSubject',
  keywords: 'pdfRedactChannelKeywords',
  creator: 'pdfRedactChannelCreator',
  producer: 'pdfRedactChannelProducer',
  xmp: 'pdfRedactChannelXmp',
  outline: 'pdfRedactChannelOutline',
}

export interface RedactConfirmSheetProps {
  readonly open: boolean
  readonly markCount: number
  readonly pageCount: number
  readonly isRedactedCopy: boolean
  readonly suggestedCopyName: string
  readonly residualReport: ResidualScanReport | null
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onConfirm: () => void
  readonly onCancel: () => void
}

export function RedactConfirmSheet({
  open,
  markCount,
  pageCount,
  isRedactedCopy,
  suggestedCopyName,
  residualReport,
  t,
  onConfirm,
  onCancel,
}: RedactConfirmSheetProps) {
  // Group matched channels by term so each remaining string produces one clear warning line.
  const termWarnings = (() => {
    if (!residualReport || residualReport.matches.length === 0) return []
    const byTerm = new Map<string, ResidualChannelKind[]>()
    for (const match of residualReport.matches) {
      const list = byTerm.get(match.term)
      if (list) {
        if (!list.includes(match.channel)) list.push(match.channel)
      } else {
        byTerm.set(match.term, [match.channel])
      }
    }
    return [...byTerm.entries()].map(([term, channels]) => ({
      term,
      channels: channels.map((c) => t(CHANNEL_LABEL_KEY[c])).join(', '),
    }))
  })()

  return (
    <Sheet
      open={open}
      title={t('pdfRedactConfirmTitle')}
      closeLabel={t('cancel')}
      onClose={onCancel}
      initialDetent="auto"
      testId="pdf-redact-confirm-sheet"
    >
      <div
        className="m-pdf-redact-sheet-body"
        role="alertdialog"
        aria-label={t('pdfRedactConfirmTitle')}
      >
        <p className="m-pdf-redact-summary" data-testid="pdf-redact-confirm-summary">
          {t('pdfRedactConfirmSummary', { pages: pageCount, count: markCount })}
        </p>

        <InlineNotice
          tone="warning"
          message={t('pdfRedactConfirmIrreversible')}
          testId="pdf-redact-confirm-warning"
        />

        <div className="m-pdf-redact-residual-box" data-testid="pdf-redact-confirm-residual">
          <p className="m-pdf-redact-note">{t('pdfRedactConfirmResidualGeneral')}</p>
          {termWarnings.map((w) => (
            <p
              key={w.term}
              className="m-pdf-redact-residual-alert"
              role="alert"
              data-testid="pdf-redact-residual-hit"
            >
              {t('pdfRedactConfirmResidualFound', { channels: w.channels, term: w.term })}
            </p>
          ))}
          {residualReport && residualReport.attachmentCount > 0 && (
            <p
              className="m-pdf-redact-residual-alert"
              role="alert"
              data-testid="pdf-redact-residual-attachments"
            >
              {t('pdfRedactConfirmAttachments', { count: residualReport.attachmentCount })}
            </p>
          )}
        </div>

        <p className="m-pdf-redact-note" data-testid="pdf-redact-confirm-save-mode">
          {isRedactedCopy
            ? t('pdfRedactConfirmSaveInPlace')
            : t('pdfRedactConfirmSaveNew', { name: suggestedCopyName })}
        </p>

        <StickyActions>
          <Button
            variant="secondary"
            wide
            onClick={onCancel}
            data-testid="pdf-redact-confirm-cancel"
          >
            {t('cancel')}
          </Button>
          <Button variant="danger" wide onClick={onConfirm} data-testid="pdf-redact-confirm-apply">
            {t('pdfRedactConfirmApply')}
          </Button>
        </StickyActions>
      </div>
    </Sheet>
  )
}
