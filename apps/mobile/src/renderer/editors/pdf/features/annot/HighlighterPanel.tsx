// The text highlighter's window (spec 3.2, S6): the handwriting bar's [Text highlighter], pressed
// again while it is on, opens this in the bar's window (features/ink/InkBar.tsx). Four pen
// slots (each a markup type and a palette color, drawn so the type shows) and [Memo] on one row,
// then the type and color of the chosen slot. The bar owns the window: a press outside it or
// Back closes it, and nothing of it sits in the pages' flow (invariant I1).
import { ChoiceGroup, EditBarButton, Swatch, iconPx } from '../../../../ds'
import { MARKUP_PALETTE } from '../../../../../../../pdf/src/renderer/annotations'
import { sameColor } from '../../../../../../../pdf/src/renderer/selection-colors'
import type { MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { PdfFeatureContext } from '../../edit/types'
import { IconAnnotNote } from './icons'
import type { PenSlot } from './penSlots'

export const MARKUP_LABEL: Readonly<Record<MarkupType, MobileStringKey>> = {
  highlight: 'pdfAnnotHighlight',
  underline: 'pdfAnnotUnderline',
  squiggly: 'pdfAnnotSquiggly',
  strikeout: 'pdfAnnotStrikeout',
}

const KINDS: readonly MarkupType[] = ['highlight', 'underline', 'squiggly', 'strikeout']

/** A markup color as CSS (a document color, not a theme color). */
export const cssRgb = (c: readonly number[]): string =>
  `rgb(${c.map((v) => Math.round(v * 255)).join(', ')})`

/** The look of a slot: a color bar for a highlight, a sample letter marked for the rest. */
export function SlotGlyph(props: {
  readonly kind: MarkupType
  readonly color: readonly number[]
  readonly sample: string
}) {
  const color = cssRgb(props.color)
  if (props.kind === 'highlight') {
    return (
      <span className="m-pdf-annot-glyph" data-kind="highlight" aria-hidden="true">
        <span className="m-pdf-annot-glyph-bar" style={{ background: color }} />
      </span>
    )
  }
  return (
    <span className="m-pdf-annot-glyph" data-kind={props.kind} aria-hidden="true">
      <span className="m-pdf-annot-glyph-text">{props.sample}</span>
      {props.kind === 'squiggly' ? (
        <svg className="m-pdf-annot-glyph-wave" viewBox="0 0 24 6" preserveAspectRatio="none">
          <path d="M1 4.5c2.5-3 4.5-3 7 0s4.5 3 7 0 4.5-3 7 0" fill="none" stroke={color} />
        </svg>
      ) : (
        <span className="m-pdf-annot-glyph-line" style={{ background: color }} />
      )}
    </span>
  )
}

export interface HighlighterPanelProps {
  readonly t: PdfFeatureContext['t']
  readonly slots: readonly PenSlot[]
  readonly selected: number
  readonly memoArmed: boolean
  readonly onSlotPress: (index: number) => void
  readonly onSlotChange: (index: number, slot: PenSlot) => void
  readonly onMemoPress: () => void
}

export function HighlighterPanel(props: HighlighterPanelProps) {
  const { t, slots, selected, memoArmed } = props
  const sample = t('pdfAnnotSlotSample')
  const current = slots[selected]
  return (
    <div
      className="m-pdf-annot-panel"
      role="group"
      aria-label={t('pdfInkToolTextHighlighter')}
      data-testid="pdf-annot-panel"
    >
      <div className="m-pdf-annot-panel-slots">
        {slots.map((slot, i) => (
          <EditBarButton
            key={i}
            item={{
              id: `slot-${i}`,
              kind: 'toggle',
              pressed: i === selected,
              label: t('pdfAnnotSlot', { n: i + 1, kind: t(MARKUP_LABEL[slot.kind]) }),
              icon: <SlotGlyph kind={slot.kind} color={slot.color} sample={sample} />,
              onPress: () => props.onSlotPress(i),
              testId: `pdf-annot-slot-${i}`,
            }}
          />
        ))}
        <span className="m-pdf-annot-panel-sep" role="separator" aria-orientation="vertical" />
        <EditBarButton
          item={{
            id: 'memo',
            kind: 'toggle',
            pressed: memoArmed,
            label: t('pdfAnnotMemo'),
            showLabel: true,
            icon: <IconAnnotNote size={iconPx('m')} />,
            onPress: props.onMemoPress,
            testId: 'pdf-annot-memo',
          }}
        />
      </div>
      {current && (
        <div
          className="m-pdf-annot-slot-editor"
          role="group"
          aria-label={t('pdfAnnotSlotEditor', { n: selected + 1 })}
          data-testid="pdf-annot-slot-popover"
        >
          <p className="m-pdf-annot-slot-label">{t('pdfAnnotSlotKind')}</p>
          <ChoiceGroup
            layout="grid"
            tiles="quarters"
            label={t('pdfAnnotSlotKind')}
            value={current.kind}
            onChange={(kind) => props.onSlotChange(selected, { kind, color: current.color })}
            options={KINDS.map((kind) => ({
              value: kind,
              label: <span className="m-pdf-annot-slot-kind-name">{t(MARKUP_LABEL[kind])}</span>,
              ariaLabel: t(MARKUP_LABEL[kind]),
              icon: <SlotGlyph kind={kind} color={current.color} sample={sample} />,
              testId: `pdf-annot-kind-${kind}`,
            }))}
          />
          <p className="m-pdf-annot-slot-label">{t('pdfAnnotSlotColor')}</p>
          <div className="m-pdf-annot-slot-colors" role="group" aria-label={t('pdfAnnotSlotColor')}>
            {MARKUP_PALETTE.map((p, i) => (
              <Swatch
                key={p.hex}
                color={p.hex}
                label={t('pdfAnnotColor', { n: i + 1 })}
                selected={sameColor(current.color, p.color)}
                onSelect={() =>
                  props.onSlotChange(selected, { kind: current.kind, color: [...p.color] })
                }
                testId={`pdf-annot-color-${i}`}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
