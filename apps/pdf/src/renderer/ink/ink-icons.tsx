/** Ribbon and menu icons of the PC ink tools: the same gray line set as icons.tsx */
import { Icon } from '../icons'

/** Fountain pen nib */
export const IconFountainPen = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M12 3.5 L16.5 9.5 L13.5 17.5 L10.5 17.5 L7.5 9.5 Z" />
    <path d="M12 3.5 L12 11" />
    <circle cx="12" cy="12" r="1.1" />
    <path d="M10.5 17.5 L10.5 20.5 L13.5 20.5 L13.5 17.5" />
  </Icon>
)

/** Ballpoint pen */
export const IconBallpoint = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M10 3.5 L14 3.5 L14 15.5 L12 20 L10 15.5 Z" />
    <path d="M10 8 L14 8" />
    <path d="M10 15.5 L14 15.5" />
  </Icon>
)

/** Hand highlighter: a chisel marker over a free stroke */
export const IconHandHighlighter = () => (
  <Icon>
    <path d="M13.2 4.6 L18.4 9.8 L11.6 16.6 L8.6 16.6 L6.4 14.4 L6.4 11.4 Z" />
    <path d="M6.4 14.4 L4.6 16.2 L7.8 16.2" />
    <path d="M4.5 20 C8 18.2 12 21 19.5 19.2" strokeWidth={2.2} />
  </Icon>
)

/** Annotation text box: a framed T */
export const IconTextBox = () => (
  <Icon>
    <rect x="4.5" y="5" width="15" height="14" rx="1.5" />
    <path d="M8.5 9 L15.5 9" />
    <path d="M12 9 L12 16" />
  </Icon>
)

/** Eraser */
export const IconEraser = () => (
  <Icon>
    <path d="M14.2 4.8 L19.7 10.3 L11.5 18.5 L7.2 18.5 L4.3 15.6 Z" />
    <path d="M9.4 9.6 L14.9 15.1" />
    <path d="M11.5 18.5 L19.5 18.5" />
  </Icon>
)
