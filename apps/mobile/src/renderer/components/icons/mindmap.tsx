// Icons of mobile v2 track V1 mindmap. Draw them with SvgIcon from './svgIcon' (not from MobileIcons, which
// imports this folder's index). File-type pictures go in the map below.
import fileMindmapSvg from '../../editors/mindmap/assets/file-mindmap.svg'
import { SvgIcon, type IconProps } from './svgIcon'
import type { DocTypeIconMap } from './types'

export const mindmapDocTypeIcons: DocTypeIconMap = {
  xmind: fileMindmapSvg,
}

export function IconMindmapChild(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="4" width="7" height="5" rx="1.5" />
      <rect x="13" y="14" width="8" height="6" rx="1.5" />
      <path d="M6.5 9v5a3 3 0 0 0 3 3H13" />
      <path d="M17 15.5v3M15.5 17h3" />
    </SvgIcon>
  )
}

export function IconMindmapSibling(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="4" width="10" height="5.5" rx="1.5" />
      <rect x="4" y="14.5" width="10" height="5.5" rx="1.5" />
      <path d="M18 14.5v5M15.5 17h5" />
    </SvgIcon>
  )
}

export function IconMindmapTrash(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7" />
      <path d="M6 7l1 13a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 20l1-13" />
    </SvgIcon>
  )
}

export function IconMindmapTheme(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="9" cy="10" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8.2" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="10.8" r="1.2" fill="currentColor" stroke="none" />
      <path d="M12.5 20.5a2.5 2.5 0 0 1-2.5-2.5c0-1.1.9-2 2-2h2.2a3.8 3.8 0 0 0 3.8-3.8" />
    </SvgIcon>
  )
}

export function IconMindmapPresent(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="4" width="18" height="12.5" rx="2" />
      <polygon points="10,8 15.5,10.25 10,12.5" fill="currentColor" stroke="none" />
      <path d="M12 16.5V20M8.5 20h7" />
    </SvgIcon>
  )
}

export function IconMindmapFoldAll(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 12h6M14 12h6" />
      <polyline points="8 9 11 12 8 15" />
      <polyline points="16 9 13 12 16 15" />
    </SvgIcon>
  )
}

export function IconMindmapUnfoldAll(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3.5 12H10M14 12h6.5" />
      <polyline points="6.5 9 3.5 12 6.5 15" />
      <polyline points="17.5 9 20.5 12 17.5 15" />
    </SvgIcon>
  )
}

export function IconMindmapSummary(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 5c2.5 0 3 1.5 3 3.5S9.5 12 12 12c-2.5 0-3 1.5-3 3.5S8.5 19 6 19" />
      <path d="M14 12h6" />
    </SvgIcon>
  )
}

export function IconMindmapBoundary(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="5" width="16" height="14" rx="3" strokeDasharray="3 2.5" />
      <path d="M8 12h8" />
    </SvgIcon>
  )
}

export function IconMindmapLink(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M10 14a4 4 0 0 0 5.66 0l2.83-2.83a4 4 0 0 0-5.66-5.66L11.4 6.9" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-2.83 2.83a4 4 0 1 0 5.66 5.66l1.4-1.4" />
    </SvgIcon>
  )
}

export function IconMindmapLabel(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 11V5.5A1.5 1.5 0 0 1 5.5 4H11l8.5 8.5a2 2 0 0 1 0 2.83l-4.17 4.17a2 2 0 0 1-2.83 0L4 11Z" />
      <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function IconMindmapPainter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="4" width="14" height="5" rx="1.5" />
      <path d="M18 6.5h2v4l-8 2V15" />
      <rect x="10.2" y="15" width="3.6" height="5.5" rx="1" />
    </SvgIcon>
  )
}

export function IconMindmapStrike(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 12h16" />
      <path d="M15.5 7.5c0-1.7-1.5-2.8-3.7-2.8-2 0-3.5 1-3.5 2.5 0 1.4 1.1 2.2 3.2 2.8" />
      <path d="M8.5 16.5c.4 1.6 1.8 2.8 3.8 2.8 2.1 0 3.7-1.1 3.7-2.7 0-1.2-.8-2-2.2-2.6" />
    </SvgIcon>
  )
}

export function IconMindmapAlignLeft(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h16M4 12h11M4 18h14" />
    </SvgIcon>
  )
}

export function IconMindmapAlignCenter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h16M6.5 12h11M5 18h14" />
    </SvgIcon>
  )
}

export function IconMindmapAlignRight(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h16M9 12h11M6 18h14" />
    </SvgIcon>
  )
}

export function IconMindmapChevronLeft(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <polyline points="15 18 9 12 15 6" />
    </SvgIcon>
  )
}

export function IconMindmapChevronRight(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <polyline points="9 18 15 12 9 6" />
    </SvgIcon>
  )
}
