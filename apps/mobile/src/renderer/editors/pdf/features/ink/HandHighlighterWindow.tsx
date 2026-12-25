// The hand highlighter's window (spec S6): pressing [Hand highlighter] again opens it to choose a
// color from the text highlighter's palette and one of three widths. The bar places it like the
// pen slot window (tablet: under the bar; phone: over it); a choice stays on this device.
import { ChoiceGroup, Swatch } from '../../../../ds'
import type { Params } from '@genoffice/i18n'
import type { MobileStringKey } from '../../../../i18n/strings'
import {
  HAND_HIGHLIGHTER_PALETTE,
  HAND_HIGHLIGHTER_WIDTHS,
  handHighlighterColorIndex,
  type HandHighlighterStyle,
} from './handHighlighterPrefs'

type T = (key: MobileStringKey, params?: Params) => string

/** Names of the three widths, thin to thick. */
const WIDTH_LABELS: readonly MobileStringKey[] = [
  'pdfInkWidthThin',
  'pdfInkWidthMedium',
  'pdfInkWidthThick',
]

/** Shown height of a width sample, CSS px (the widths are wide; keep the tiles short). */
const widthSamplePx = (width: number) => Math.max(4, width * 0.75)

export interface HandHighlighterWindowProps {
  readonly t: T
  readonly style: HandHighlighterStyle
  onChange(style: HandHighlighterStyle): void
}

export function HandHighlighterWindow({ t, style, onChange }: HandHighlighterWindowProps) {
  const colorIndex = handHighlighterColorIndex(style.color)
  return (
    <div
      className="m-pdf-ink-hand-highlighter"
      role="group"
      aria-label={t('pdfInkToolHandHighlighter')}
      data-testid="pdf-ink-hand-highlighter-window"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-ink-window-title">{t('pdfInkToolHandHighlighter')}</span>
        <span className="m-pdf-ink-window-hint">{t('pdfInkHandHighlighterHint')}</span>
      </div>
      <span className="m-pdf-ink-label">{t('pdfInkColor')}</span>
      <div className="m-pdf-ink-colors" role="group" aria-label={t('pdfInkColor')}>
        {HAND_HIGHLIGHTER_PALETTE.map((p, i) => (
          <Swatch
            key={p.hex}
            color={p.hex}
            label={t('pdfAnnotColor', { n: i + 1 })}
            selected={colorIndex === i}
            onSelect={() => onChange({ ...style, color: [...p.color] })}
            testId={`pdf-ink-hand-highlighter-color-${i}`}
          />
        ))}
      </div>
      <span className="m-pdf-ink-label">{t('pdfInkWidth')}</span>
      <ChoiceGroup
        label={t('pdfInkWidth')}
        tiles="thirds"
        value={String(style.width)}
        onChange={(v) => onChange({ ...style, width: Number(v) })}
        options={HAND_HIGHLIGHTER_WIDTHS.map((w, i) => ({
          value: String(w),
          ariaLabel: t(WIDTH_LABELS[i]!),
          testId: `pdf-ink-hand-highlighter-width-${w}`,
          label: (
            <span className="m-pdf-ink-width-tile">
              <span className="m-pdf-ink-width-bar" style={{ height: widthSamplePx(w) }} />
              <span className="m-pdf-ink-width-name">{t(WIDTH_LABELS[i]!)}</span>
            </span>
          ),
        }))}
      />
    </div>
  )
}
