// Line icons of the shapes of the bar's [Shapes] (shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

export function IconDrawRect(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="6" width="16" height="12" rx="1" />
    </SvgIcon>
  )
}

export function IconDrawEllipse(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <ellipse cx="12" cy="12" rx="8.5" ry="6.5" />
    </SvgIcon>
  )
}

export function IconDrawLine(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5 19L19 5" />
    </SvgIcon>
  )
}

export function IconDrawArrow(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5 19L19 5" />
      <path d="M11 5h8v8" />
    </SvgIcon>
  )
}

/** [Shape] before any shape was picked: a square and a circle. */
