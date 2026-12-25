/** Pictures of the row and column menu's entries. */
import type { ReactNode } from 'react'
import { Icon } from '../../../ds'
import type { HeaderAction, HeaderAxis } from './headerMenu'

type Entry = Exclude<HeaderAction, 'size'>

/** Drawn for rows; a column is the same picture with its x and y swapped. */
const SHAPES: Readonly<Record<Entry, ReactNode>> = {
  insertBefore: (
    <>
      <rect x="4" y="12" width="16" height="8" rx="1.5" />
      <path d="M12 12v8M12 3v6M9 6h6" />
    </>
  ),
  insertAfter: (
    <>
      <rect x="4" y="4" width="16" height="8" rx="1.5" />
      <path d="M12 4v8M12 15v6M9 18h6" />
    </>
  ),
  hide: (
    <>
      <path d="M4 5.5h16M4 18.5h16" />
      <path d="M9 12h6" strokeDasharray="2 2" />
    </>
  ),
  show: (
    <>
      <path d="M4 4.5h16M4 19.5h16" />
      <rect x="4" y="9" width="16" height="6" rx="1.5" />
    </>
  ),
  remove: <path d="M4 4.5h16v6H4zM9 14.5l6 6M15 14.5l-6 6" />,
}

export function HeaderActionIcon({
  axis,
  action,
}: {
  readonly axis: HeaderAxis
  readonly action: Entry
}) {
  return (
    <Icon size="m">
      {axis === 'row' ? SHAPES[action] : <g transform="matrix(0 1 1 0 0 0)">{SHAPES[action]}</g>}
    </Icon>
  )
}
