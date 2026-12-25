// Non-modal ink settings sheet for PPTX freehand annotations (apps/mobile/DESIGN.md).
// Shows pen/highlighter color swatches, stroke widths, eraser clear action, and the
// shared "draw with finger too" switch without blocking the slide canvas.
import { Button, ChoiceGroup, Swatch } from '../../../ds'
import { Sheet } from '../../../components/Sheet'
import type { MobileStringKey } from '../../../i18n/strings'
import type { PptxTranslate } from './pptxTypes'

export type PptxInkTool = 'pen' | 'highlighter' | 'eraser'
export type PptxEditTool = PptxInkTool | 'notes'

export interface PptxInkColorOption {
  /** 6-digit hex without '#', matching PC apps/slides/src/renderer/ink.ts */
  readonly hex: string
  readonly labelKey: MobileStringKey
}

/** Document ink colors (not theme tokens): chosen to read cleanly on light and dark slides. */
export const PPTX_PEN_COLORS: readonly PptxInkColorOption[] = [
  { hex: '111111', labelKey: 'readersPptxInkColorBlack' },
  { hex: 'D13438', labelKey: 'readersPptxInkColorRed' },
  { hex: '0070C0', labelKey: 'readersPptxInkColorBlue' },
  { hex: '008A3E', labelKey: 'readersPptxInkColorGreen' },
  { hex: 'E67E22', labelKey: 'readersPptxInkColorOrange' },
  { hex: '7030A0', labelKey: 'readersPptxInkColorPurple' },
]

export const PPTX_HIGHLIGHTER_COLORS: readonly PptxInkColorOption[] = [
  { hex: 'FFE600', labelKey: 'readersPptxInkColorYellow' },
  { hex: '7CFC00', labelKey: 'readersPptxInkColorLime' },
  { hex: '4FC3F7', labelKey: 'readersPptxInkColorSky' },
  { hex: 'FF80AB', labelKey: 'readersPptxInkColorPink' },
]

/** Stroke widths in 1280px slide coordinates (matching PC apps/slides FIT_WIDTH). */
export const PPTX_PEN_WIDTHS: readonly number[] = [1.5, 3, 5, 8]
export const PPTX_HIGHLIGHTER_WIDTHS: readonly number[] = [12, 20, 30]

export const DEFAULT_PPTX_PEN_COLOR = 'D13438'
export const DEFAULT_PPTX_PEN_WIDTH = 3
export const DEFAULT_PPTX_HIGHLIGHTER_COLOR = 'FFE600'
export const DEFAULT_PPTX_HIGHLIGHTER_WIDTH = 20

export interface PptxInkSheetProps {
  readonly open: boolean
  readonly t: PptxTranslate
  readonly tool: PptxInkTool
  readonly color: string
  readonly width: number
  readonly fingerDraws: boolean
  readonly inkCount: number
  readonly onColor: (hex: string) => void
  readonly onWidth: (width: number) => void
  readonly onFingerDraws: (on: boolean) => void
  readonly onClearSlide: () => void
  readonly onClose: () => void
}

function widthPreviewHeight(tool: PptxInkTool, value: number): number {
  if (tool === 'highlighter') {
    if (value <= 12) return 5
    if (value <= 20) return 8
    return 11
  }
  return Math.max(2, Math.min(10, Math.round(value * 1.1)))
}

export function PptxInkSheet({
  open,
  t,
  tool,
  color,
  width,
  fingerDraws,
  inkCount,
  onColor,
  onWidth,
  onFingerDraws,
  onClearSlide,
  onClose,
}: PptxInkSheetProps) {
  const erasing = tool === 'eraser'
  const colors = tool === 'highlighter' ? PPTX_HIGHLIGHTER_COLORS : PPTX_PEN_COLORS
  const widths = tool === 'highlighter' ? PPTX_HIGHLIGHTER_WIDTHS : PPTX_PEN_WIDTHS

  return (
    <Sheet
      open={open}
      title={t('readersPptxInkSettings')}
      closeLabel={t('cancel')}
      onClose={onClose}
      modal={false}
      testId="pptx-ink-sheet"
    >
      <div className="mobile-choice-sheet mobile-pptx-ink-sheet">
        {erasing ? (
          <div className="mobile-pptx-ink-eraser-panel">
            <p className="mobile-pptx-ink-hint" data-testid="pptx-ink-eraser-hint">
              {t('readersPptxInkEraserHint')}
            </p>
            <Button
              variant="danger"
              wide
              disabled={inkCount === 0}
              onClick={onClearSlide}
              data-testid="pptx-ink-clear-slide"
            >
              {t('readersPptxInkClearSlide')}
            </Button>
          </div>
        ) : (
          <>
            <div className="mobile-pptx-ink-row" role="group" aria-label={t('readersPptxInkColor')}>
              {colors.map((item) => (
                <Swatch
                  key={item.hex}
                  color={`#${item.hex}`}
                  label={t(item.labelKey)}
                  selected={color.toUpperCase() === item.hex.toUpperCase()}
                  onSelect={() => onColor(item.hex)}
                />
              ))}
            </div>
            <ChoiceGroup
              label={t('readersPptxInkWidth')}
              layout="row"
              value={String(width)}
              onChange={(v) => onWidth(Number(v))}
              options={widths.map((v) => ({
                value: String(v),
                ariaLabel: t('readersPptxInkWidthValue', { width: v }),
                testId: `pptx-ink-width-${v}`,
                label: (
                  <span
                    className="mobile-pptx-ink-width-bar"
                    style={{ height: widthPreviewHeight(tool, v) }}
                  />
                ),
              }))}
            />
          </>
        )}
        <label className="mobile-set-row">
          <span className="mobile-pptx-ink-switch-text">
            <span className="mobile-set-label">{t('readersPptxInkFinger')}</span>
            <span className="mobile-pptx-ink-hint">{t('readersPptxInkFingerHint')}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="mobile-switch"
            aria-label={t('readersPptxInkFinger')}
            checked={fingerDraws}
            onChange={(event) => onFingerDraws(event.target.checked)}
            data-testid="pptx-ink-finger-switch"
          />
        </label>
      </div>
    </Sheet>
  )
}
