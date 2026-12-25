import type { MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import appIconSvg from '../assets/brand/app-icon.svg'
import fileHwpSvg from '../assets/brand/file-hwp.svg'
import fileMdSvg from '../assets/brand/file-md.svg'
import fileTxtSvg from '../assets/brand/file-txt.svg'
import { TRACK_DOC_TYPE_ICONS } from './icons'
import { SvgIcon, type IconProps } from './icons/svgIcon'

export { SvgIcon, type IconProps }

export function IeumAppIcon({ size = 28 }: { readonly size?: number }) {
  return (
    <img
      src={appIconSvg}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className="mobile-brand-img"
      draggable={false}
    />
  )
}

export function DocTypeIcon({
  format,
  size = 34,
}: {
  readonly format: MobileDocFormat
  readonly size?: number
}) {
  const src =
    TRACK_DOC_TYPE_ICONS[format] ??
    (format === 'hwp' || format === 'hwpx' ? fileHwpSvg : format === 'txt' ? fileTxtSvg : fileMdSvg)
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className="mobile-doc-tile-img"
      draggable={false}
    />
  )
}

export function IconBack(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M15 18l-6-6 6-6" />
    </SvgIcon>
  )
}

export function IconSettings(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </SvgIcon>
  )
}

export function IconFileText(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </SvgIcon>
  )
}

export function IconFolderOpen(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </SvgIcon>
  )
}

export function IconMore(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function IconSave(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </SvgIcon>
  )
}

export function IconEdit(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </SvgIcon>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <polyline points="20 6 9 17 4 12" />
    </SvgIcon>
  )
}

export function IconClose(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </SvgIcon>
  )
}

export function IconUndo(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
    </SvgIcon>
  )
}

export function IconRedo(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M21 7v6h-6" />
      <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7" />
    </SvgIcon>
  )
}

export function IconBold(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z" />
      <path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z" />
    </SvgIcon>
  )
}

export function IconItalic(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="19" y1="4" x2="10" y2="4" />
      <line x1="14" y1="20" x2="5" y2="20" />
      <line x1="15" y1="4" x2="9" y2="20" />
    </SvgIcon>
  )
}

export function IconUnderline(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 3v7a6 6 0 0 0 6 6 6 6 0 0 0 6-6V3" />
      <line x1="4" y1="21" x2="20" y2="21" />
    </SvgIcon>
  )
}

export function IconHeading(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 12h8" />
      <path d="M4 18V6" />
      <path d="M12 18V6" />
      <path d="M17 12l3-2v8" />
    </SvgIcon>
  )
}

export function IconList(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function IconNumberedList(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="10" y1="6" x2="21" y2="6" />
      <line x1="10" y1="12" x2="21" y2="12" />
      <line x1="10" y1="18" x2="21" y2="18" />
      <path d="M4 5h1v4" />
      <path d="M3.5 13.5a1.25 1.25 0 0 1 2.5 0c0 1-2.5 1.5-2.5 2.5h2.5" />
    </SvgIcon>
  )
}

export function IconMemo(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />
      <line x1="8" y1="8" x2="17" y2="8" />
      <line x1="8" y1="12" x2="14" y2="12" />
    </SvgIcon>
  )
}

export function IconTable(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" ry="2" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="10" y1="4" x2="10" y2="20" />
    </SvgIcon>
  )
}

export function IconImage(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
    </SvgIcon>
  )
}

export function IconShare(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </SvgIcon>
  )
}

export function IconFitWidth(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 5v14M21 5v14M3 12h7m4 0h7" />
      <path d="m7 9 3 3-3 3m10-6-3 3 3 3" />
    </SvgIcon>
  )
}

export function IconHistory(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </SvgIcon>
  )
}

export function IconChevronLeft(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <polyline points="15 18 9 12 15 6" />
    </SvgIcon>
  )
}

export function IconChevronRight(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <polyline points="9 18 15 12 9 6" />
    </SvgIcon>
  )
}

export function IconChevronDown(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <polyline points="6 9 12 15 18 9" />
    </SvgIcon>
  )
}

export function IconSend(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="12" y1="19" x2="12" y2="5" />
      <polyline points="5 12 12 5 19 12" />
    </SvgIcon>
  )
}

export function IconStop(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function IconTextFormat(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 19 8.5 5 14 19" />
      <path d="M5.2 14h6.6" />
      <circle cx="18" cy="16.5" r="2.5" />
      <path d="M20.5 13.5V19" />
    </SvgIcon>
  )
}

export function IconKeyboardHide(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="2" y="3" width="20" height="12" rx="2" />
      <path d="M6 7h.01M10 7h.01M14 7h.01M18 7h.01M7 11h10" />
      <path d="m9 18 3 3 3-3" />
    </SvgIcon>
  )
}

export function IconFlowView(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h16M4 10h16M4 14h12M4 18h9" />
    </SvgIcon>
  )
}

export function IconPageView(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </SvgIcon>
  )
}

export function IconTextSmaller(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 18 7.5 6 12 18" />
      <path d="M4.8 14h5.4" />
      <path d="M15 12h6" />
    </SvgIcon>
  )
}

export function IconTextBigger(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 18 7.5 6 12 18" />
      <path d="M4.8 14h5.4" />
      <path d="M15 12h6M18 9v6" />
    </SvgIcon>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </SvgIcon>
  )
}

export function IconLock(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </SvgIcon>
  )
}

export function IconUnlock(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 7.4-2" />
    </SvgIcon>
  )
}
