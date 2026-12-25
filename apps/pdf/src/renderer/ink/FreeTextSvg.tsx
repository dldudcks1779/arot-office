/**
 * An annotation text box drawn on screen the way the save lays it out: upright,
 * wrapped to the box width with the writer's own rule, padding and line height
 * (freetext-annot.ts). Used for pending boxes (DrawLayer) and for a saved box the
 * editor has moved (InkLayer), which the page bitmap no longer draws.
 */
import type { ReactElement } from 'react'
import type { PageGeom } from '../annotations'
import { EDIT_FONTS, type FreeTextFontId } from '../../shared/ipc'
import {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  freeTextLines,
  freeTextMeasure,
  freeTextViewBox,
} from './ink-text'

const css = (c: readonly number[]): string =>
  `rgb(${Math.round(c[0]! * 255)}, ${Math.round(c[1]! * 255)}, ${Math.round(c[2]! * 255)})`

export function FreeTextSvg({
  rect,
  text,
  font,
  fontSize,
  bold,
  color,
  geom,
  scale,
}: {
  rect: readonly number[]
  text: string
  font: FreeTextFontId
  fontSize: number
  bold: boolean
  color: readonly number[]
  geom: PageGeom
  scale: number
}): ReactElement {
  const box = freeTextViewBox(rect, geom)
  const unit = geom.userUnit ?? 1
  const k = scale * unit
  const lines = freeTextLines(text, box.widthPt, freeTextMeasure(font, bold, fontSize))
  const x = box.x * scale + FREETEXT_PADDING * k
  const top = box.y * scale + FREETEXT_PADDING * k
  const size = fontSize * k
  return (
    <text
      fill={css(color)}
      stroke="none"
      fontSize={size}
      fontFamily={EDIT_FONTS.find((f) => f.id === font)?.css}
      fontWeight={bold ? 700 : 400}
      dominantBaseline="middle"
      style={{ whiteSpace: 'pre' }}
    >
      {lines.map((line, i) => (
        <tspan key={i} x={x} y={top + (i + 0.5) * size * FREETEXT_LINE_HEIGHT}>
          {line === '' ? '\u00a0' : line}
        </tspan>
      ))}
    </text>
  )
}
