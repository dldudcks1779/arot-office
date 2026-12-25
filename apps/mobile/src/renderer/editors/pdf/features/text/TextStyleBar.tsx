// The secondary bar while typing in a text box (spec 3.3, design system 5.4/5.6):
// bold, size, color and one of the three app fonts, plus delete and confirm. Every
// button keeps the focus in the input box (pointerdown default prevented), so the
// keyboard stays up; color and font swap the row in place instead of opening a sheet.
// The main row keeps delete and confirm visible while the formatting controls can scroll.
import { IconButton, Stepper, Swatch, iconPx } from '../../../../ds'
import { FontChoices } from '../../../../ds/FontChoices'
import { useState, type ReactNode } from 'react'
import type { Params } from '@genoffice/i18n'
import { COLOR_PRESETS } from '../../../../../../../pdf/src/renderer/color-presets'
import type { MobileStringKey } from '../../../../i18n/strings'
import { IconTextBack, IconTextBold, IconTextConfirm, IconTextDelete } from './icons'
import { TEXT_FONTS, TEXT_SIZES, fontCss, type TextFontId } from './textModel'

export interface TextStyleState {
  readonly bold: boolean
  readonly size: number
  /** CSS hex; undefined = the document's own color (edits only). */
  readonly color: string | undefined
  /** undefined = the document's own face (edits only). */
  readonly font: TextFontId | undefined
  /** Editing document text: "the document's own" is a choice for color and font. */
  readonly documentStyle: boolean
  /** Shown on the document-color swatch. */
  readonly documentInk?: string
  readonly documentFontNames?: readonly string[]
}

export interface TextStyleBarProps {
  readonly state: TextStyleState
  readonly busy: boolean
  readonly t: (key: MobileStringKey, params?: Params) => string
  onBold(): void
  onSize(dir: 1 | -1): void
  onColor(color: string | undefined): void
  onFont(font: TextFontId | undefined): void
  onDelete(): void
  onConfirm(): void
}

type Panel = 'main' | 'color' | 'font'

const keepFocus = (e: { preventDefault(): void }) => e.preventDefault()

function BarButton({
  label,
  pressed,
  disabled,
  onPress,
  testId,
  className,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onPress: () => void
  testId?: string
  className?: string
  children: ReactNode
}) {
  return (
    <IconButton
      className={`m-pdf-text-btn${className ? ` ${className}` : ''}`}
      label={label}
      pressed={pressed}
      disabled={disabled}
      data-testid={testId}
      onPointerDown={keepFocus}
      onClick={onPress}
      icon={children}
    />
  )
}

export function TextStyleBar({ state, busy, t, ...on }: TextStyleBarProps) {
  const [panel, setPanel] = useState<Panel>('main')
  const documentLabel = t('pdfTextFontDocument')
  const documentNames = state.documentFontNames?.join(' / ')
  const documentFontLabel = documentNames
    ? documentLabel + ' (' + documentNames + ')'
    : documentLabel
  const fontLabel = TEXT_FONTS.find((font) => font.id === state.font)?.label ?? documentFontLabel
  const back = (
    <BarButton label={t('pdfTextBack')} onPress={() => setPanel('main')} testId="pdf-text-back">
      <IconTextBack size={iconPx('m')} />
    </BarButton>
  )
  return (
    <div
      className="m-pdf-text-bar"
      role="toolbar"
      aria-label={t('pdfTextStyleBar')}
      data-testid="pdf-text-bar"
    >
      {panel === 'main' && (
        <>
          <div className="m-pdf-text-bar-scroll">
            <BarButton
              label={t('pdfTextBold')}
              pressed={state.bold}
              onPress={on.onBold}
              testId="pdf-text-bold"
            >
              <IconTextBold size={iconPx('m')} />
            </BarButton>
            <div className="m-pdf-text-size" onPointerDown={keepFocus}>
              <Stepper
                label={t('pdfTextSize')}
                decreaseLabel={t('pdfTextSizeDown')}
                increaseLabel={t('pdfTextSizeUp')}
                decreaseTestId="pdf-text-size-down"
                increaseTestId="pdf-text-size-up"
                value={state.size}
                min={TEXT_SIZES[0]!}
                max={TEXT_SIZES[TEXT_SIZES.length - 1]!}
                formatValue={(v) => (
                  <span data-testid="pdf-text-size">{Math.round(v * 10) / 10}</span>
                )}
                onChange={(next) => on.onSize(next > state.size ? 1 : -1)}
              />
            </div>
            <BarButton
              label={t('pdfTextColor')}
              onPress={() => setPanel('color')}
              testId="pdf-text-color"
            >
              <span
                className="m-pdf-text-swatch"
                data-document={state.color === undefined || undefined}
                style={{ background: state.color ?? state.documentInk }}
              />
            </BarButton>
            <button
              type="button"
              className="m-pdf-text-btn m-pdf-text-font"
              aria-label={`${t('pdfTextFont')}: ${fontLabel}`}
              title={fontLabel}
              data-testid="pdf-text-font"
              data-document={state.font === undefined || undefined}
              onPointerDown={keepFocus}
              onClick={() => setPanel('font')}
              style={{ fontFamily: fontCss(state.font) }}
            >
              <span>{state.font ? fontLabel : (documentNames ?? documentLabel)}</span>
            </button>
          </div>
          <BarButton
            label={t('pdfTextDelete')}
            onPress={on.onDelete}
            disabled={busy}
            testId="pdf-text-delete"
            className="m-pdf-text-btn-danger"
          >
            <IconTextDelete size={iconPx('m')} />
          </BarButton>
          <BarButton
            label={t('pdfTextDone')}
            onPress={on.onConfirm}
            disabled={busy}
            testId="pdf-text-confirm"
            className="m-pdf-text-btn-primary"
          >
            <IconTextConfirm size={iconPx('m')} />
          </BarButton>
        </>
      )}
      {panel === 'color' && (
        <>
          {back}
          <div
            className="m-pdf-text-bar-scroll"
            role="group"
            onPointerDown={keepFocus}
            aria-label={t('pdfTextColor')}
          >
            {state.documentStyle && (
              <button
                type="button"
                aria-pressed={state.color === undefined}
                className="m-pdf-text-btn"
                aria-label={t('pdfTextColorDocument')}
                title={t('pdfTextColorDocument')}
                onPointerDown={keepFocus}
                onClick={() => {
                  on.onColor(undefined)
                  setPanel('main')
                }}
              >
                <span
                  className="m-pdf-text-swatch"
                  data-document
                  style={{ background: state.documentInk }}
                />
              </button>
            )}
            {COLOR_PRESETS.map((hex) => (
              <Swatch
                key={hex}
                color={hex}
                label={`${t('pdfTextColor')} ${hex}`}
                selected={state.color?.toLowerCase() === hex.toLowerCase()}
                testId={`pdf-text-color-${hex.toLowerCase()}`}
                onSelect={() => {
                  on.onColor(hex.toLowerCase())
                  setPanel('main')
                }}
              />
            ))}
          </div>
        </>
      )}
      {panel === 'font' && (
        <>
          {back}
          <div className="m-pdf-text-bar-scroll" onPointerDown={keepFocus}>
            <FontChoices<TextFontId | 'document'>
              label={t('pdfTextFont')}
              layout="row"
              value={state.font ?? (state.documentStyle ? 'document' : null)}
              options={[
                ...(state.documentStyle
                  ? [
                      {
                        value: 'document' as const,
                        label: documentFontLabel,
                        testId: 'pdf-text-font-document',
                      },
                    ]
                  : []),
                ...TEXT_FONTS.map((f) => ({
                  value: f.id,
                  label: f.label,
                  previewFamily: f.css,
                  testId: `pdf-text-font-${f.id}`,
                })),
              ]}
              onChange={(font) => {
                on.onFont(font === 'document' ? undefined : font)
                setPanel('main')
              }}
            />
          </div>
        </>
      )}
    </div>
  )
}
