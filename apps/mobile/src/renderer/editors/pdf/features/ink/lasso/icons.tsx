// Line icons of the lasso menu (shared SvgIcon frame, stroke 1.85).
import { SvgIcon, type IconProps } from '../../../../../components/icons/svgIcon'

/** Width: three lines, thin to heavy. */
export function IconLassoWidth(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6.5h16" strokeWidth={1.2} />
      <path d="M4 12h16" strokeWidth={2.2} />
      <path d="M4 17.5h16" strokeWidth={3.2} />
    </SvgIcon>
  )
}

/** Copy: two sheets. */
export function IconLassoCopy(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="8.5" y="8.5" width="11" height="12" rx="1.5" />
      <path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5h-8A1.5 1.5 0 0 0 4.5 5.5v9A1.5 1.5 0 0 0 6 16h2.5" />
    </SvgIcon>
  )
}

/** Cut: scissors. */
export function IconLassoCut(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="17.5" cy="17.5" r="2.5" />
      <path d="M8.3 15.7 17 4M15.7 15.7 7 4" />
    </SvgIcon>
  )
}

/** Paste: a clipboard. */
export function IconLassoPaste(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="5" y="5" width="14" height="15.5" rx="2" />
      <path d="M9 5V3.5h6V5" />
      <path d="M9 11h6M9 15h4" />
    </SvgIcon>
  )
}

/** Delete: a bin. */
export function IconLassoDelete(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 7h16M10 4h4M6 7l1 13h10l1-13" />
      <path d="M10 11v5M14 11v5" />
    </SvgIcon>
  )
}
