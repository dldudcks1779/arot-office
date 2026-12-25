// The sheets of [⋯] → Organize pages → Add margin / Insert a note page after (spec S11, the
// approved layout in docs/plans/mobile-pdf-ink.md, mockups 11 to 13) and the question before
// a margin with something in it goes. Presentational: the hook in ../tools/pageTools.tsx
// owns the state and the ops.
import { Button, ChoiceGroup, iconPx } from '../../../../../ds'
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../../components/Sheet'
import type { MobileStringKey } from '../../../../../i18n/strings'
import { useBackLayer } from '../../../../../shell/backStack'
import type { NotePaper } from '../../../../../../../../pdf/src/shared/ipc'
import {
  IconPaperBlank,
  IconPaperGrid,
  IconPaperLined,
  IconScopeAll,
  IconScopeCurrent,
  IconSideBottom,
  IconSideRight,
} from './icons'
import type { MarginScope, MarginSide, MarginStep } from './marginPlan'

type T = (key: MobileStringKey, params?: Params) => string

const STEP_LABELS: readonly { step: MarginStep; key: MobileStringKey }[] = [
  { step: 0.25, key: 'pdfInkPagesStepNarrow' },
  { step: 0.5, key: 'pdfInkPagesStepMedium' },
  { step: 1, key: 'pdfInkPagesStepWide' },
]

export interface MarginSheetProps {
  readonly open: boolean
  readonly t: T
  readonly side: MarginSide
  readonly scope: MarginScope
  readonly step: MarginStep
  /** No page to grow in this scope (the current page is a pending blank page). */
  readonly canGrow: boolean
  /** Some page in the scope has a margin that can be removed (hidden otherwise). */
  readonly canRemove: boolean
  readonly busy: boolean
  readonly onSide: (side: MarginSide) => void
  readonly onScope: (scope: MarginScope) => void
  readonly onStep: (step: MarginStep) => void
  readonly onGrow: () => void
  readonly onRemove: () => void
  readonly onClose: () => void
}

export function MarginSheet(props: MarginSheetProps) {
  const { open, t, side, scope, step, busy } = props
  return (
    <Sheet
      open={open}
      title={t('pdfInkPagesMarginAdd')}
      closeLabel={t('cancel')}
      onClose={props.onClose}
      initialDetent="auto"
      testId="pdf-ink-margin-sheet"
    >
      <div className="m-pdf-ink-pages">
        <section className="m-pdf-ink-pages-group">
          <h3 className="m-pdf-ink-pages-label">{t('pdfInkPagesSide')}</h3>
          <div className="m-pdf-ink-pages-tiles">
            <ChoiceGroup<MarginSide>
              label={t('pdfInkPagesSide')}
              tiles="narrow"
              value={side}
              onChange={props.onSide}
              options={[
                {
                  value: 'right',
                  label: t('pdfInkPagesSideRight'),
                  icon: <IconSideRight size={iconPx('m')} />,
                  testId: 'pdf-ink-margin-side-right',
                },
                {
                  value: 'bottom',
                  label: t('pdfInkPagesSideBottom'),
                  icon: <IconSideBottom size={iconPx('m')} />,
                  testId: 'pdf-ink-margin-side-bottom',
                },
              ]}
            />
          </div>
        </section>
        <section className="m-pdf-ink-pages-group">
          <h3 className="m-pdf-ink-pages-label">{t('pdfInkPagesScope')}</h3>
          <div className="m-pdf-ink-pages-tiles">
            <ChoiceGroup<MarginScope>
              label={t('pdfInkPagesScope')}
              tiles="narrow"
              value={scope}
              onChange={props.onScope}
              options={[
                {
                  value: 'current',
                  label: t('pdfInkPagesScopeCurrent'),
                  icon: <IconScopeCurrent size={iconPx('m')} />,
                  testId: 'pdf-ink-margin-scope-current',
                },
                {
                  value: 'all',
                  label: t('pdfInkPagesScopeAll'),
                  icon: <IconScopeAll size={iconPx('m')} />,
                  testId: 'pdf-ink-margin-scope-all',
                },
              ]}
            />
          </div>
        </section>
        <section className="m-pdf-ink-pages-group">
          <h3 className="m-pdf-ink-pages-label">{t('pdfInkPagesWidth')}</h3>
          <ChoiceGroup<`${MarginStep}`>
            label={t('pdfInkPagesWidth')}
            tiles="thirds"
            value={`${step}`}
            onChange={(v) => props.onStep(Number(v) as MarginStep)}
            options={STEP_LABELS.map(({ step: s, key }) => ({
              value: `${s}` as `${MarginStep}`,
              label: t(key),
              testId: `pdf-ink-margin-step-${s}`,
            }))}
          />
        </section>
        <div className="m-pdf-ink-pages-actions">
          <Button
            type="button"
            variant="primary"
            wide
            disabled={!props.canGrow || busy}
            onClick={props.onGrow}
            data-testid="pdf-ink-margin-apply"
          >
            {t('pdfInkPagesMarginAdd')}
          </Button>
          {props.canRemove ? (
            <Button
              type="button"
              variant="ghost"
              wide
              busy={busy}
              busyLabel={t('pdfInkPagesReading')}
              onClick={props.onRemove}
              data-testid="pdf-ink-margin-remove"
            >
              {t('pdfInkPagesMarginRemove')}
            </Button>
          ) : null}
        </div>
      </div>
    </Sheet>
  )
}

const PAPERS: readonly {
  paper: NotePaper
  key: MobileStringKey
  Icon: typeof IconPaperBlank
}[] = [
  { paper: 'blank', key: 'pdfInkPagesPaperBlank', Icon: IconPaperBlank },
  { paper: 'lined', key: 'pdfInkPagesPaperLined', Icon: IconPaperLined },
  { paper: 'grid', key: 'pdfInkPagesPaperGrid', Icon: IconPaperGrid },
]

export interface NotePageSheetProps {
  readonly open: boolean
  readonly t: T
  readonly paper: NotePaper
  /** The 1-based position of the page the note page goes after. */
  readonly afterNumber: number
  readonly onPaper: (paper: NotePaper) => void
  readonly onInsert: () => void
  readonly onClose: () => void
}

export function NotePageSheet(props: NotePageSheetProps) {
  const { open, t, paper } = props
  return (
    <Sheet
      open={open}
      title={t('pdfInkPagesNoteAdd')}
      closeLabel={t('cancel')}
      onClose={props.onClose}
      initialDetent="auto"
      testId="pdf-ink-note-sheet"
    >
      <div className="m-pdf-ink-pages">
        <div className="m-pdf-ink-pages-tiles m-pdf-ink-pages-papers">
          <ChoiceGroup<NotePaper>
            label={t('pdfInkPagesPaper')}
            tiles="thirds"
            value={paper}
            onChange={props.onPaper}
            options={PAPERS.map(({ paper: p, key, Icon }) => ({
              value: p,
              label: t(key),
              icon: <Icon size={iconPx('xl')} />,
              testId: `pdf-ink-note-paper-${p}`,
            }))}
          />
        </div>
        <p className="m-pdf-ink-pages-hint" data-testid="pdf-ink-note-where">
          {t('pdfInkPagesNoteWhere', { n: props.afterNumber })}
        </p>
        <div className="m-pdf-ink-pages-actions">
          <Button
            type="button"
            variant="primary"
            wide
            onClick={props.onInsert}
            data-testid="pdf-ink-note-insert"
          >
            {t('pdfInkPagesNoteInsert')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

/** What the question is about: a margin that goes, or one that a new margin replaces. */
export type MarginQuestion = 'remove' | 'replace'

const QUESTION_KEYS = {
  remove: {
    title: 'pdfInkPagesMarginRemove',
    ask: 'pdfInkPagesRemoveAsk',
    confirm: 'pdfInkPagesRemoveConfirm',
  },
  replace: {
    title: 'pdfInkPagesMarginAdd',
    ask: 'pdfInkPagesReplaceAsk',
    confirm: 'pdfInkPagesReplaceConfirm',
  },
} as const

export interface MarginRemoveDialogProps {
  readonly question: MarginQuestion
  /** What is deleted, as text; null = closed. */
  readonly list: string | null
  readonly t: T
  readonly onConfirm: () => void
  readonly onCancel: () => void
}

/** "Pen writing 4, note 1 are in the margin. Delete them and shrink?", or what does not fit
    beside a new margin — one filled button. */
export function MarginRemoveDialog({
  question,
  list,
  t,
  onConfirm,
  onCancel,
}: MarginRemoveDialogProps) {
  useBackLayer(list !== null, onCancel)
  if (list === null) return null
  const keys = QUESTION_KEYS[question]
  return (
    <div className="mobile-modal-backdrop" data-testid="pdf-ink-margin-remove-dialog">
      <section
        className="mobile-modal-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={t(keys.title)}
      >
        <h2 className="mobile-section-title">{t(keys.title)}</h2>
        <p className="mobile-muted" data-testid="pdf-ink-margin-remove-message">
          {t(keys.ask, { list })}
        </p>
        <div className="mobile-row-actions m-pdf-ink-pages-dialog-actions">
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            data-testid="pdf-ink-margin-remove-cancel"
          >
            {t('cancel')}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={onConfirm}
            data-testid="pdf-ink-margin-remove-confirm"
          >
            {t(keys.confirm)}
          </Button>
        </div>
      </section>
    </div>
  )
}
