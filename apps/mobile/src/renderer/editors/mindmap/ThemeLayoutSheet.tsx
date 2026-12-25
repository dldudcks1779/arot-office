import {
  parseThemeId,
  THEME_BAND_IDS,
  THEME_BANDS,
  THEME_SKELETON_IDS,
  THEME_VARIANT_IDS,
  themeId,
  themeLook,
  type ThemeBandId,
  type ThemeParts,
  type ThemeSkeletonId,
  type ThemeVariantId,
  type ViewLayout,
} from '@genoffice/xmind-engine'
import type { MapController } from '../../../../../mindmap/src/renderer/map/controller'
import { IconClose } from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import { ChoiceGroup, IconButton, SwitchRow, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import type { MobileStringKey } from '../../i18n/strings'

export interface ThemeLayoutSheetProps {
  readonly open: boolean
  readonly docked: boolean
  readonly controller: MapController | null
  readonly version: number
  readonly onClose: () => void
  readonly onChanged: () => void
}

const LAYOUT_OPTIONS: ReadonlyArray<{
  readonly value: ViewLayout
  readonly labelKey: MobileStringKey
}> = [
  { value: 'both', labelKey: 'mindmapLayoutBoth' },
  { value: 'right', labelKey: 'mindmapLayoutRight' },
  { value: 'left', labelKey: 'mindmapLayoutLeft' },
  { value: 'down', labelKey: 'mindmapLayoutDown' },
  { value: 'tree', labelKey: 'mindmapLayoutTree' },
  { value: 'timeline', labelKey: 'mindmapLayoutTimeline' },
]

const SKELETON_LABELS: Readonly<Record<ThemeSkeletonId, MobileStringKey>> = {
  pill: 'mindmapSkeletonPill',
  capsule: 'mindmapSkeletonCapsule',
  line: 'mindmapSkeletonLine',
  block: 'mindmapSkeletonBlock',
}

const BAND_LABELS: Readonly<Record<ThemeBandId, MobileStringKey>> = {
  paper: 'mindmapBandPaper',
  slate: 'mindmapBandSlate',
  moss: 'mindmapBandMoss',
  harbor: 'mindmapBandHarbor',
  clay: 'mindmapBandClay',
  plum: 'mindmapBandPlum',
  signal: 'mindmapBandSignal',
  poppy: 'mindmapBandPoppy',
}

const VARIANT_LABELS: Readonly<Record<ThemeVariantId, MobileStringKey>> = {
  light: 'mindmapGroundLight',
  dark: 'mindmapGroundDark',
  tint: 'mindmapGroundTint',
}

/**
 * Non-modal sheet/side-panel for picking sheet layout (6 options), map theme (96 combinations =
 * 4 skeletons x 8 bands x 3 grounds), and sheet-wide line switches (tapered, rainbow).
 */
export function ThemeLayoutSheet({
  open,
  docked,
  controller,
  version: _version,
  onClose,
  onChanged,
}: ThemeLayoutSheetProps) {
  const { t } = useMobileLocale()

  if (!open || !controller) return null

  const parts = parseThemeId(controller.themeId) ?? {
    skeleton: 'pill' as ThemeSkeletonId,
    band: 'paper' as ThemeBandId,
    variant: 'light' as ThemeVariantId,
  }
  const pickTheme = (patch: Partial<ThemeParts>) => {
    controller.setTheme(themeId({ ...parts, ...patch }))
    onChanged()
  }
  const lines = controller.lineSettings

  const body = (
    <div className="mindmap-panel-stack" data-testid="mindmap-theme-layout-body">
      <div className="mindmap-section">
        <h3 className="mindmap-section-label">{t('mindmapLayout')}</h3>
        {!controller.layoutExact && (
          <p className="mindmap-field-hint">{t('mindmapLayoutStandIn')}</p>
        )}
        <ChoiceGroup<ViewLayout>
          label={t('mindmapLayout')}
          tiles="thirds"
          activation="manual"
          value={controller.layout}
          onChange={(layout) => {
            controller.setLayout(layout)
            onChanged()
          }}
          options={LAYOUT_OPTIONS.map((opt) => ({
            value: opt.value,
            label: t(opt.labelKey),
            testId: `mindmap-layout-${opt.value}`,
          }))}
        />
      </div>

      {!controller.themeWritten && (
        <p className="mindmap-field-hint">{t('mindmapThemeNotWritten')}</p>
      )}

      <div className="mindmap-section">
        <h3 className="mindmap-section-label">{t('mindmapThemeSkeleton')}</h3>
        <div
          className="mindmap-theme-skeleton-grid"
          role="radiogroup"
          aria-label={t('mindmapThemeSkeleton')}
        >
          {THEME_SKELETON_IDS.map((skeleton) => (
            <button
              key={skeleton}
              type="button"
              role="radio"
              aria-checked={parts.skeleton === skeleton}
              className="mindmap-theme-card"
              data-testid={`mindmap-theme-skeleton-${skeleton}`}
              onClick={() => pickTheme({ skeleton })}
            >
              <span>{t(SKELETON_LABELS[skeleton])}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mindmap-section">
        <h3 className="mindmap-section-label">{t('mindmapThemeBand')}</h3>
        <div
          className="mindmap-theme-band-grid"
          role="radiogroup"
          aria-label={t('mindmapThemeBand')}
        >
          {THEME_BAND_IDS.map((band) => (
            <button
              key={band}
              type="button"
              role="radio"
              aria-checked={parts.band === band}
              className="mindmap-theme-card"
              data-testid={`mindmap-theme-band-${band}`}
              onClick={() => pickTheme({ band })}
            >
              <span className="mindmap-band-strip" aria-hidden="true">
                {THEME_BANDS[band].slice(0, 4).map((color, idx) => (
                  <span key={idx} style={{ background: color }} />
                ))}
              </span>
              <span>{t(BAND_LABELS[band])}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mindmap-section">
        <h3 className="mindmap-section-label">{t('mindmapThemeGround')}</h3>
        <div
          className="mindmap-theme-ground-grid"
          role="radiogroup"
          aria-label={t('mindmapThemeGround')}
        >
          {THEME_VARIANT_IDS.map((variant) => {
            const look = themeLook(themeId({ ...parts, variant }))
            return (
              <button
                key={variant}
                type="button"
                role="radio"
                aria-checked={parts.variant === variant}
                className="mindmap-theme-card"
                data-testid={`mindmap-theme-ground-${variant}`}
                onClick={() => pickTheme({ variant })}
              >
                <span
                  className="mindmap-ground-preview"
                  style={{ background: look.ground }}
                  aria-hidden="true"
                />
                <span>{t(VARIANT_LABELS[variant])}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="mindmap-section">
        <h3 className="mindmap-section-label">{t('mindmapThemeLines')}</h3>
        <SwitchRow
          title={t('mindmapThemeTapered')}
          checked={lines.tapered}
          onChange={(on) => {
            controller.setTapered(on)
            onChanged()
          }}
          testId="mindmap-switch-tapered"
        />
        <SwitchRow
          title={t('mindmapThemeRainbow')}
          checked={lines.rainbow}
          onChange={(on) => {
            controller.setRainbow(on)
            onChanged()
          }}
          testId="mindmap-switch-rainbow"
        />
      </div>

      <p className="mindmap-field-hint">{t('mindmapThemePerSheet')}</p>
    </div>
  )

  if (docked) {
    return (
      <aside
        className="mindmap-side-panel"
        aria-label={t('mindmapThemeLayout')}
        data-testid="mindmap-theme-panel"
      >
        <header className="mindmap-side-panel-header">
          <h2 className="mindmap-side-panel-title">{t('mindmapThemeLayout')}</h2>
          <IconButton
            label={t('cancel')}
            icon={<IconClose size={iconPx('m')} />}
            onClick={onClose}
          />
        </header>
        <div className="mindmap-side-panel-body">{body}</div>
      </aside>
    )
  }

  return (
    <Sheet
      open={open}
      title={t('mindmapThemeLayout')}
      closeLabel={t('cancel')}
      onClose={onClose}
      modal={false}
      initialDetent="medium"
      testId="mindmap-theme-sheet"
    >
      {body}
    </Sheet>
  )
}
