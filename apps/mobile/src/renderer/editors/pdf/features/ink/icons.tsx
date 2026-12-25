// Line icons around the handwriting bar (shared SvgIcon frame, stroke 1.85): [⋯], the phone
// bar's fold, and the pens, eraser and text box where a line icon is still used (zoom writing
// strip, view-mode hint, annotation list). The bar's tools are drawn by toolPictures.tsx.
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

/** Fountain pen nib. */
export function IconInkFountain(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 3l4.5 6.5L12 20l-4.5-10.5z" />
      <path d="M12 20v-7" />
      <circle cx="12" cy="11.5" r="1.2" />
    </SvgIcon>
  )
}

/** Ballpoint pen tip. */
export function IconInkBallpoint(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9.5 3h5v11l-2.5 5-2.5-5z" />
      <path d="M9.5 14h5" />
      <path d="M12 3v4" />
    </SvgIcon>
  )
}

export function IconInkEraser(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 19.5L3.8 14.8a1.6 1.6 0 010-2.3l8.7-8.7a1.6 1.6 0 012.3 0l5.4 5.4a1.6 1.6 0 010 2.3l-8.1 8z" />
      <path d="M8 9l7 7" />
      <path d="M8.5 19.5H20" />
    </SvgIcon>
  )
}

export function IconInkTextBox(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M8.5 9h7M12 9v7" />
    </SvgIcon>
  )
}

export function IconInkMore(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="5.5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="18.5" cy="12" r="1" />
    </SvgIcon>
  )
}

/** The phone bar's [More tools]: chevron up. */
export function IconInkExpand(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 15l6-6 6 6" />
    </SvgIcon>
  )
}

/** The phone bar's [Fold]: chevron down. */
export function IconInkCollapse(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 9l6 6 6-6" />
    </SvgIcon>
  )
}
