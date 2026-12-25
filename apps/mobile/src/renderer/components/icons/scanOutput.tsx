// Output and result-sheet line icons for mobile document scan.
// Uses SvgIcon directly so the shared components/icons/index.ts stays untouched.
import { SvgIcon, type IconProps } from './svgIcon'

/** Overlapping sheets outline for copying all recognized text. */
export function ScanCopyTextIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </SvgIcon>
  )
}

/** Four-point star outline for opening the result with AI assistance. */
export function ScanAskAiIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2-2.2 6.3-2.2-6.3-6.3-2.2 6.3-2.2L12 3.5z" />
    </SvgIcon>
  )
}
