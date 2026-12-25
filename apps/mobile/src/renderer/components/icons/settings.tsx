// Icons of the settings' first page. Draw them with SvgIcon from './svgIcon' (not from MobileIcons,
// which imports this folder's index).
import { SvgIcon, type IconProps } from './svgIcon'

export function SetAiIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 16v5M16.5 18.5h5" />
    </SvgIcon>
  )
}

export function SetLinkIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9 15l6-6" />
      <path d="M11 6l1-1a4 4 0 0 1 6 6l-1 1" />
      <path d="M13 18l-1 1a4 4 0 0 1-6-6l1-1" />
    </SvgIcon>
  )
}

export function SetLanguageIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18" />
    </SvgIcon>
  )
}

export function SetThemeIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18M12 7.5h6.5M12 12h9M12 16.5h6.5" />
    </SvgIcon>
  )
}

export function SetScreenIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M11 18h2" />
    </SvgIcon>
  )
}

export function SetKindsIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </SvgIcon>
  )
}

export function SetStorageIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6" />
      <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </SvgIcon>
  )
}

export function SetHelpIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7" />
      <path d="M12 17v.01" />
    </SvgIcon>
  )
}

export function SetFeedbackIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z" />
    </SvgIcon>
  )
}

export function SetAboutIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8v.01" />
    </SvgIcon>
  )
}
