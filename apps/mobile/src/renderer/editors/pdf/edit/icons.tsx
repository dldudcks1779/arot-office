// Line icons of the PDF More-sheet entries (shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../components/icons/svgIcon'
export { IconPdfRedact } from '../features/redact/icons'

/** Pages changing places ([Organize pages]): the page previews have the plain grid. */
export function IconPdfPages(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="3.5" width="8" height="7" rx="1" />
      <rect x="3.5" y="13.5" width="8" height="7" rx="1" />
      <path d="M17.5 4v16M14.5 7l3-3 3 3M14.5 17l3 3 3-3" />
    </SvgIcon>
  )
}

export function IconPdfLink(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
    </SvgIcon>
  )
}
