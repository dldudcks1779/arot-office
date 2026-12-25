// Line icons of the eraser window (shared SvgIcon frame, stroke 1.85).
import { SvgIcon, type IconProps } from '../../../../../components/icons/svgIcon'

/** Whole strokes: a stroke crossed out. */
export function IconEraserStroke(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 14c2.5-5 5-5 7 0s4.5 5 7 0" />
      <path d="M15 8l5 5M20 8l-5 5" />
    </SvgIcon>
  )
}

/** Parts: a stroke with a gap cut out of it. */
export function IconEraserPart(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 14c1.5-3.5 3.5-5 5-3.5" />
      <path d="M13.5 13.5c1.5 2 4 1.5 7.5-3.5" />
    </SvgIcon>
  )
}

/** Everything: a pen stroke over a highlighter band. */
export function IconEraserAll(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 8h7" strokeWidth={3.5} />
      <path d="M4 16c2-4 4-4 6 0s4 4 6 0" />
    </SvgIcon>
  )
}

/** Pens only: a pen stroke. */
export function IconEraserPen(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 14c2-4 4-4 6 0s4 4 6 0 3-3 4-2" />
    </SvgIcon>
  )
}

/** Highlighters only: a highlighter band. */
export function IconEraserHighlighter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5 12h14" strokeWidth={4} />
    </SvgIcon>
  )
}
