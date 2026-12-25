// Review and page-editing line icons for mobile v2 track V2 scan.
// Uses SvgIcon directly so the shared components/icons/index.ts stays untouched.
import { SvgIcon, type IconProps } from './svgIcon'

/** Open book outline for the Book scan action slot. */
export function ScanBookIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 6.5c-2.2-1.4-5.2-1.8-8-1.3v12.3c2.8-.5 5.8-.1 8 1.3" />
      <path d="M12 6.5c2.2-1.4 5.2-1.8 8-1.3v12.3c-2.8-.5-5.8-.1-8 1.3" />
      <path d="M12 6.5v12.3" />
    </SvgIcon>
  )
}

/** Crop frame outline for re-cropping on the original source image. */
export function ScanCropIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M7 3.5v13.5h13.5" />
      <path d="M3.5 7H17v13.5" />
    </SvgIcon>
  )
}

/** Fine rotation angle dial outline. */
export function ScanFineRotateIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 16.5h15" />
      <path d="M7.5 16.5L16.5 7.5" />
      <path d="M12 16.5a4.5 4.5 0 0 0-1.3-3.2" />
    </SvgIcon>
  )
}

/** Look / tone adjustment sliders outline. */
export function ScanLookIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 4.5v15" />
      <path d="M12 8.5h6.6" />
      <path d="M12 12h7.5" />
      <path d="M12 15.5h6.6" />
    </SvgIcon>
  )
}

/** Counter-clockwise reset arrow for restoring page defaults. */
export function ScanResetIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 6.5v4.5H9" />
      <path d="M5.2 11A7.3 7.3 0 1 1 6.8 17.4" />
    </SvgIcon>
  )
}

/** Multi-select checklist square outline. */
export function ScanMultiSelectIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="4" width="13" height="13" rx="2" />
      <path d="M7.5 10.5l2 2 4-4" />
      <path d="M8.5 20H18a2 2 0 0 0 2-2V8.5" />
    </SvgIcon>
  )
}

/** Checkmark outline for selected items and apply actions. */
export function ScanCheckIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </SvgIcon>
  )
}

/** Page expand / edit pencil-in-frame outline. */
export function ScanEditPageIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M15.5 4.5l4 4L9 19H5v-4L15.5 4.5z" />
      <path d="M13 7l4 4" />
    </SvgIcon>
  )
}

/** Warning triangle outline for damaged pages and diagnostic flag badges. */
export function ScanWarningIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 4L3.5 19h17L12 4z" />
      <path d="M12 9.5v4.5" />
      <circle cx="12" cy="16.5" r="0.6" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

/** Six-dot drag handle for reordering thumbnails. */
export function ScanDragHandleIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="9" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}
