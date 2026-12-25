// The [Shapes] window (spec S3, 2026-12-22): pressing [Shapes] while it is on opens it to choose
// the shape the pen draws (rectangle, circle, line, arrow). This is the shape choice the pen menu
// had; the choice draws through the same shape layer and is remembered as the last shape.
import { ChoiceGroup, iconPx } from '../../../../ds'
import type { ReactNode } from 'react'
import type { Params } from '@genoffice/i18n'
import type { IconProps } from '../../../../components/icons/svgIcon'
import type { MobileStringKey } from '../../../../i18n/strings'
import { IconDrawArrow, IconDrawEllipse, IconDrawLine, IconDrawRect } from '../draw/icons'
import { INK_SHAPES } from './prefs'
import type { InkShape } from './types'

type T = (key: MobileStringKey, params?: Params) => string

export const INK_SHAPE_ENTRIES: Readonly<
  Record<InkShape, { readonly label: MobileStringKey; readonly Icon: (p: IconProps) => ReactNode }>
> = {
  rect: { label: 'pdfInkShapeRect', Icon: IconDrawRect },
  ellipse: { label: 'pdfInkShapeEllipse', Icon: IconDrawEllipse },
  line: { label: 'pdfInkShapeLine', Icon: IconDrawLine },
  arrow: { label: 'pdfInkShapeArrow', Icon: IconDrawArrow },
}

export interface ShapesWindowProps {
  readonly t: T
  /** The shape the pen draws now. */
  readonly shape: InkShape
  onShape(shape: InkShape): void
}

export function ShapesWindow({ t, shape, onShape }: ShapesWindowProps) {
  return (
    <div
      className="m-pdf-ink-window m-pdf-ink-shapes-window"
      role="group"
      aria-label={t('pdfInkShapes')}
      data-testid="pdf-ink-shapes-window"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-ink-window-title">{t('pdfInkShapes')}</span>
      </div>
      <ChoiceGroup
        label={t('pdfInkShapes')}
        tiles="quarters"
        value={shape}
        onChange={onShape}
        options={INK_SHAPES.map((value) => {
          const { label, Icon } = INK_SHAPE_ENTRIES[value]
          return {
            value,
            label: t(label),
            icon: <Icon size={iconPx('m')} />,
            testId: `pdf-ink-shape-${value}`,
          }
        })}
      />
    </div>
  )
}
