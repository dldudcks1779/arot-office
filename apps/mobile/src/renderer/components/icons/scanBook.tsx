// Book source adjustment icons for mobile document scan.
// Uses SvgIcon directly so shared components/icons/index.ts stays untouched.
import { SvgIcon, type IconProps } from './svgIcon'

/** Vertical book-spine split line icon for two-page spread adjustments. */
export function ScanSplitLineIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M12 3.5v17" />
      <path d="M9.5 12h-2" />
      <path d="M16.5 12h-2" />
    </SvgIcon>
  )
}
