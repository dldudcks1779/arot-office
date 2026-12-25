/** One set of line icons on a 16-unit grid, as approved with the mock-up of voice notes. */
import type { ReactElement } from 'react'

const PATHS = {
  save: 'M3.5 3.5h7l2 2v7h-9zM5.5 3.5v3h4v-3M5.5 12.5v-3h5v3',
  undo: 'M5.5 4 3 6.5 5.5 9M3 6.5h6.5a3 3 0 0 1 0 6H7',
  redo: 'M10.5 4 13 6.5 10.5 9M13 6.5H6.5a3 3 0 0 0 0 6H9',
  mic: 'M8 2.5a2 2 0 0 1 2 2v3a2 2 0 0 1-4 0v-3a2 2 0 0 1 2-2zM4 7.5a4 4 0 0 0 8 0M8 11.5v2',
  pause: 'M5.5 3.5v9M10.5 3.5v9',
  flag: 'M4.5 13.5v-11M4.5 3h7l-1.5 2.5L11.5 8h-7',
  pen: 'M3 13h2.5l7.2-7.2-2.5-2.5L3 10.5zM8.9 4.6l2.5 2.5',
  stop: 'M4.5 4.5h7v7h-7z',
  play: 'M5.5 3.5v9l7-4.5z',
  back: 'M7.5 4 3.5 8l4 4M12.5 4l-4 4 4 4',
  forward: 'M8.5 4l4 4-4 4M3.5 4l4 4-4 4',
  search: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3 3',
  people:
    'M6 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2.5 12.5c0-2 1.5-3 3.5-3s3.5 1 3.5 3M10.5 4a1.8 1.8 0 0 1 0 3.4M11.5 9.7c1.3.4 2 1.3 2 2.8',
  folder: 'M2.5 4.5h4l1.2 1.5h5.8v6.5h-11z',
  plus: 'M8 3.5v9M3.5 8h9',
  more: 'M3.5 8h1M7.5 8h1M11.5 8h1',
  ai: 'M7.5 2.5 9 6.5l4 1.5-4 1.5-1.5 4L6 9.5 2 8l4-1.5zM12.5 2v3M11 3.5h3',
  doc: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3M6 8h4M6 10.5h4',
  check: 'M3.5 8.5 6.5 11.5l6-7',
  trash: 'M3.5 4.5h9M6.5 4.5v-1.5h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }): ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
