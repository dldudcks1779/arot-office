// Taking pages from another PDF (spec 3.9): where they go, then the confirmation that
// the edits so far are saved first and the pages land in the file at once (PC
// Import pages). Cancel changes nothing.
import { ChoiceGroup, Button } from '../../../../ds'
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { ScanInsertReadyPayload } from '../../../../tools/scan/scanInsertTypes'
import type { ImportPlace } from './pageOps'

export interface ImportDraft {
  readonly kind?: 'pdf' | 'scan'
  readonly other?: Uint8Array
  readonly scan?: ScanInsertReadyPayload
  readonly pageCount: number
  readonly place: ImportPlace
  /** The last picked page and its visible number, offered as "after page N". */
  readonly anchor: { readonly page: number; readonly number: number } | null
}

const samePlace = (a: ImportPlace, b: ImportPlace) =>
  a.kind === b.kind && (a.kind !== 'after' || (b.kind === 'after' && a.page === b.page))

export function ImportSheet({
  draft,
  t,
  busy = false,
  onPlace,
  onConfirm,
  onCancel,
}: {
  readonly draft: ImportDraft | null
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly busy?: boolean
  readonly onPlace: (place: ImportPlace) => void
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const isScan = draft?.kind === 'scan'
  const places: { readonly place: ImportPlace; readonly label: string; readonly id: string }[] =
    draft
      ? [
          { place: { kind: 'front' }, label: t('pdfPagesImportFront'), id: 'front' },
          ...(draft.anchor
            ? [
                {
                  place: { kind: 'after', page: draft.anchor.page } as const,
                  label: t('pdfPagesImportAfter', { n: draft.anchor.number }),
                  id: 'after',
                },
              ]
            : []),
          { place: { kind: 'end' }, label: t('pdfPagesImportEnd'), id: 'end' },
        ]
      : []
  return (
    <Sheet
      open={draft !== null}
      title={t(isScan ? 'scanInsertTitle' : 'pdfPagesImportTitle')}
      closeLabel={t('cancel')}
      onClose={onCancel}
      testId="pdf-pages-import-sheet"
    >
      {draft ? (
        <div className="mobile-choice-sheet">
          <p className="m-pdf-edit-hint">
            {t(isScan ? 'scanInsertSheetCount' : 'pdfPagesImportCount', { n: draft.pageCount })}
          </p>
          <div className="m-pdf-edit-choices">
            <ChoiceGroup
              label={t('pdfPagesImportPlace')}
              value={places.find((item) => samePlace(item.place, draft.place))?.id ?? null}
              onChange={(id) => {
                const choice = places.find((item) => item.id === id)
                if (choice) onPlace(choice.place)
              }}
              options={places.map(({ id, label }) => ({
                value: id,
                label,
                testId: `pdf-pages-import-${id}`,
              }))}
            />
          </div>
          <p className="m-pdf-edit-hint" data-testid="pdf-pages-import-notice">
            {t('pdfPagesImportConfirmHint')}
          </p>
          <div className="mobile-row-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={onCancel}
              data-testid="pdf-pages-import-cancel"
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy}
              onClick={onConfirm}
              data-testid="pdf-pages-import-confirm"
            >
              {t('pdfPagesImportConfirm')}
            </Button>
          </div>
        </div>
      ) : null}
    </Sheet>
  )
}
