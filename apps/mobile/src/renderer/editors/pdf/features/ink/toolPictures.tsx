// Tool pictures of the handwriting bar (spec S3 "tool pictures", 2026-12-22; apps/mobile/DESIGN.md
// exception for the handwriting bar). Unlike the line icons elsewhere, each tool is a small drawn
// object with a tip and a body, and the writing tools carry the color they write with: a pen slot
// fills its band and tip, the two highlighters fill their body and chisel tip.
//
// One style for all of them: drawn by hand on a 1:1 pixel grid, one outline weight
// (`PICTURE_OUTLINE`), round joins and caps, writing tools upright with the tip down. Outlines are
// the text color (`currentColor`), neutral parts the bar's own surface (`.m-ink-pic-paper`), so
// both themes work; a document color is always outlined, so yellow stays visible on a light bar
// and black on a dark one. Sizes stay in the 24/32px icon family.
import type { ReactNode } from 'react'
import { cssRgb } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type { InkPenKind, InkShape } from './types'

/** One outline weight for every picture, CSS px (the pictures are drawn at 1:1). */
export const PICTURE_OUTLINE = 1.6

/** A pen slot picture: 24px wide, tall enough that the body runs out of the top of its button. */
export const PEN_PICTURE_SIZE = { width: 24, height: 60 } as const

/** Tool pictures are 32px square (`--m-icon-xl`). */
export const TOOL_PICTURE_PX = 32

type Rgb = readonly [number, number, number]

interface FrameProps {
  readonly width: number
  readonly height: number
  readonly name: string
  /** The document color this picture shows (for tests and the preview sheet). */
  readonly color?: string
  readonly children: ReactNode
}

function Frame({ width, height, name, color, children }: FrameProps) {
  return (
    <svg
      className="m-ink-pic"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={PICTURE_OUTLINE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-picture={name}
      data-ink-color={color}
    >
      {children}
    </svg>
  )
}

/** A filled part in the picture's document color. */
const inked = (color: string) => ({ fill: color })

// ── writing tools ────────────────────────────────────────────────────────────

export interface PenPictureProps {
  readonly kind: InkPenKind
  readonly color: Rgb
  /** The whole pen with its rounded top (a window tile); else the top runs out of the picture. */
  readonly whole?: boolean
}

/**
 * A pen pointing down. In the bar the body starts above the top of the picture's button (the
 * button clips it); a band near the top and the tip carry the slot's color. The fountain pen has
 * a split nib with a breather hole; the ballpoint a cone whose
 * lower part is in its color.
 */
export function PenPicture({ kind, color, whole = false }: PenPictureProps) {
  const ink = cssRgb(color)
  const { width, height } = PEN_PICTURE_SIZE
  const name = kind === 'fountain' ? 'pen-fountain' : 'pen-ballpoint'
  // the body: a whole pen closes its top with rounded corners; in the bar it runs out of the top
  const body =
    kind === 'fountain'
      ? whole
        ? 'M4 11 Q4 9 6 9 H18 Q20 9 20 11 V31 Q20 33 18 33 H6 Q4 33 4 31 Z'
        : 'M4 -2 V31 Q4 33 6 33 H18 Q20 33 20 31 V-2'
      : whole
        ? 'M5 11 Q5 9 7 9 H17 Q19 9 19 11 V35 H5 Z'
        : 'M5 -2 V35 H19 V-2'
  if (kind === 'fountain') {
    return (
      <Frame width={width} height={height} name={name} color={ink}>
        <path className="m-ink-pic-paper" d={body} />
        <rect x={4} y={14} width={16} height={6} style={inked(ink)} />
        <path className="m-ink-pic-paper" d="M6.5 33 L8.5 39 H15.5 L17.5 33" />
        <path d="M8.5 39 H15.5 V43.5 Q15 49 12 57 Q9 49 8.5 43.5 Z" style={inked(ink)} />
        <path className="m-ink-pic-cut" d="M12 47.6 V54.4" />
        <circle className="m-ink-pic-hole" cx={12} cy={45.2} r={1.3} />
      </Frame>
    )
  }
  return (
    <Frame width={width} height={height} name={name} color={ink}>
      <path className="m-ink-pic-paper" d={body} />
      <rect x={5} y={14} width={14} height={6} style={inked(ink)} />
      <path className="m-ink-pic-paper" d="M5 35 L7.9 44 H16.1 L19 35 Z" />
      <path d="M7.9 44 H16.1 L13.6 52 L13 55 Q12 57.6 11 55 L10.4 52 Z" style={inked(ink)} />
    </Frame>
  )
}

/** The pen kind in a window tile: the whole pen, nothing cut, with the slot's color. */
export function PenKindPicture({ kind, color }: Omit<PenPictureProps, 'whole'>) {
  return (
    <span className="m-ink-pic-whole" data-kind={kind}>
      <PenPicture kind={kind} color={color} whole />
    </span>
  )
}

/** The hand highlighter: a wide chisel-tip marker, body and tip in its color. */
export function HandHighlighterPicture({ color }: { readonly color: Rgb }) {
  const ink = cssRgb(color)
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="hand-highlighter" color={ink}>
      <rect x={9} y={2.5} width={14} height={14.5} rx={2.5} style={inked(ink)} />
      <path className="m-ink-pic-paper" d="M9.5 17 H22.5 L21.5 21 H10.5 Z" />
      <path d="M11 21 H21 V24.2 L11 29.5 Z" style={inked(ink)} />
    </Frame>
  )
}

/**
 * The text highlighter: a shorter marker of the same family beside a text cursor, over the band
 * it lays on text; marker and band in its color.
 */
export function TextHighlighterPicture({ color }: { readonly color: Rgb }) {
  const ink = cssRgb(color)
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="text-highlighter" color={ink}>
      <path d="M4 4.5 H10 M7 4.5 V20 M4 20 H10" />
      <rect x={15} y={2.5} width={12} height={10} rx={2} style={inked(ink)} />
      <path className="m-ink-pic-paper" d="M15.5 12.5 H26.5 L25.6 15.5 H16.4 Z" />
      <path d="M17 15.5 H25 V18 L17 21.8 Z" style={inked(ink)} />
      <rect x={3.5} y={24.5} width={25} height={4} rx={1} style={inked(ink)} />
    </Frame>
  )
}

// ── other tools ──────────────────────────────────────────────────────────────

/** A slanted eraser block: a light rubber end and a solid sleeve, over a short floor line. */
export function EraserPicture() {
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="eraser">
      <g transform="rotate(-35 16 15)">
        <path
          className="m-ink-pic-solid"
          d="M13 10 H24.5 Q27 10 27 12.5 V17.5 Q27 20 24.5 20 H13 Z"
        />
        <path className="m-ink-pic-paper" d="M13 10 H7.5 Q5 10 5 12.5 V17.5 Q5 20 7.5 20 H13 Z" />
      </g>
      <path d="M7 28.5 H18" />
    </Frame>
  )
}

/** A dashed loop closed by a knot, with the rope's end below it. */
export function LassoPicture() {
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="lasso">
      <path
        d="M9.6 21.2 C5.6 19.8 3.6 16.6 4.6 13.2 C6 8.4 11.8 5 18.4 5.4 C24.8 5.8 28.6 9.4 27.8 13.8 C27 18.4 21.6 21.8 15.2 21.9 C13.8 21.9 12.5 21.8 11.4 21.6"
        strokeDasharray="2.4 2.8"
      />
      <circle className="m-ink-pic-paper" cx={10.6} cy={22.4} r={2} />
      <path d="M9.6 24.2 C9 26.4 7.6 28.2 5.4 29.4" />
    </Frame>
  )
}

/** A text box: a frame with a T, its four corner handles. */
export function TextBoxPicture() {
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="text-box">
      <rect x={5} y={7} width={22} height={18} rx={1.5} />
      <path d="M11 12 H21 M16 12 V21" />
      {[
        [5, 7],
        [27, 7],
        [5, 25],
        [27, 25],
      ].map(([x, y]) => (
        <rect
          key={`${x}-${y}`}
          className="m-ink-pic-paper"
          x={x! - 2}
          y={y! - 2}
          width={4}
          height={4}
          rx={0.8}
        />
      ))}
    </Frame>
  )
}

/** A signature: a cross and a scribble on the line. */
export function SignPicture() {
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="sign">
      <path d="M4 26.5 H28" />
      <path d="M4.5 17.5 L8.5 21.5 M8.5 17.5 L4.5 21.5" />
      <path d="M11.5 22 C13 16.5 14.8 10.5 17 10.5 C19.2 10.5 16.4 21 18.6 21 C20.2 21 20.8 16.4 22.4 16.4 C23.8 16.4 23.3 20 24.8 20 C25.8 20 26.7 19 27.6 18" />
    </Frame>
  )
}

/** The shapes button: the shape it draws now, in front of a second one (lines alone). */
export function ShapesPicture({ shape }: { readonly shape: InkShape }) {
  const s = TOOL_PICTURE_PX
  let body: ReactNode
  switch (shape) {
    case 'rect':
      body = (
        <>
          <circle cx={20.5} cy={11.5} r={7} />
          <rect className="m-ink-pic-paper" x={4.5} y={13} width={14} height={14} rx={1.5} />
        </>
      )
      break
    case 'ellipse':
      body = (
        <>
          <rect x={13.5} y={4.5} width={14} height={14} rx={1.5} />
          <circle className="m-ink-pic-paper" cx={11.5} cy={20.5} r={7.5} />
        </>
      )
      break
    case 'line':
      body = (
        <>
          <path d="M7 25 L25 7" />
          <circle className="m-ink-pic-paper" cx={7} cy={25} r={2.2} />
          <circle className="m-ink-pic-paper" cx={25} cy={7} r={2.2} />
        </>
      )
      break
    case 'arrow':
      body = <path d="M6 26 L25.5 6.5 M15 6.5 H25.5 V17" />
      break
  }
  return (
    <Frame width={s} height={s} name={`shapes-${shape}`}>
      {body}
    </Frame>
  )
}

/** Zoom writing: a magnifier over a written line. */
export function ZoomWritingPicture() {
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="zoom-writing">
      <circle className="m-ink-pic-paper" cx={13} cy={13} r={8.5} />
      <path d="M8.6 14.2 C9.6 10.6 10.8 10.4 11.4 12.6 C12 14.8 13 15 14 12.4 C14.9 10.2 16 10.6 17.2 13" />
      <path
        className="m-ink-pic-solid"
        d="M19.4 21.6 L21.6 19.4 L27.6 25.4 Q28.7 26.5 27.6 27.6 Q26.5 28.7 25.4 27.6 Z"
      />
    </Frame>
  )
}

/** The pen menu: two sliders. */
export function PenMenuPicture() {
  const s = TOOL_PICTURE_PX
  return (
    <Frame width={s} height={s} name="pen-menu">
      <path d="M5 10 H27 M5 22 H27" />
      <circle className="m-ink-pic-paper" cx={20} cy={10} r={3} />
      <circle className="m-ink-pic-paper" cx={12} cy={22} r={3} />
    </Frame>
  )
}
