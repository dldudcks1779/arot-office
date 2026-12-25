// The lasso's small menu (approved layout, picture 08): [Color] · [Width] · [Copy] · [Cut] ·
// [Paste] (only when something was copied) · [Delete], over the frame (under it when the page has
// no room above). [Color] and [Width] fold out a row of choices under the buttons. With nothing
// picked it holds [Paste] alone, at the tapped spot. It floats inside the page box (out of the
// flow), so it never moves the document.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Swatch, iconPx } from '../../../../../ds'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { PdfFeatureContext } from '../../../edit/types'
import type { Rgb } from '../../draw/drawGeometry'
import { INK_COLOR_LABELS, inkWidthLabel, inkWidthSamplePx } from '../PresetWindow'
import { INK_COLOR_NAMES, INK_WIDTHS, inkColor } from '../prefs'
import {
  IconLassoCopy,
  IconLassoCut,
  IconLassoDelete,
  IconLassoPaste,
  IconLassoWidth,
} from './icons'

/** Space between the frame and the menu, and from the page edges (CSS px). Tunable. */
const MENU_GAP_PX = 8

/** Where the menu stands: a box in page CSS px it stays clear of. */
export interface LassoMenuAnchor {
  readonly left: number
  readonly top: number
  readonly right: number
  /** Bottom edge, the rotate handle included. */
  readonly bottom: number
}

export interface LassoMenuProps {
  readonly t: PdfFeatureContext['t']
  readonly anchor: LassoMenuAnchor
  readonly pageWidth: number
  readonly pageHeight: number
  /** Something is picked: color, width, copy, cut and delete are offered. */
  readonly picked: boolean
  /** Strokes or shapes are picked (a text box has no width). */
  readonly widths: boolean
  /** The color every picked thing shares, else null. */
  readonly color: Rgb | null
  readonly canPaste: boolean
  readonly onColor: (color: Rgb) => void
  readonly onWidth: (step: number) => void
  readonly onCopy: () => void
  readonly onCut: () => void
  readonly onPaste: () => void
  readonly onDelete: () => void
}

type Fold = 'color' | 'width' | null

function MenuButton(props: {
  readonly label: string
  readonly icon: ReactNode
  readonly onPress: () => void
  readonly testId: string
  readonly expanded?: boolean
}) {
  return (
    <button
      type="button"
      className="m-pdf-lasso-btn"
      onClick={props.onPress}
      aria-expanded={props.expanded}
      data-testid={props.testId}
    >
      {props.icon}
      <span className="m-pdf-lasso-btn-label">{props.label}</span>
    </button>
  )
}

const sameColor = (a: readonly number[], b: readonly number[]) =>
  a.every((v, i) => Math.abs(v - (b[i] ?? -1)) < 1e-6)

export function LassoMenu(props: LassoMenuProps) {
  const { t, anchor, pageWidth, pageHeight } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const [fold, setFold] = useState<Fold>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })

  // measured again whenever its buttons or folded row change
  const { picked, widths, canPaste } = props
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }))
  }, [fold, picked, widths, canPaste])

  // over the frame unless the page has no room above it
  const above = anchor.top - MENU_GAP_PX - size.h
  const top =
    above >= MENU_GAP_PX
      ? above
      : Math.max(0, Math.min(anchor.bottom + MENU_GAP_PX, pageHeight - size.h - MENU_GAP_PX))
  const centre = (anchor.left + anchor.right) / 2
  const left = Math.max(0, Math.min(centre - size.w / 2, pageWidth - size.w - MENU_GAP_PX))

  const toggle = (next: Fold) => setFold((cur) => (cur === next ? null : next))
  const m = iconPx('m')
  return (
    <div
      ref={rootRef}
      className="m-pdf-lasso-menu"
      style={{ left, top }}
      role="toolbar"
      aria-label={t('pdfInkLassoMenu')}
      data-place={above >= MENU_GAP_PX ? 'above' : 'below'}
      data-testid="pdf-ink-lasso-menu"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="m-pdf-lasso-row">
        {props.picked && (
          <MenuButton
            label={t('pdfInkColor')}
            icon={
              <span
                className="m-pdf-lasso-color-dot"
                style={{ background: cssRgb(props.color ?? inkColor('black')) }}
              />
            }
            onPress={() => toggle('color')}
            expanded={fold === 'color'}
            testId="pdf-ink-lasso-color"
          />
        )}
        {props.picked && props.widths && (
          <MenuButton
            label={t('pdfInkWidth')}
            icon={<IconLassoWidth size={m} />}
            onPress={() => toggle('width')}
            expanded={fold === 'width'}
            testId="pdf-ink-lasso-width"
          />
        )}
        {props.picked && (
          <MenuButton
            label={t('pdfInkLassoCopy')}
            icon={<IconLassoCopy size={m} />}
            onPress={props.onCopy}
            testId="pdf-ink-lasso-copy"
          />
        )}
        {props.picked && (
          <MenuButton
            label={t('pdfInkLassoCut')}
            icon={<IconLassoCut size={m} />}
            onPress={props.onCut}
            testId="pdf-ink-lasso-cut"
          />
        )}
        {props.canPaste && (
          <MenuButton
            label={t('pdfInkLassoPaste')}
            icon={<IconLassoPaste size={m} />}
            onPress={props.onPaste}
            testId="pdf-ink-lasso-paste"
          />
        )}
        {props.picked && (
          <MenuButton
            label={t('pdfInkLassoDelete')}
            icon={<IconLassoDelete size={m} />}
            onPress={props.onDelete}
            testId="pdf-ink-lasso-delete"
          />
        )}
      </div>
      {fold === 'color' && props.picked && (
        <div className="m-pdf-lasso-fold" role="group" aria-label={t('pdfInkColor')}>
          {INK_COLOR_NAMES.map((name) => (
            <Swatch
              key={name}
              color={cssRgb(inkColor(name))}
              label={t(INK_COLOR_LABELS[name])}
              selected={props.color !== null && sameColor(props.color, inkColor(name))}
              onSelect={() => props.onColor(inkColor(name))}
              testId={`pdf-ink-lasso-color-${name}`}
            />
          ))}
        </div>
      )}
      {fold === 'width' && props.picked && props.widths && (
        <div className="m-pdf-lasso-fold" role="group" aria-label={t('pdfInkWidth')}>
          {INK_WIDTHS.map((w, i) => (
            <button
              key={w}
              type="button"
              className="m-pdf-lasso-width"
              aria-label={t(inkWidthLabel(w))}
              onClick={() => props.onWidth(i)}
              data-testid={`pdf-ink-lasso-width-${i}`}
            >
              <span className="m-pdf-lasso-width-bar" style={{ height: inkWidthSamplePx(w) }} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
