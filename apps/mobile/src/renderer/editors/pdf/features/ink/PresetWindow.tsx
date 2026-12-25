// The pen slot window (approved layout, picture 05; order changed 2026-12-22): pressing the chosen
// slot again opens it to change that slot's pen kind (the two pens as pictures, side by side, at
// the top), width and color. A change is kept in the slot on this device.
import { ChoiceGroup, Swatch } from '../../../../ds'
import type { Params } from '@genoffice/i18n'
import { cssRgb } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type { MobileStringKey } from '../../../../i18n/strings'
import { IconInkBallpoint, IconInkFountain } from './icons'
import { PenKindPicture } from './toolPictures'
import {
  INK_COLOR_NAMES,
  INK_PEN_KINDS,
  INK_WIDTHS,
  inkColor,
  inkColorName,
  type InkColorName,
} from './prefs'
import type { InkPenKind, InkPreset } from './types'

type T = (key: MobileStringKey, params?: Params) => string

export const INK_KIND_LABELS: Readonly<Record<InkPenKind, MobileStringKey>> = {
  fountain: 'pdfInkFountain',
  ballpoint: 'pdfInkBallpoint',
}

export const INK_COLOR_LABELS: Readonly<Record<InkColorName, MobileStringKey>> = {
  black: 'pdfDrawColorBlack',
  blue: 'pdfDrawColorBlue',
  red: 'pdfDrawColorRed',
  green: 'pdfDrawColorGreen',
  yellow: 'pdfDrawColorYellow',
}

/** Names of the four widths, thin to heavy. */
export const INK_WIDTH_LABELS: readonly MobileStringKey[] = [
  'pdfInkWidthThin',
  'pdfInkWidthMedium',
  'pdfInkWidthThick',
  'pdfInkWidthHeavy',
]

export const inkWidthLabel = (width: number): MobileStringKey =>
  INK_WIDTH_LABELS[Math.max(0, INK_WIDTHS.indexOf(width))]!

export function InkKindIcon({ kind, size }: { readonly kind: InkPenKind; readonly size: number }) {
  return kind === 'fountain' ? <IconInkFountain size={size} /> : <IconInkBallpoint size={size} />
}

/** Shown height of a width sample, CSS px (document points, scaled like the old pen window). */
export const inkWidthSamplePx = (width: number) => Math.max(1, width * 1.5)

/** The spoken name of a slot: "Pen 1: Fountain pen, Black, Medium". */
export function presetLabel(t: T, index: number, preset: InkPreset): string {
  const colorName = inkColorName(preset.color)
  return t('pdfInkPresetLabel', {
    n: index + 1,
    kind: t(INK_KIND_LABELS[preset.kind]),
    color: colorName ? t(INK_COLOR_LABELS[colorName]) : '',
    width: t(inkWidthLabel(preset.width)),
  })
}

export interface PresetWindowProps {
  readonly t: T
  readonly index: number
  readonly preset: InkPreset
  onChange(preset: InkPreset): void
}

export function PresetWindow({ t, index, preset, onChange }: PresetWindowProps) {
  const colorName = inkColorName(preset.color)
  const widths = (
    <>
      <span className="m-pdf-ink-label">{t('pdfInkWidth')}</span>
      <ChoiceGroup
        label={t('pdfInkWidth')}
        tiles="quarters"
        value={String(preset.width)}
        onChange={(v) => onChange({ ...preset, width: Number(v) })}
        options={INK_WIDTHS.map((w) => ({
          value: String(w),
          ariaLabel: t(inkWidthLabel(w)),
          testId: `pdf-ink-width-${w}`,
          label: (
            <span className="m-pdf-ink-width-tile">
              <span className="m-pdf-ink-width-bar" style={{ height: inkWidthSamplePx(w) }} />
              <span className="m-pdf-ink-width-name">{t(inkWidthLabel(w))}</span>
            </span>
          ),
        }))}
      />
    </>
  )
  return (
    <div
      className="m-pdf-ink-window m-pdf-ink-preset-window"
      role="group"
      aria-label={t('pdfInkPreset', { n: index + 1 })}
      data-testid="pdf-ink-preset-window"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-ink-window-title">{t('pdfInkPreset', { n: index + 1 })}</span>
        <span className="m-pdf-ink-window-hint">{t('pdfInkPresetHint')}</span>
      </div>
      <span className="m-pdf-ink-label">{t('pdfInkKind')}</span>
      <ChoiceGroup
        label={t('pdfInkKind')}
        layout="row"
        value={preset.kind}
        onChange={(kind) => onChange({ ...preset, kind })}
        options={INK_PEN_KINDS.map((kind) => ({
          value: kind,
          label: t(INK_KIND_LABELS[kind]),
          icon: <PenKindPicture kind={kind} color={preset.color} />,
          testId: `pdf-ink-kind-${kind}`,
        }))}
      />
      {widths}
      <span className="m-pdf-ink-label">{t('pdfInkColor')}</span>
      <div className="m-pdf-ink-colors" role="group" aria-label={t('pdfInkColor')}>
        {INK_COLOR_NAMES.map((name) => (
          <Swatch
            key={name}
            color={cssRgb(inkColor(name))}
            label={t(INK_COLOR_LABELS[name])}
            selected={colorName === name}
            onSelect={() => onChange({ ...preset, color: inkColor(name) })}
            testId={`pdf-ink-color-${name}`}
          />
        ))}
      </div>
    </div>
  )
}
