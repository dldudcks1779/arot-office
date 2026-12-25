// The pen menu (approved layout, picture 06; changed 2026-12-22): the device switches and tremor
// smoothing. The shapes and [Zoom writing] moved out to the bar's own buttons. A tablet shows it
// as a two-column window under the bar; a phone shows the same content in a sheet (InkBar.tsx
// decides). Every value here stays on this device.
import { ChoiceGroup, SwitchRow } from '../../../../ds'
import type { Params } from '@genoffice/i18n'
import type { MobileStringKey } from '../../../../i18n/strings'
import { INK_SMOOTHINGS } from './prefs'
import type { InkSettings, InkSmoothing } from './types'

type T = (key: MobileStringKey, params?: Params) => string

const SMOOTHING_LABELS: Readonly<Record<InkSmoothing, MobileStringKey>> = {
  low: 'pdfInkSmoothingLow',
  medium: 'pdfInkSmoothingMedium',
  high: 'pdfInkSmoothingHigh',
}

export interface PenMenuProps {
  readonly t: T
  readonly settings: InkSettings
  readonly fingerDraws: boolean
  readonly fingerTapUndo: boolean
  /** Two columns (tablet window) or one (phone sheet). */
  readonly columns: 1 | 2
  onSetting<K extends keyof InkSettings>(key: K, value: InkSettings[K]): void
  onFingerDraws(on: boolean): void
  onFingerTapUndo(on: boolean): void
}

export function PenMenu(props: PenMenuProps) {
  const { t, settings } = props
  const smoothing = (
    <>
      <span className="m-pdf-ink-label">{t('pdfInkSmoothing')}</span>
      <ChoiceGroup
        label={t('pdfInkSmoothing')}
        tiles="thirds"
        value={settings.smoothing}
        onChange={(value) => props.onSetting('smoothing', value)}
        options={INK_SMOOTHINGS.map((value) => ({
          value,
          label: t(SMOOTHING_LABELS[value]),
          testId: `pdf-ink-smoothing-${value}`,
        }))}
      />
    </>
  )
  const switches = (
    <div className="m-pdf-ink-switches">
      <SwitchRow
        title={t('pdfInkFingerDraws')}
        hint={t('pdfInkFingerDrawsHint')}
        checked={props.fingerDraws}
        onChange={props.onFingerDraws}
        testId="pdf-ink-switch-finger"
      />
      <SwitchRow
        title={t('pdfInkShapeSnap')}
        hint={t('pdfInkShapeSnapHint')}
        checked={settings.shapeSnap}
        onChange={(on) => props.onSetting('shapeSnap', on)}
        testId="pdf-ink-switch-snap"
      />
      <SwitchRow
        title={t('pdfInkHandStraight')}
        hint={t('pdfInkHandStraightHint')}
        checked={settings.handHighlighterStraight}
        onChange={(on) => props.onSetting('handHighlighterStraight', on)}
        testId="pdf-ink-switch-straight"
      />
      <SwitchRow
        title={t('pdfInkFingerTap')}
        hint={t('pdfInkFingerTapHint')}
        checked={props.fingerTapUndo}
        onChange={props.onFingerTapUndo}
        testId="pdf-ink-switch-tap"
      />
    </div>
  )

  if (props.columns === 1) {
    return (
      <div className="m-pdf-ink-menu" data-columns="1" data-testid="pdf-ink-pen-menu-body">
        {switches}
        {smoothing}
      </div>
    )
  }
  return (
    <div className="m-pdf-ink-menu" data-columns="2" data-testid="pdf-ink-pen-menu-body">
      <div className="m-pdf-ink-menu-column">{smoothing}</div>
      <div className="m-pdf-ink-menu-column">{switches}</div>
    </div>
  )
}
