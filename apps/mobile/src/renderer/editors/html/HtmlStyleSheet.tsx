// Non-modal style sheet (phone/medium) and right-hand docked style panel (tablet >=840px)
// for the selected HTML element. Reuses desktop background-style, image-style and float-position
// helpers so authored inline CSS matches the desktop HTML editor byte for byte.
import { useEffect, useState } from 'react'
import { STANDARD_COLORS, THEME_COLORS, colorSwatchName, type ColorSwatch } from '@genoffice/ui'
import { backgroundPickStyles } from '../../../../../html/src/renderer/document/background-style'
import { parseDeclarations } from '../../../../../html/src/renderer/document/float-position'
import {
  flipImage,
  imageAlignOf,
  imageAlignStyles,
  parseImageTransform,
  rotateImage,
  transformStyles,
} from '../../../../../html/src/renderer/document/image-style'
import { documentFontChoices, fontChoiceStrings } from '../../assets/fonts/fontChoices'
import { IconClose } from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import {
  IconWebChevronDown,
  IconWebFlipH,
  IconWebFlipV,
  IconWebRotateLeft,
  IconWebRotateRight,
} from '../../components/icons/web'
import {
  ActionTiles,
  Button,
  ChoiceGroup,
  IconButton,
  Stepper,
  Swatch,
  SwitchRow,
  iconPx,
} from '../../ds'
import { FontChoices } from '../../ds/FontChoices'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { parsePxNumber, type ComputedSnapshot } from './htmlComputedStyle'
import './htmlStyleSheet.css'

/** Document text and background swatches from the shared @genoffice/ui palette (22 languages). */
const TEXT_SWATCHES: readonly ColorSwatch[] = [
  ...THEME_COLORS.slice(1, 2), // Black
  ...THEME_COLORS.slice(3, 5), // Dark blue-gray, Blue
  ...STANDARD_COLORS.slice(0, 1), // Dark red
  ...STANDARD_COLORS.slice(1, 2), // Red
  ...STANDARD_COLORS.slice(5, 6), // Green
  ...STANDARD_COLORS.slice(7, 8), // Blue
  ...STANDARD_COLORS.slice(9, 10), // Purple
]

const BG_SWATCHES: readonly ColorSwatch[] = [
  ...THEME_COLORS.slice(0, 1), // White
  ...THEME_COLORS.slice(2, 3), // Light gray
  ...STANDARD_COLORS.slice(3, 4), // Yellow
  ...STANDARD_COLORS.slice(4, 5), // Light green
  ...STANDARD_COLORS.slice(6, 7), // Light blue
  ...THEME_COLORS.slice(5, 6), // Orange
  ...THEME_COLORS.slice(3, 4), // Dark blue-gray
]

function swatchHex(swatch: ColorSwatch): string {
  return `#${swatch.hex.toLowerCase()}`
}

const IMAGE_FITS = ['fill', 'contain', 'cover', 'none'] as const
type ImageFit = (typeof IMAGE_FITS)[number]

const MIN_FONT_PX = 8
const MAX_FONT_PX = 200
const FONT_STEP_PX = 2
const MAX_DIMENSION_PX = 5000

/**
 * Builds the `set_style` payload for a width/height input edit, matching desktop
 * `StylePanel.sizeStyle` and `PxInput`: keeps the typed value verbatim as `${raw}px`
 * (no rounding) and, when `lockRatio` is on for an image with positive displayed
 * dimensions, scales the companion axis by the current displayed ratio (`h / w` or `w / h`).
 */
export function computeSizeStyles(
  axis: 'width' | 'height',
  raw: string,
  opts: {
    readonly isImage: boolean
    readonly lockRatio: boolean
    readonly displayedWidth: string
    readonly displayedHeight: string
  },
): Record<string, string> | null {
  const n = Number(raw)
  if (raw.trim() === '' || !Number.isFinite(n) || n < 0 || n > MAX_DIMENSION_PX) return null
  const next: Record<string, string> = { [axis]: `${raw}px` }
  if (!opts.isImage || !opts.lockRatio) return next
  const w = Number(opts.displayedWidth)
  const h = Number(opts.displayedHeight)
  if (!(w > 0 && h > 0)) return next
  const pxVal = Number.parseFloat(next[axis]!)
  if (!Number.isFinite(pxVal)) return next
  if (axis === 'width') next.height = `${Math.round((pxVal * h) / w)}px`
  else next.width = `${Math.round((pxVal * w) / h)}px`
  return next
}

export interface HtmlStyleSheetProps {
  readonly open: boolean
  /** >= 840px: render as a right-hand docked panel instead of a bottom sheet. */
  readonly isTablet: boolean
  readonly tag: string
  readonly tagLabel: string
  readonly selectionId?: number | null
  readonly snapshot: ComputedSnapshot
  /** Raw decoded inline `style` attribute from the selected element, or null when absent. */
  readonly inlineStyle?: string | null
  readonly onStyle: (styles: Record<string, string | null>) => void
  readonly onAttr: (name: string, value: string | null) => void
  readonly onClose: () => void
}

/** Splits an inline `style` attribute into `[property, value]` pairs (matches desktop `ops.ts`). */
export function parseInlineStyleList(
  inlineStyle: string | null | undefined,
): Array<readonly [string, string]> {
  if (!inlineStyle) return []
  const out: Array<readonly [string, string]> = []
  for (const part of inlineStyle.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const i = trimmed.indexOf(':')
    if (i <= 0) continue
    const prop = trimmed.slice(0, i).trim()
    const val = trimmed.slice(i + 1).trim()
    if (prop) out.push([prop, val])
  }
  return out
}

/**
 * Parses custom CSS input into a `set_style` map: `prop: value` sets a property
 * (matching desktop `parseDeclarations`), while `prop:` with an empty value maps to `null`
 * so the declaration can be removed via `set_style`.
 */
export function parseCustomCssStyles(css: string): Record<string, string | null> {
  const out: Record<string, string | null> = { ...parseDeclarations(css) }
  for (const part of css.split(';')) {
    const i = part.indexOf(':')
    if (i < 0) continue
    const prop = part.slice(0, i).trim().toLowerCase()
    const val = part.slice(i + 1).trim()
    if (/^-?[a-z][a-z0-9-]*$/.test(prop) && !val) out[prop] = null
  }
  return out
}

function ColorCustomButton({
  label,
  value,
  onPick,
  testId,
}: {
  readonly label: string
  readonly value: string
  readonly onPick: (hex: string) => void
  readonly testId: string
}) {
  return (
    <label className="web-html-color-custom" aria-label={label} title={label}>
      <input
        type="color"
        className="web-html-color-native"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#111827'}
        onChange={(e) => onPick(e.target.value.toLowerCase())}
        data-testid={testId}
      />
      <span className="web-html-color-custom-ring" aria-hidden="true">
        +
      </span>
    </label>
  )
}

function ImageStyleSections({
  snapshot,
  inlineStyle,
  onStyle,
  onAttr,
}: Pick<HtmlStyleSheetProps, 'snapshot' | 'inlineStyle' | 'onStyle' | 'onAttr'>) {
  const { t } = useMobileLocale()
  const [lockRatio, setLockRatio] = useState(true)
  const [altDraft, setAltDraft] = useState(snapshot.image?.alt ?? '')
  const [widthDraft, setWidthDraft] = useState(snapshot.width)
  const [heightDraft, setHeightDraft] = useState(snapshot.height)

  useEffect(() => {
    setAltDraft(snapshot.image?.alt ?? '')
  }, [snapshot.image?.alt])
  useEffect(() => {
    setWidthDraft(snapshot.width)
  }, [snapshot.width])
  useEffect(() => {
    setHeightDraft(snapshot.height)
  }, [snapshot.height])

  const inlineDecls = parseInlineStyleList(inlineStyle)
  const inlineMap = new Map(inlineDecls.map(([k, v]) => [k.toLowerCase(), v]))
  const hasInlineProp = (prop: string) => inlineStyle === undefined || inlineMap.has(prop)
  const hasAlignInline =
    inlineStyle === undefined || inlineMap.has('margin-left') || inlineMap.has('margin-right')
  const clearImageAlign = () => {
    const styles: Record<string, null> = { 'margin-left': null, 'margin-right': null }
    if (inlineStyle === undefined || inlineMap.get('display') === 'block') styles.display = null
    onStyle(styles)
  }

  const currentTransform = parseImageTransform(snapshot.transform)
  const currentAlign = imageAlignOf(snapshot.marginLeft, snapshot.marginRight)
  const currentFit: ImageFit = (IMAGE_FITS as readonly string[]).includes(snapshot.objectFit)
    ? (snapshot.objectFit as ImageFit)
    : 'fill'
  const natural = snapshot.image

  const applyDimension = (axis: 'width' | 'height', raw: string) => {
    if (axis === 'width') setWidthDraft(raw)
    else setHeightDraft(raw)
    const styles = computeSizeStyles(axis, raw, {
      isImage: true,
      lockRatio,
      displayedWidth: snapshot.width,
      displayedHeight: snapshot.height,
    })
    if (!styles) return
    if (axis === 'width' && styles.height) setHeightDraft(styles.height.replace(/px$/, ''))
    if (axis === 'height' && styles.width) setWidthDraft(styles.width.replace(/px$/, ''))
    onStyle(styles)
  }

  const sizeHeading =
    natural && natural.naturalWidth > 0
      ? `${t('webHtmlStyleSizeSection')} (${t('webHtmlStyleImageNatural', {
          w: natural.naturalWidth,
          h: natural.naturalHeight,
        })})`
      : t('webHtmlStyleSizeSection')

  return (
    <div className="web-html-style-panel">
      <section className="web-html-style-section" aria-label={t('webHtmlStyleImageSection')}>
        <h3 className="web-html-style-heading">{t('webHtmlStyleImageSection')}</h3>
        <ActionTiles
          items={[
            {
              id: 'flipH',
              label: t('webHtmlStyleImageFlipH'),
              icon: <IconWebFlipH size={iconPx('m')} />,
              onPress: () => onStyle(transformStyles(flipImage(currentTransform, 'h'))),
              testId: 'web-html-img-flip-h',
            },
            {
              id: 'flipV',
              label: t('webHtmlStyleImageFlipV'),
              icon: <IconWebFlipV size={iconPx('m')} />,
              onPress: () => onStyle(transformStyles(flipImage(currentTransform, 'v'))),
              testId: 'web-html-img-flip-v',
            },
            {
              id: 'rotL',
              label: t('webHtmlStyleImageRotateL'),
              icon: <IconWebRotateLeft size={iconPx('m')} />,
              onPress: () => onStyle(transformStyles(rotateImage(currentTransform, -1))),
              testId: 'web-html-img-rot-l',
            },
            {
              id: 'rotR',
              label: t('webHtmlStyleImageRotateR'),
              icon: <IconWebRotateRight size={iconPx('m')} />,
              onPress: () => onStyle(transformStyles(rotateImage(currentTransform, 1))),
              testId: 'web-html-img-rot-r',
            },
          ]}
        />
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleImageAlign')}>
        <div className="web-html-style-row">
          <h3 className="web-html-style-heading">{t('webHtmlStyleImageAlign')}</h3>
          <Button
            variant="ghost"
            disabled={!hasAlignInline}
            onClick={clearImageAlign}
            data-testid="web-html-clear-img-align"
          >
            {t('webHtmlStyleClear')}
          </Button>
        </div>
        <ChoiceGroup
          label={t('webHtmlStyleImageAlign')}
          layout="row"
          activation="manual"
          value={currentAlign}
          options={[
            {
              value: 'left',
              label: t('webHtmlStyleAlignLeft'),
              testId: 'web-html-img-align-left',
            },
            {
              value: 'center',
              label: t('webHtmlStyleAlignCenter'),
              testId: 'web-html-img-align-center',
            },
            {
              value: 'right',
              label: t('webHtmlStyleAlignRight'),
              testId: 'web-html-img-align-right',
            },
          ]}
          onChange={(val) => onStyle(imageAlignStyles(val))}
        />
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleImageFit')}>
        <div className="web-html-style-row">
          <h3 className="web-html-style-heading">{t('webHtmlStyleImageFit')}</h3>
          <Button
            variant="ghost"
            disabled={!hasInlineProp('object-fit')}
            onClick={() => onStyle({ 'object-fit': null })}
            data-testid="web-html-clear-fit"
          >
            {t('webHtmlStyleClear')}
          </Button>
        </div>
        <ChoiceGroup
          label={t('webHtmlStyleImageFit')}
          activation="manual"
          value={currentFit}
          options={[
            { value: 'fill', label: t('webHtmlStyleImageFitFill'), testId: 'web-html-fit-fill' },
            {
              value: 'contain',
              label: t('webHtmlStyleImageFitContain'),
              testId: 'web-html-fit-contain',
            },
            { value: 'cover', label: t('webHtmlStyleImageFitCover'), testId: 'web-html-fit-cover' },
            { value: 'none', label: t('webHtmlStyleImageFitNone'), testId: 'web-html-fit-none' },
          ]}
          onChange={(val) => onStyle({ 'object-fit': val })}
        />
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleSizeSection')}>
        <div className="web-html-style-row">
          <h3 className="web-html-style-heading">{sizeHeading}</h3>
          <Button
            variant="ghost"
            onClick={() => onStyle({ width: null, height: null })}
            data-testid="web-html-img-reset-size"
          >
            {t('webHtmlStyleImageResetSize')}
          </Button>
        </div>
        <div className="web-html-switch-card">
          <SwitchRow
            title={t('webHtmlStyleImageLockRatio')}
            checked={lockRatio}
            onChange={setLockRatio}
            testId="web-html-img-lock-ratio"
          />
        </div>
        <div className="web-html-size-grid">
          <label className="web-html-field">
            <span className="web-html-field-label">{t('webHtmlStyleWidth')}</span>
            <span className="web-html-input-wrap">
              <input
                type="number"
                className="web-html-input"
                min={0}
                max={MAX_DIMENSION_PX}
                value={widthDraft}
                onChange={(e) => applyDimension('width', e.target.value)}
                onBlur={() => {
                  if (widthDraft.trim() === '') setWidthDraft(snapshot.width)
                }}
                data-testid="web-html-size-width"
              />
              <span className="web-html-input-unit">px</span>
            </span>
          </label>
          <label className="web-html-field">
            <span className="web-html-field-label">{t('webHtmlStyleHeight')}</span>
            <span className="web-html-input-wrap">
              <input
                type="number"
                className="web-html-input"
                min={0}
                max={MAX_DIMENSION_PX}
                value={heightDraft}
                onChange={(e) => applyDimension('height', e.target.value)}
                onBlur={() => {
                  if (heightDraft.trim() === '') setHeightDraft(snapshot.height)
                }}
                data-testid="web-html-size-height"
              />
              <span className="web-html-input-unit">px</span>
            </span>
          </label>
        </div>
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleImageAlt')}>
        <h3 className="web-html-style-heading">{t('webHtmlStyleImageAlt')}</h3>
        <div className="web-html-css-row">
          <span className="web-html-input-wrap">
            <input
              type="text"
              className="web-html-input"
              value={altDraft}
              onChange={(e) => setAltDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onAttr('alt', altDraft)
                }
              }}
              aria-label={t('webHtmlStyleImageAlt')}
              data-testid="web-html-img-alt-input"
            />
          </span>
          <Button
            variant="primary"
            onClick={() => onAttr('alt', altDraft)}
            data-testid="web-html-img-alt-apply"
          >
            {t('webHtmlStyleCustomCssApply')}
          </Button>
        </div>
      </section>
    </div>
  )
}

function firstFontFamily(css: string | undefined): string | null {
  const match = /^\s*(?:"([^"]+)"|'([^']+)'|([^,]+))/.exec(css ?? '')
  return (match?.[1] ?? match?.[2] ?? match?.[3])?.trim() || null
}

const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
])

function HtmlFontField({
  family,
  hasInline,
  onStyle,
}: {
  readonly family: string | null
  readonly hasInline: boolean
  readonly onStyle: HtmlStyleSheetProps['onStyle']
}) {
  const { lang } = useMobileLocale()
  const labels = fontChoiceStrings(lang)
  const [open, setOpen] = useState(false)
  const value = hasInline ? family : ''
  const currentLabel = hasInline
    ? (family ?? labels.defaultFont)
    : [labels.defaultFont, family].filter(Boolean).join(' · ')

  return (
    <>
      <div className="web-html-style-row">
        <span className="web-html-row-label">{labels.font}</span>
        <Button
          aria-label={`${labels.font}: ${currentLabel}`}
          aria-expanded={open}
          onClick={() => setOpen((previous) => !previous)}
          data-testid="web-html-font-current"
        >
          {currentLabel}
        </Button>
      </div>
      {open && (
        <FontChoices
          label={labels.font}
          options={[
            { value: '', label: labels.defaultFont },
            ...documentFontChoices(family).filter(({ value: name }) => !name.includes(';')),
          ]}
          value={value}
          testId="web-html-font-choices"
          onChange={(next) => {
            setOpen(false)
            if (next === value || next.includes(';')) return
            const css = !next
              ? null
              : GENERIC_FAMILIES.has(next.toLowerCase())
                ? next
                : `"${next.replace(/[\\"]/g, '\\$&')}"`
            onStyle({ 'font-family': css })
          }}
        />
      )}
    </>
  )
}

function TextBoxStyleSections({
  snapshot,
  inlineStyle,
  selectionId,
  onStyle,
}: Pick<HtmlStyleSheetProps, 'snapshot' | 'inlineStyle' | 'selectionId' | 'onStyle'>) {
  const { t, lang } = useMobileLocale()
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [cssDraft, setCssDraft] = useState('')
  const [widthDraft, setWidthDraft] = useState(snapshot.width)
  const [heightDraft, setHeightDraft] = useState(snapshot.height)

  useEffect(() => {
    setWidthDraft(snapshot.width)
  }, [snapshot.width])
  useEffect(() => {
    setHeightDraft(snapshot.height)
  }, [snapshot.height])

  const inlineDecls = parseInlineStyleList(inlineStyle)
  const inlineMap = new Map(inlineDecls.map(([k, v]) => [k.toLowerCase(), v]))
  const hasInlineProp = (prop: string) => inlineStyle === undefined || inlineMap.has(prop)

  const bold = Number(snapshot.fontWeight) >= 600
  const italic = snapshot.fontStyle === 'italic'
  const fontSize = Math.max(MIN_FONT_PX, Math.round(parsePxNumber(snapshot.fontSize, 16)))
  const padding = Math.max(0, Math.round(parsePxNumber(snapshot.padding, 0)))
  const radius = Math.max(0, Math.round(parsePxNumber(snapshot.borderRadius, 0)))
  const opacityRaw = Number.parseFloat(snapshot.opacity)
  const opacityPct = Number.isFinite(opacityRaw)
    ? Math.max(0, Math.min(100, Math.round(opacityRaw * 100)))
    : 100
  const align = ['left', 'center', 'right', 'justify'].includes(snapshot.textAlign)
    ? (snapshot.textAlign as 'left' | 'center' | 'right' | 'justify')
    : 'left'

  const applyDimension = (axis: 'width' | 'height', raw: string) => {
    if (axis === 'width') setWidthDraft(raw)
    else setHeightDraft(raw)
    const styles = computeSizeStyles(axis, raw, {
      isImage: false,
      lockRatio: false,
      displayedWidth: snapshot.width,
      displayedHeight: snapshot.height,
    })
    if (!styles) return
    onStyle(styles)
  }

  const applyCustomCss = () => {
    const decls = parseCustomCssStyles(cssDraft.trim())
    if (Object.keys(decls).length === 0) return
    onStyle(decls)
    setCssDraft('')
  }

  return (
    <div className="web-html-style-panel">
      <section className="web-html-style-section" aria-label={t('webHtmlStyleTextSection')}>
        <HtmlFontField
          key={selectionId}
          family={firstFontFamily(snapshot.fontFamily || inlineMap.get('font-family'))}
          hasInline={inlineMap.has('font-family')}
          onStyle={onStyle}
        />
        <h3 className="web-html-style-heading">{t('webHtmlStyleTextSection')}</h3>
        <div className="web-html-toggle-pair">
          <Button
            pressed={bold}
            onClick={() => onStyle({ 'font-weight': bold ? '400' : '700' })}
            data-testid="web-html-style-bold"
          >
            <b>{t('webHtmlStyleBold')}</b>
          </Button>
          <Button
            pressed={italic}
            onClick={() => onStyle({ 'font-style': italic ? 'normal' : 'italic' })}
            data-testid="web-html-style-italic"
          >
            <i>{t('webHtmlStyleItalic')}</i>
          </Button>
        </div>

        <div className="web-html-style-row">
          <span className="web-html-row-label">{t('webHtmlStyleFontSize')}</span>
          <div className="web-html-control-group">
            <Stepper
              label={t('webHtmlStyleFontSize')}
              value={fontSize}
              min={MIN_FONT_PX}
              max={MAX_FONT_PX}
              step={FONT_STEP_PX}
              formatValue={(v) => `${v}px`}
              decreaseLabel={t('webHtmlStyleFontSizeDec')}
              increaseLabel={t('webHtmlStyleFontSizeInc')}
              onChange={(v) => onStyle({ 'font-size': `${v}px` })}
              testId="web-html-style-fontsize"
              decreaseTestId="web-html-style-fontsize-dec"
              increaseTestId="web-html-style-fontsize-inc"
            />
            <IconButton
              label={t('webHtmlStyleClearProp', { prop: t('webHtmlStyleFontSize') })}
              icon={<IconClose size={iconPx('s')} />}
              disabled={!hasInlineProp('font-size')}
              onClick={() => onStyle({ 'font-size': null })}
              data-testid="web-html-clear-fontsize"
            />
          </div>
        </div>

        <div className="web-html-field">
          <div className="web-html-style-row">
            <span className="web-html-field-label">{t('webHtmlStyleAlign')}</span>
            <Button
              variant="ghost"
              disabled={!hasInlineProp('text-align')}
              onClick={() => onStyle({ 'text-align': null })}
              data-testid="web-html-clear-align"
            >
              {t('webHtmlStyleClear')}
            </Button>
          </div>
          <ChoiceGroup
            label={t('webHtmlStyleAlign')}
            activation="manual"
            value={align}
            options={[
              { value: 'left', label: t('webHtmlStyleAlignLeft'), testId: 'web-html-align-left' },
              {
                value: 'center',
                label: t('webHtmlStyleAlignCenter'),
                testId: 'web-html-align-center',
              },
              {
                value: 'right',
                label: t('webHtmlStyleAlignRight'),
                testId: 'web-html-align-right',
              },
              {
                value: 'justify',
                label: t('webHtmlStyleAlignJustify'),
                testId: 'web-html-align-justify',
              },
            ]}
            onChange={(val) => onStyle({ 'text-align': val })}
          />
        </div>

        <div className="web-html-field">
          <span className="web-html-field-label">{t('webHtmlStyleColor')}</span>
          <div className="web-html-swatch-row">
            <button
              type="button"
              className="ds-swatch"
              aria-label={t('webHtmlStyleColorNone')}
              title={t('webHtmlStyleColorNone')}
              aria-pressed={snapshot.color === ''}
              onClick={() => onStyle({ color: null })}
              data-testid="web-html-color-none"
            >
              <span className="ds-swatch-face web-html-swatch-none" aria-hidden="true" />
            </button>
            {TEXT_SWATCHES.map((swatch) => {
              const hex = swatchHex(swatch)
              return (
                <Swatch
                  key={hex}
                  label={colorSwatchName(lang, swatch)}
                  color={hex}
                  selected={snapshot.color.toLowerCase() === hex}
                  onSelect={() => onStyle({ color: hex })}
                  testId={`web-html-color-${swatch.hex.toLowerCase()}`}
                />
              )
            })}
            <ColorCustomButton
              label={t('webHtmlStyleColorCustom')}
              value={snapshot.color}
              onPick={(hex) => onStyle({ color: hex })}
              testId="web-html-color-custom"
            />
          </div>
        </div>
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleBoxSection')}>
        <h3 className="web-html-style-heading">{t('webHtmlStyleBoxSection')}</h3>
        <div className="web-html-field">
          <span className="web-html-field-label">{t('webHtmlStyleBgColor')}</span>
          <div className="web-html-swatch-row">
            <button
              type="button"
              className="ds-swatch"
              aria-label={t('webHtmlStyleColorNone')}
              title={t('webHtmlStyleColorNone')}
              aria-pressed={snapshot.background === ''}
              onClick={() => onStyle(backgroundPickStyles(null, snapshot.backgroundImage))}
              data-testid="web-html-bg-none"
            >
              <span className="ds-swatch-face web-html-swatch-none" aria-hidden="true" />
            </button>
            {BG_SWATCHES.map((swatch) => {
              const hex = swatchHex(swatch)
              return (
                <Swatch
                  key={hex}
                  label={colorSwatchName(lang, swatch)}
                  color={hex}
                  selected={snapshot.background.toLowerCase() === hex}
                  onSelect={() => onStyle(backgroundPickStyles(hex, snapshot.backgroundImage))}
                  testId={`web-html-bg-${swatch.hex.toLowerCase()}`}
                />
              )
            })}
            <ColorCustomButton
              label={t('webHtmlStyleColorCustom')}
              value={snapshot.background}
              onPick={(hex) => onStyle(backgroundPickStyles(hex, snapshot.backgroundImage))}
              testId="web-html-bg-custom"
            />
          </div>
        </div>

        <div className="web-html-style-row">
          <span className="web-html-row-label">{t('webHtmlStylePadding')}</span>
          <div className="web-html-control-group">
            <Stepper
              label={t('webHtmlStylePadding')}
              value={padding}
              min={0}
              max={200}
              step={4}
              formatValue={(v) => `${v}px`}
              decreaseLabel={`${t('webHtmlStylePadding')} ${t('webHtmlStyleDecrease')}`}
              increaseLabel={`${t('webHtmlStylePadding')} ${t('webHtmlStyleIncrease')}`}
              onChange={(v) => onStyle({ padding: `${v}px` })}
              testId="web-html-style-padding"
              decreaseTestId="web-html-style-padding-dec"
              increaseTestId="web-html-style-padding-inc"
            />
            <IconButton
              label={t('webHtmlStyleClearProp', { prop: t('webHtmlStylePadding') })}
              icon={<IconClose size={iconPx('s')} />}
              disabled={!hasInlineProp('padding')}
              onClick={() => onStyle({ padding: null })}
              data-testid="web-html-clear-padding"
            />
          </div>
        </div>

        <div className="web-html-style-row">
          <span className="web-html-row-label">{t('webHtmlStyleRadius')}</span>
          <div className="web-html-control-group">
            <Stepper
              label={t('webHtmlStyleRadius')}
              value={radius}
              min={0}
              max={100}
              step={2}
              formatValue={(v) => `${v}px`}
              decreaseLabel={`${t('webHtmlStyleRadius')} ${t('webHtmlStyleDecrease')}`}
              increaseLabel={`${t('webHtmlStyleRadius')} ${t('webHtmlStyleIncrease')}`}
              onChange={(v) => onStyle({ 'border-radius': `${v}px` })}
              testId="web-html-style-radius"
              decreaseTestId="web-html-style-radius-dec"
              increaseTestId="web-html-style-radius-inc"
            />
            <IconButton
              label={t('webHtmlStyleClearProp', { prop: t('webHtmlStyleRadius') })}
              icon={<IconClose size={iconPx('s')} />}
              disabled={!hasInlineProp('border-radius')}
              onClick={() => onStyle({ 'border-radius': null })}
              data-testid="web-html-clear-radius"
            />
          </div>
        </div>

        <div className="web-html-style-row">
          <span className="web-html-row-label">{t('webHtmlStyleOpacity')}</span>
          <div className="web-html-control-group">
            <Stepper
              label={t('webHtmlStyleOpacity')}
              value={opacityPct}
              min={0}
              max={100}
              step={10}
              formatValue={(v) => `${v}%`}
              decreaseLabel={`${t('webHtmlStyleOpacity')} ${t('webHtmlStyleDecrease')}`}
              increaseLabel={`${t('webHtmlStyleOpacity')} ${t('webHtmlStyleIncrease')}`}
              onChange={(v) => onStyle({ opacity: String(Number((v / 100).toFixed(2))) })}
              testId="web-html-style-opacity"
              decreaseTestId="web-html-style-opacity-dec"
              increaseTestId="web-html-style-opacity-inc"
            />
            <IconButton
              label={t('webHtmlStyleClearProp', { prop: t('webHtmlStyleOpacity') })}
              icon={<IconClose size={iconPx('s')} />}
              disabled={!hasInlineProp('opacity')}
              onClick={() => onStyle({ opacity: null })}
              data-testid="web-html-clear-opacity"
            />
          </div>
        </div>
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleSizeSection')}>
        <div className="web-html-style-row">
          <h3 className="web-html-style-heading">{t('webHtmlStyleSizeSection')}</h3>
          <Button
            variant="ghost"
            onClick={() => onStyle({ width: null, height: null })}
            data-testid="web-html-size-auto"
          >
            {t('webHtmlStyleSizeAuto')}
          </Button>
        </div>
        <div className="web-html-size-grid">
          <label className="web-html-field">
            <span className="web-html-field-label">{t('webHtmlStyleWidth')}</span>
            <span className="web-html-input-wrap">
              <input
                type="number"
                className="web-html-input"
                min={0}
                max={MAX_DIMENSION_PX}
                value={widthDraft}
                onChange={(e) => applyDimension('width', e.target.value)}
                onBlur={() => {
                  if (widthDraft.trim() === '') setWidthDraft(snapshot.width)
                }}
                data-testid="web-html-size-width"
              />
              <span className="web-html-input-unit">px</span>
            </span>
          </label>
          <label className="web-html-field">
            <span className="web-html-field-label">{t('webHtmlStyleHeight')}</span>
            <span className="web-html-input-wrap">
              <input
                type="number"
                className="web-html-input"
                min={0}
                max={MAX_DIMENSION_PX}
                value={heightDraft}
                onChange={(e) => applyDimension('height', e.target.value)}
                onBlur={() => {
                  if (heightDraft.trim() === '') setHeightDraft(snapshot.height)
                }}
                data-testid="web-html-size-height"
              />
              <span className="web-html-input-unit">px</span>
            </span>
          </label>
        </div>
      </section>

      <section className="web-html-style-section" aria-label={t('webHtmlStyleCustomCss')}>
        <button
          type="button"
          className="web-html-disclosure"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((prev) => !prev)}
          data-testid="web-html-custom-css-toggle"
        >
          <span>{t('webHtmlStyleCustomCss')}</span>
          <IconWebChevronDown size={iconPx('s')} />
        </button>
        {advancedOpen && (
          <>
            <div className="web-html-css-row">
              <span className="web-html-input-wrap">
                <input
                  type="text"
                  className="web-html-input"
                  placeholder="letter-spacing: 1px; border: 1px solid #cbd5e1"
                  value={cssDraft}
                  onChange={(e) => setCssDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      applyCustomCss()
                    }
                  }}
                  aria-label={t('webHtmlStyleCustomCss')}
                  data-testid="web-html-custom-css-input"
                />
              </span>
              <Button
                variant="primary"
                onClick={applyCustomCss}
                data-testid="web-html-custom-css-apply"
              >
                {t('webHtmlStyleCustomCssApply')}
              </Button>
            </div>
            {inlineDecls.length > 0 && (
              <ul
                className="web-html-inline-list"
                aria-label={t('webHtmlStyleAppliedList')}
                data-testid="web-html-inline-style-list"
              >
                {inlineDecls.map(([prop, val], idx) => (
                  <li key={`${prop.toLowerCase()}-${idx}`} className="web-html-inline-item">
                    <code className="web-html-inline-decl">
                      {prop}: {val}
                    </code>
                    <IconButton
                      label={t('webHtmlStyleClearProp', { prop })}
                      icon={<IconClose size={iconPx('s')} />}
                      onClick={() => onStyle({ [prop]: null })}
                      data-testid={`web-html-clear-prop-${prop.toLowerCase()}`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  )
}

export function HtmlStyleSheet({
  open,
  isTablet,
  tag,
  tagLabel,
  selectionId,
  snapshot,
  inlineStyle,
  onStyle,
  onAttr,
  onClose,
}: HtmlStyleSheetProps) {
  const { t } = useMobileLocale()
  useBackLayer(open && isTablet, onClose)

  if (!open) return null

  const body =
    tag === 'img' ? (
      <ImageStyleSections
        snapshot={snapshot}
        inlineStyle={inlineStyle}
        onStyle={onStyle}
        onAttr={onAttr}
      />
    ) : (
      <TextBoxStyleSections
        snapshot={snapshot}
        inlineStyle={inlineStyle}
        selectionId={selectionId}
        onStyle={onStyle}
      />
    )

  if (isTablet) {
    return (
      <aside
        className="web-html-side-panel"
        aria-label={t('webHtmlStyle')}
        data-testid="web-html-style-panel"
      >
        <div className="web-html-side-panel-head">
          <div className="mobile-sheet-title-wrap">
            <h2 className="mobile-sheet-title">{t('webHtmlStyle')}</h2>
            <span className="web-html-tag-pill">&lt;{tagLabel}&gt;</span>
          </div>
          <IconButton
            label={t('webHtmlStyleClose')}
            icon={<IconClose size={iconPx('m')} />}
            onClick={onClose}
            data-testid="web-html-style-close"
          />
        </div>
        <div className="web-html-side-panel-body">{body}</div>
      </aside>
    )
  }

  return (
    <Sheet
      open
      modal={false}
      title={`${t('webHtmlStyle')} · <${tagLabel}>`}
      closeLabel={t('webHtmlStyleClose')}
      onClose={onClose}
      testId="web-html-style-sheet"
    >
      {body}
    </Sheet>
  )
}
