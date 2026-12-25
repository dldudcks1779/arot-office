// Line icons for the PPTX ink edit bar and settings chip (shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../components/icons/svgIcon'

export function IconPptxPen(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 20l1.2-4.6L15.8 4.8a2 2 0 012.8 0l.6.6a2 2 0 010 2.8L8.6 18.8z" />
      <path d="M13.8 6.8l3.4 3.4" />
    </SvgIcon>
  )
}

export function IconPptxHighlighter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9 15l-2.5 2.5H3.5L6 15" />
      <path d="M9 15l-2-2 8.5-8.5a1.4 1.4 0 012 0l2 2a1.4 1.4 0 010 2L11 17z" />
      <path d="M12 20.5h8.5" />
    </SvgIcon>
  )
}

export function IconPptxEraser(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 19.5L3.9 14.9a1.5 1.5 0 010-2.1l8.4-8.4a1.5 1.5 0 012.1 0l5.2 5.2a1.5 1.5 0 010 2.1L12 19.5z" />
      <path d="M8.5 9l6.5 6.5" />
      <path d="M12 19.5h8" />
    </SvgIcon>
  )
}
