/**
 * Full-screen page preview and adjustment view (spec sections 6.1, 6.2, 6.3, 6.4).
 *
 * Phase 1 tools:
 * - Re-crop on untouched original source image with 4-corner handles and drag loupe
 * - Fine rotation (-45° to +45° in 0.5° steps) and 90° clockwise rotation
 * - 4 look presets (Original / Clear / Grayscale / Black & white) + [Apply to all pages]
 * - [Reset] to restore the page's default settings for its source kind
 *
 * Exposes `renderBookSection` for source kind, layout, split line, and finger
 * removal controls cleanly without rewriting this view.
 */
import { bytesToBase64 } from '@genoffice/mobile-bridge/pdf-tools'
import type {
  ScanDraftPage,
  ScanDraftSource,
  ScanDraftSourceImage,
  ScanLook,
  ScanPageSettingsPatch,
  ScanQuad,
  ScanRotation90,
  ScanSourceSettings,
  ScanSplitLine,
} from '@genoffice/mobile-bridge/scan'
import { useEffect, useState, type ReactNode } from 'react'
import { IconBack } from '../../components/MobileIcons'
import { ScanRotateIcon } from '../../components/icons/scan'
import {
  ScanBookIcon,
  ScanCropIcon,
  ScanFineRotateIcon,
  ScanLookIcon,
  ScanResetIcon,
} from '../../components/icons/scanReview'
import {
  Button,
  ChoiceGroup,
  IconButton,
  Spinner,
  Stepper,
  iconPx,
  type ChoiceOption,
} from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { ScanBookSourceControls } from './ScanBookSourceControls'
import { FULL_FRAME_QUAD, ScanCropOverlay } from './ScanCropOverlay'
import { ScanPageFlagExplainBar } from './ScanPageFlagBadge'
import { ScanSplitLineOverlay } from './ScanSplitLineOverlay'

export type ScanEditorTool = 'crop' | 'rotate' | 'look' | 'book' | 'split'

const FINE_ROTATION_MIN = -45
const FINE_ROTATION_MAX = 45
const FINE_ROTATION_STEP = 0.5

function nextRotation90(current: ScanRotation90): ScanRotation90 {
  return ((current + 90) % 360) as ScanRotation90
}

function defaultLookFor(source: ScanDraftSource | undefined): ScanLook {
  return source?.settings.kind === 'book' ? 'clear' : 'original'
}

export function isPageAtDefaultSettings(
  page: ScanDraftPage,
  source: ScanDraftSource | undefined,
): boolean {
  return (
    page.settings.quad == null &&
    Math.abs(page.settings.fineRotation) < 0.001 &&
    page.settings.rotation90 === 0 &&
    page.settings.look === defaultLookFor(source)
  )
}

function bytesToUrl(bytes: Uint8Array, mime: string): { url: string; revoke?: () => void } {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const blob = new Blob([copy], { type: mime })
    const url = URL.createObjectURL(blob)
    return { url, revoke: () => URL.revokeObjectURL(url) }
  }
  return { url: `data:${mime};base64,${bytesToBase64(bytes)}` }
}

export interface ScanPageEditorProps {
  readonly page: ScanDraftPage
  readonly source: ScanDraftSource | undefined
  readonly pageIndex: number
  readonly totalPages: number
  readonly previewUrl: string | null
  readonly loadingPreview: boolean
  readonly busy: boolean
  readonly loadSourceImage: (sourceId: string) => Promise<ScanDraftSourceImage>
  readonly onUpdatePage: (patch: ScanPageSettingsPatch) => Promise<void>
  readonly onUpdateSource?: (sourceId: string, settings: ScanSourceSettings) => Promise<void>
  readonly onApplyLookToAll: (look: ScanLook) => Promise<void>
  readonly onClose: () => void
  /** Extension slot for additional source controls. */
  readonly renderBookSection?: () => ReactNode
}

export function ScanPageEditor({
  page,
  source,
  pageIndex,
  totalPages,
  previewUrl,
  loadingPreview,
  busy,
  loadSourceImage,
  onUpdatePage,
  onUpdateSource,
  onApplyLookToAll,
  onClose,
  renderBookSection,
}: ScanPageEditorProps) {
  const { t } = useMobileLocale()
  const [activeTool, setActiveTool] = useState<ScanEditorTool>('look')
  const [sourcePreview, setSourcePreview] = useState<{
    readonly sourceId: string
    readonly url: string
    readonly width: number
    readonly height: number
  } | null>(null)
  const [loadingSource, setLoadingSource] = useState(false)

  useBackLayer(true, () => {
    if (activeTool === 'crop') {
      setActiveTool('look')
      return
    }
    if (activeTool === 'split') {
      setActiveTool('book')
      return
    }
    onClose()
  })

  // Load untouched original source bytes on demand when entering re-crop or split-line mode.
  useEffect(() => {
    if (activeTool !== 'crop' && activeTool !== 'split') return
    let cancelled = false
    let revoke: (() => void) | undefined
    setLoadingSource(true)
    void loadSourceImage(page.sourceId)
      .then((img) => {
        if (cancelled) return
        const created = bytesToUrl(img.bytes, img.mime)
        revoke = created.revoke
        setSourcePreview({
          sourceId: page.sourceId,
          url: created.url,
          width: img.width,
          height: img.height,
        })
      })
      .catch(() => {
        if (!cancelled) setSourcePreview(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingSource(false)
      })
    return () => {
      cancelled = true
      revoke?.()
    }
  }, [activeTool, loadSourceImage, page.sourceId])

  const hasSourceControls = Boolean(source && onUpdateSource)
  const isFullOverlay = activeTool === 'crop' || activeTool === 'split'
  const atDefault = isPageAtDefaultSettings(page, source)

  const lookOptions: readonly ChoiceOption<ScanLook>[] = [
    { value: 'original', label: t('scanLookOriginal'), testId: 'scan-look-original' },
    { value: 'clear', label: t('scanLookClear'), testId: 'scan-look-clear' },
    { value: 'gray', label: t('scanLookGray'), testId: 'scan-look-gray' },
    { value: 'bw', label: t('scanLookBw'), testId: 'scan-look-bw' },
  ]

  const formatAngle = (deg: number) => `${deg > 0 ? '+' : ''}${deg.toFixed(1)}°`

  const handleApplyCrop = async (quad: ScanQuad) => {
    await onUpdatePage({ quad })
    setActiveTool('look')
  }

  const handleApplySplitLine = async (split: ScanSplitLine) => {
    if (!source || !onUpdateSource) return
    await onUpdateSource(source.id, { ...source.settings, split })
    setActiveTool('book')
  }

  return (
    <div className="scan-page-editor" data-testid="scan-page-editor">
      <header className="mobile-appbar">
        <IconButton
          onClick={onClose}
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          data-testid="scan-editor-back"
        />
        <h2 className="mobile-appbar-title">
          {t('scanEditorTitle', { n: pageIndex + 1, total: totalPages })}
        </h2>
        <Button
          variant="ghost"
          icon={<ScanResetIcon size={iconPx('s')} />}
          disabled={busy || atDefault}
          onClick={() => void onUpdatePage({ reset: true })}
          data-testid="scan-editor-reset"
        >
          {t('scanEditorReset')}
        </Button>
      </header>

      <div className="scan-editor-body">
        {page.flags.length > 0 && (
          <div className="scan-editor-flags">
            <ScanPageFlagExplainBar flags={page.flags} testId="scan-editor-flag-explanation" />
          </div>
        )}

        {activeTool === 'crop' ? (
          loadingSource || !sourcePreview || sourcePreview.sourceId !== page.sourceId ? (
            <div className="scan-editor-loading">
              <Spinner label={t('scanEditorTabCrop')} />
            </div>
          ) : (
            <ScanCropOverlay
              key={`${page.id}-${JSON.stringify(page.settings.quad ?? 'full')}`}
              imageUrl={sourcePreview.url}
              imageWidth={sourcePreview.width}
              imageHeight={sourcePreview.height}
              initialQuad={page.settings.quad ?? FULL_FRAME_QUAD}
              disabled={busy}
              onApply={(q) => void handleApplyCrop(q)}
              onCancel={() => setActiveTool('look')}
            />
          )
        ) : activeTool === 'split' && source ? (
          loadingSource || !sourcePreview || sourcePreview.sourceId !== page.sourceId ? (
            <div className="scan-editor-loading">
              <Spinner label={t('scanBookSplitLabel')} />
            </div>
          ) : (
            <ScanSplitLineOverlay
              key={`${source.id}-${JSON.stringify(source.settings.split ?? 'center')}`}
              imageUrl={sourcePreview.url}
              imageWidth={sourcePreview.width}
              imageHeight={sourcePreview.height}
              initialSplit={source.settings.split}
              disabled={busy}
              onApply={(split) => void handleApplySplitLine(split)}
              onCancel={() => setActiveTool('book')}
            />
          )
        ) : (
          <div className="scan-editor-preview-wrap">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={t('scanPageLabel', { n: pageIndex + 1 })}
                className="scan-editor-preview-img"
                data-testid="scan-editor-preview-img"
              />
            ) : (
              <div className="scan-editor-loading">
                <Spinner label={t('scanPageLabel', { n: pageIndex + 1 })} />
              </div>
            )}
            {loadingPreview && previewUrl && (
              <div className="scan-editor-busy-indicator" aria-hidden="true">
                <Spinner label={t('scanTitle')} size="s" />
              </div>
            )}
          </div>
        )}

        {renderBookSection?.()}
      </div>

      {!isFullOverlay && (
        <div className="scan-editor-panel" data-testid="scan-editor-panel">
          {activeTool === 'rotate' && (
            <div className="scan-editor-tool-content" data-testid="scan-editor-rotate-controls">
              <div className="scan-editor-rotate-row">
                <Button
                  variant="secondary"
                  icon={<ScanRotateIcon size={iconPx('s')} />}
                  disabled={busy}
                  onClick={() =>
                    void onUpdatePage({ rotation90: nextRotation90(page.settings.rotation90) })
                  }
                  data-testid="scan-editor-rotate-90"
                >
                  {t('scanRotatePage')}
                </Button>
                <Stepper
                  label={t('scanFineRotateLabel')}
                  value={page.settings.fineRotation}
                  min={FINE_ROTATION_MIN}
                  max={FINE_ROTATION_MAX}
                  step={FINE_ROTATION_STEP}
                  disabled={busy}
                  onChange={(fineRotation) => void onUpdatePage({ fineRotation })}
                  decreaseLabel={t('scanFineRotateDecrease')}
                  increaseLabel={t('scanFineRotateIncrease')}
                  formatValue={formatAngle}
                  testId="scan-editor-fine-stepper"
                  decreaseTestId="scan-editor-fine-dec"
                  increaseTestId="scan-editor-fine-inc"
                />
              </div>
              <input
                type="range"
                className="scan-fine-slider"
                aria-label={t('scanFineRotateLabel')}
                min={FINE_ROTATION_MIN}
                max={FINE_ROTATION_MAX}
                step={FINE_ROTATION_STEP}
                value={page.settings.fineRotation}
                disabled={busy}
                onChange={(e) => void onUpdatePage({ fineRotation: Number(e.target.value) })}
                data-testid="scan-editor-fine-slider"
              />
            </div>
          )}

          {activeTool === 'look' && (
            <div className="scan-editor-tool-content" data-testid="scan-editor-look-controls">
              <ChoiceGroup
                label={t('scanEditorTabLook')}
                options={lookOptions}
                value={page.settings.look}
                onChange={(look) => void onUpdatePage({ look })}
                layout="grid"
                tiles="quarters"
                activation="manual"
                testId="scan-editor-look-group"
              />
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void onApplyLookToAll(page.settings.look)}
                data-testid="scan-editor-apply-look-all"
              >
                {t('scanLookApplyAll')}
              </Button>
            </div>
          )}

          {activeTool === 'book' && source && onUpdateSource && (
            <ScanBookSourceControls
              source={source}
              busy={busy}
              onUpdateSource={(next) => onUpdateSource(source.id, next)}
              onOpenSplitLine={() => setActiveTool('split')}
            />
          )}

          <div
            className="scan-editor-tab-bar"
            role="tablist"
            aria-label={t('scanEditPage')}
            data-tabs={hasSourceControls ? '4' : '3'}
          >
            <button
              type="button"
              role="tab"
              className="scan-editor-tab-btn"
              aria-selected={false}
              disabled={busy}
              onClick={() => setActiveTool('crop')}
              data-testid="scan-editor-tab-crop"
            >
              <ScanCropIcon size={iconPx('m')} />
              <span>{t('scanEditorTabCrop')}</span>
            </button>
            <button
              type="button"
              role="tab"
              className="scan-editor-tab-btn"
              aria-selected={activeTool === 'rotate'}
              disabled={busy}
              onClick={() => setActiveTool('rotate')}
              data-testid="scan-editor-tab-rotate"
            >
              <ScanFineRotateIcon size={iconPx('m')} />
              <span>{t('scanEditorTabRotate')}</span>
            </button>
            <button
              type="button"
              role="tab"
              className="scan-editor-tab-btn"
              aria-selected={activeTool === 'look'}
              disabled={busy}
              onClick={() => setActiveTool('look')}
              data-testid="scan-editor-tab-look"
            >
              <ScanLookIcon size={iconPx('m')} />
              <span>{t('scanEditorTabLook')}</span>
            </button>
            {hasSourceControls && (
              <button
                type="button"
                role="tab"
                className="scan-editor-tab-btn"
                aria-selected={activeTool === 'book'}
                disabled={busy}
                onClick={() => setActiveTool('book')}
                data-testid="scan-editor-tab-book"
              >
                <ScanBookIcon size={iconPx('m')} />
                <span>{t('scanBookTabSource')}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
