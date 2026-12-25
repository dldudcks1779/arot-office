import { Icon, type IconSize } from '../ds'

interface TableIconProps {
  readonly size?: IconSize
}

export function IconTableRowAbove({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="4" y="11" width="16" height="9" rx="1.5" />
      <line x1="12" y1="11" x2="12" y2="20" />
      <line x1="4" y1="15.5" x2="20" y2="15.5" />
      <line x1="12" y1="3" x2="12" y2="8" />
      <line x1="9.5" y1="5.5" x2="14.5" y2="5.5" />
    </Icon>
  )
}

export function IconTableRowBelow({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="4" y="4" width="16" height="9" rx="1.5" />
      <line x1="12" y1="4" x2="12" y2="13" />
      <line x1="4" y1="8.5" x2="20" y2="8.5" />
      <line x1="12" y1="16" x2="12" y2="21" />
      <line x1="9.5" y1="18.5" x2="14.5" y2="18.5" />
    </Icon>
  )
}

export function IconTableColLeft({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="11" y="4" width="9" height="16" rx="1.5" />
      <line x1="11" y1="12" x2="20" y2="12" />
      <line x1="15.5" y1="4" x2="15.5" y2="20" />
      <line x1="3" y1="12" x2="8" y2="12" />
      <line x1="5.5" y1="9.5" x2="5.5" y2="14.5" />
    </Icon>
  )
}

export function IconTableColRight({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="4" y="4" width="9" height="16" rx="1.5" />
      <line x1="4" y1="12" x2="13" y2="12" />
      <line x1="8.5" y1="4" x2="8.5" y2="20" />
      <line x1="16" y1="12" x2="21" y2="12" />
      <line x1="18.5" y1="9.5" x2="18.5" y2="14.5" />
    </Icon>
  )
}

export function IconTableMerge({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <polyline points="8.5 9.5 11 12 8.5 14.5" />
      <polyline points="15.5 9.5 13 12 15.5 14.5" />
      <line x1="6" y1="12" x2="11" y2="12" />
      <line x1="13" y1="12" x2="18" y2="12" />
    </Icon>
  )
}

export function IconTableSplit({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <line x1="12" y1="4" x2="12" y2="20" strokeDasharray="2.5 2" />
      <polyline points="8 9.5 5.5 12 8 14.5" />
      <polyline points="16 9.5 18.5 12 16 14.5" />
    </Icon>
  )
}

export function IconTableEqualWidth({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <line x1="9" y1="5" x2="9" y2="19" />
      <line x1="15" y1="5" x2="15" y2="19" />
      <polyline points="6.5 10 4.8 12 6.5 14" />
      <polyline points="17.5 10 19.2 12 17.5 14" />
    </Icon>
  )
}

export function IconTableEqualHeight({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <line x1="5" y1="9" x2="19" y2="9" />
      <line x1="5" y1="15" x2="19" y2="15" />
      <polyline points="10 6.5 12 4.8 14 6.5" />
      <polyline points="10 17.5 12 19.2 14 17.5" />
    </Icon>
  )
}

export function IconTableCellSelect({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="4" y="4" width="16" height="16" rx="1.5" strokeDasharray="3 2" />
      <rect x="8" y="8" width="8" height="8" rx="1" />
    </Icon>
  )
}

export function IconTableDeleteRow({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="3" y="4" width="13" height="16" rx="1.5" />
      <line x1="3" y1="10" x2="16" y2="10" />
      <line x1="3" y1="14" x2="16" y2="14" />
      <line x1="18" y1="10" x2="22" y2="14" />
      <line x1="22" y1="10" x2="18" y2="14" />
    </Icon>
  )
}

export function IconTableDeleteCol({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <rect x="4" y="3" width="16" height="13" rx="1.5" />
      <line x1="10" y1="3" x2="10" y2="16" />
      <line x1="14" y1="3" x2="14" y2="16" />
      <line x1="10" y1="18" x2="14" y2="22" />
      <line x1="14" y1="18" x2="10" y2="22" />
    </Icon>
  )
}

export function IconTableDelete({ size = 'm' }: TableIconProps) {
  return (
    <Icon size={size}>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M6 6l1 14h10l1-14" />
      <line x1="10" y1="10" x2="10" y2="16" />
      <line x1="14" y1="10" x2="14" y2="16" />
    </Icon>
  )
}
