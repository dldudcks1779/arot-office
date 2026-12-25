/**
 * The PC ink tools' group on the annotate tab (spec S14, approved layout):
 * [Pen ▾] (fountain or ballpoint, width, colour), [Hand highlighter], [Annotation
 * text box] and [Eraser]. An armed tool shows the selected look of DESIGN.md (light
 * indigo plate, indigo icon). The hand highlighter's colour and width open on a
 * right click, as the selection bar's highlight pens do.
 */
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { cssRgb, type DrawTool } from '../DrawLayer'
import { RbCaret } from '../icons'
import {
  IconBallpoint,
  IconEraser,
  IconFountainPen,
  IconHandHighlighter,
  IconTextBox,
} from './ink-icons'
import {
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_WIDTHS,
  PEN_COLORS,
  PEN_WIDTHS,
  sameRgb,
  type InkColorName,
  type InkPrefs,
  type PenKind,
} from './ink-prefs'
import './ink.css'

export interface InkRibbonLabels {
  pen: string
  penHint: string
  penMenu: string
  fountain: string
  ballpoint: string
  kind: string
  width: string
  color: string
  highlighter: string
  highlighterHint: string
  textBox: string
  textBoxHint: string
  eraser: string
  eraserHint: string
  /** The colour chips' names (ink-prefs.ts `inkColorNames`) */
  colorNames: Record<InkColorName, string>
}

export function InkRibbon({
  tool,
  prefs,
  disabled,
  labels,
  onTool,
  onPrefs,
}: {
  tool: DrawTool | null
  prefs: InkPrefs
  disabled: boolean
  labels: InkRibbonLabels
  /** Arm `tool`, or disarm it when it is already armed */
  onTool: (tool: 'pen' | 'highlighter' | 'eraser' | 'textbox') => void
  onPrefs: (prefs: InkPrefs) => void
}): ReactElement {
  const [menu, setMenu] = useState<'pen' | 'highlighter' | null>(null)
  const penWrap = useRef<HTMLDivElement>(null)
  const hlWrap = useRef<HTMLDivElement>(null)

  // a press outside the open menu closes it (the press that opened it is inside)
  useEffect(() => {
    if (!menu) return
    const onDown = (e: PointerEvent) => {
      const wrap = menu === 'pen' ? penWrap.current : hlWrap.current
      if (wrap && !wrap.contains(e.target as Node)) setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const PenIcon = prefs.penKind === 'fountain' ? IconFountainPen : IconBallpoint
  const on = (t: DrawTool) => (tool === t ? ' active pdf-ink-on' : '')

  const kindRow = (kind: PenKind, label: string, Icon: typeof IconFountainPen) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={prefs.penKind === kind}
      className={`pdf-ink-kind${prefs.penKind === kind ? ' active' : ''}`}
      onClick={() => {
        onPrefs({ ...prefs, penKind: kind })
        if (tool !== 'pen') onTool('pen')
      }}
    >
      <Icon size={18} />
      <span>{label}</span>
    </button>
  )

  const widthRow = (
    widths: readonly number[],
    value: number,
    pick: (i: number) => void,
    scale: number,
  ) => (
    <div className="pdf-ink-widths" role="radiogroup" aria-label={labels.width}>
      {widths.map((w, i) => (
        <button
          key={w}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={`${w} pt`}
          className={`pdf-ink-width${value === i ? ' active' : ''}`}
          onClick={() => pick(i)}
        >
          <span style={{ height: Math.max(1, Math.round(w * scale)) }} />
        </button>
      ))}
    </div>
  )

  const colorRow = (
    colors: readonly { name: InkColorName; rgb: [number, number, number] }[],
    value: [number, number, number],
    pick: (rgb: [number, number, number]) => void,
  ) => (
    <div className="pdf-ink-colors" role="radiogroup" aria-label={labels.color}>
      {colors.map((c) => (
        <button
          key={c.name}
          type="button"
          role="radio"
          aria-checked={sameRgb(c.rgb, value)}
          aria-label={labels.colorNames[c.name]}
          className={`pdf-ink-swatch${sameRgb(c.rgb, value) ? ' active' : ''}`}
          style={{ background: cssRgb(c.rgb) }}
          onClick={() => pick(c.rgb)}
        />
      ))}
    </div>
  )

  return (
    <div className="ribbon-group pdf-ink-group">
      <div className="ribbon-group-items">
        <div ref={penWrap} className="rb-drop-wrap rb-highlight-split">
          <button
            className={`rb-big rb-highlight-main pdf-ink-tool${on('pen')}`}
            disabled={disabled}
            aria-pressed={tool === 'pen'}
            data-tip={labels.penHint}
            onClick={() => onTool('pen')}
          >
            <span className="rb-big-icon">
              <span className="rb-big-icon-colored">
                <PenIcon />
                <span className="rb-color-bar" style={{ background: cssRgb(prefs.penColor) }} />
              </span>
            </span>
            <span>{labels.pen}</span>
          </button>
          <button
            className={`rb-highlight-caret${menu === 'pen' ? ' active' : ''}`}
            disabled={disabled}
            aria-label={labels.penMenu}
            aria-expanded={menu === 'pen'}
            data-tip={labels.penMenu}
            onClick={() => setMenu((m) => (m === 'pen' ? null : 'pen'))}
          >
            <RbCaret />
          </button>
          {menu === 'pen' && (
            <div className="rb-drop pdf-ink-menu" role="menu">
              <div className="rb-menu-heading">{labels.kind}</div>
              {kindRow('fountain', labels.fountain, IconFountainPen)}
              {kindRow('ballpoint', labels.ballpoint, IconBallpoint)}
              <div className="rb-menu-sep" />
              <div className="rb-menu-heading">{labels.width}</div>
              {widthRow(PEN_WIDTHS, prefs.penWidth, (i) => onPrefs({ ...prefs, penWidth: i }), 1.5)}
              <div className="rb-menu-heading">{labels.color}</div>
              {colorRow(PEN_COLORS, prefs.penColor, (rgb) => onPrefs({ ...prefs, penColor: rgb }))}
            </div>
          )}
        </div>
        <div ref={hlWrap} className="rb-drop-wrap">
          <button
            className={`rb-big pdf-ink-tool${on('highlighter')}`}
            disabled={disabled}
            aria-pressed={tool === 'highlighter'}
            data-tip={labels.highlighterHint}
            onClick={() => onTool('highlighter')}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu((m) => (m === 'highlighter' ? null : 'highlighter'))
            }}
          >
            <span className="rb-big-icon">
              <span className="rb-big-icon-colored">
                <IconHandHighlighter />
                <span
                  className="rb-color-bar"
                  style={{ background: cssRgb(prefs.highlighterColor) }}
                />
              </span>
            </span>
            <span>{labels.highlighter}</span>
          </button>
          {menu === 'highlighter' && (
            <div className="rb-drop pdf-ink-menu" role="menu">
              <div className="rb-menu-heading">{labels.width}</div>
              {widthRow(
                HIGHLIGHTER_WIDTHS,
                prefs.highlighterWidth,
                (i) => onPrefs({ ...prefs, highlighterWidth: i }),
                0.5,
              )}
              <div className="rb-menu-heading">{labels.color}</div>
              {colorRow(HIGHLIGHTER_COLORS, prefs.highlighterColor, (rgb) =>
                onPrefs({ ...prefs, highlighterColor: rgb }),
              )}
            </div>
          )}
        </div>
        <button
          className={`rb-big pdf-ink-tool${on('textbox')}`}
          disabled={disabled}
          aria-pressed={tool === 'textbox'}
          data-tip={labels.textBoxHint}
          onClick={() => onTool('textbox')}
        >
          <span className="rb-big-icon">
            <IconTextBox />
          </span>
          <span>{labels.textBox}</span>
        </button>
        <button
          className={`rb-big pdf-ink-tool${on('eraser')}`}
          disabled={disabled}
          aria-pressed={tool === 'eraser'}
          data-tip={labels.eraserHint}
          onClick={() => onTool('eraser')}
        >
          <span className="rb-big-icon">
            <IconEraser />
          </span>
          <span>{labels.eraser}</span>
        </button>
      </div>
    </div>
  )
}
