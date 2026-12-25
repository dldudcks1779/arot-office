// Line icons for V7 PDF permanent redaction (shared SvgIcon frame, no literal sizes).
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

/** Permanent redaction icon for the [⋯] More sheet. */
export function IconPdfRedact(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <rect x="6.5" y="8" width="11" height="3" rx="0.5" fill="currentColor" stroke="none" />
      <path d="M6.5 14.5h6.5" />
    </SvgIcon>
  )
}

export function IconRedactText(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5 6.5h14M12 6.5v11M9 17.5h6" />
    </SvgIcon>
  )
}

export function IconRedactBox(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4" y="5" width="16" height="14" rx="1.5" strokeDasharray="3 2.5" />
    </SvgIcon>
  )
}

export function IconRedactFind(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="11" cy="11" r="6" />
      <path d="M15.6 15.6L20 20" />
    </SvgIcon>
  )
}

export function IconRedactTrash(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 7h15M9.5 7V5a1 1 0 011-1h3a1 1 0 011 1v2" />
      <path d="M6.5 7l.8 11.5a1.5 1.5 0 001.5 1.5h6.4a1.5 1.5 0 001.5-1.5L17.5 7" />
    </SvgIcon>
  )
}

export function IconRedactClose(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </SvgIcon>
  )
}
