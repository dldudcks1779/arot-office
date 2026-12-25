// Icons of mobile v2 track V2 scan. Draw them with SvgIcon from './svgIcon' (not from MobileIcons, which
// imports this folder's index). File-type pictures go in the map below.
import { SvgIcon, type IconProps } from './svgIcon'
import type { DocTypeIconMap } from './types'

export const scanDocTypeIcons: DocTypeIconMap = {}

/** Document inside corner scan brackets with a horizontal scan line. */
export function ScanDocumentIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8" />
      <path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8" />
      <path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16" />
      <path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M3.5 12h17" />
      <path d="M8.5 8.5h7" />
      <path d="M8.5 15.5h5" />
    </SvgIcon>
  )
}

/** Camera outline for starting a scan or scanning more pages. */
export function ScanCameraIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.4-2h5.2l1.4 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="13" r="3.2" />
    </SvgIcon>
  )
}

/** Photo frame outline for importing images from the system photo picker. */
export function ScanPhotoIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="8.7" cy="9.3" r="1.4" />
      <path d="M4.5 17l4.5-4.5 3.2 3.2 2.6-2.6 4.7 4.4" />
    </SvgIcon>
  )
}

/** 90-degree clockwise rotate arrow. */
export function ScanRotateIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M20 5v5h-5" />
      <path d="M19.5 10A7.5 7.5 0 1 0 18 16.8" />
    </SvgIcon>
  )
}

/** Move page earlier (chevron left). */
export function ScanMovePrevIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M14.5 6.5L9 12l5.5 5.5" />
    </SvgIcon>
  )
}

/** Move page later (chevron right). */
export function ScanMoveNextIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9.5 6.5L15 12l-5.5 5.5" />
    </SvgIcon>
  )
}

/** Delete page trash outline. */
export function ScanDeleteIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 7h15" />
      <path d="M9.5 4.5h5" />
      <path d="M7 7l.8 11.5A1.5 1.5 0 0 0 9.3 20h5.4a1.5 1.5 0 0 0 1.5-1.5L17 7" />
      <path d="M10.2 10.5v5.5M13.8 10.5v5.5" />
    </SvgIcon>
  )
}
