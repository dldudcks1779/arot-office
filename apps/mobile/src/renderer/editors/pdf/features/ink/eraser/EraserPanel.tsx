// The eraser window (approved layout, picture 07): how it erases (whole strokes or parts) and
// what it takes (everything, pens only, highlighters only). [Eraser] pressed again opens it under
// the bar (InkBar's tool window). Both choices are remembered on this device.
import type { ReactNode } from 'react'
import type { Params } from '@genoffice/i18n'
import { ChoiceGroup, iconPx } from '../../../../../ds'
import type { IconProps } from '../../../../../components/icons/svgIcon'
import type { MobileStringKey } from '../../../../../i18n/strings'
import {
  ERASER_FILTERS,
  ERASER_MODES,
  type EraserFilter,
  type EraserMode,
  type EraserOptions,
} from './erasePlan'
import {
  IconEraserAll,
  IconEraserHighlighter,
  IconEraserPart,
  IconEraserPen,
  IconEraserStroke,
} from './icons'

type T = (key: MobileStringKey, params?: Params) => string
type Entry = { readonly label: MobileStringKey; readonly Icon: (p: IconProps) => ReactNode }

const MODE_ENTRIES: Readonly<Record<EraserMode, Entry>> = {
  stroke: { label: 'pdfInkEraserModeStroke', Icon: IconEraserStroke },
  part: { label: 'pdfInkEraserModePart', Icon: IconEraserPart },
}

const FILTER_ENTRIES: Readonly<Record<EraserFilter, Entry>> = {
  all: { label: 'pdfInkEraserFilterAll', Icon: IconEraserAll },
  pen: { label: 'pdfInkEraserFilterPen', Icon: IconEraserPen },
  highlighter: { label: 'pdfInkEraserFilterHighlighter', Icon: IconEraserHighlighter },
}

export interface EraserPanelProps {
  readonly t: T
  readonly options: EraserOptions
  onChange(options: EraserOptions): void
}

export function EraserPanel({ t, options, onChange }: EraserPanelProps) {
  return (
    <div
      className="m-pdf-ink-eraser"
      role="group"
      aria-label={t('pdfInkToolEraser')}
      data-testid="pdf-ink-eraser-window"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-ink-window-title">{t('pdfInkToolEraser')}</span>
        <span className="m-pdf-ink-window-hint">{t('pdfInkPenMenuHint')}</span>
      </div>
      <span className="m-pdf-ink-label">{t('pdfInkEraserMode')}</span>
      <ChoiceGroup
        label={t('pdfInkEraserMode')}
        layout="row"
        value={options.mode}
        onChange={(mode) => onChange({ ...options, mode })}
        options={ERASER_MODES.map((mode) => {
          const { label, Icon } = MODE_ENTRIES[mode]
          return {
            value: mode,
            label: t(label),
            icon: <Icon size={iconPx('m')} />,
            testId: `pdf-ink-eraser-mode-${mode}`,
          }
        })}
      />
      <span className="m-pdf-ink-label">{t('pdfInkEraserFilter')}</span>
      <ChoiceGroup
        label={t('pdfInkEraserFilter')}
        tiles="thirds"
        value={options.filter}
        onChange={(filter) => onChange({ ...options, filter })}
        options={ERASER_FILTERS.map((filter) => {
          const { label, Icon } = FILTER_ENTRIES[filter]
          return {
            value: filter,
            label: t(label),
            icon: <Icon size={iconPx('m')} />,
            testId: `pdf-ink-eraser-filter-${filter}`,
          }
        })}
      />
    </div>
  )
}
