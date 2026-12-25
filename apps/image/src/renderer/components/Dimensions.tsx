import type { ReactElement } from 'react'
import type { Size } from '../draw/viewport'

/** Width first, also where the words around it run from right to left. */
export function Dimensions({ width, height }: Size): ReactElement {
  return <bdi dir="ltr">{`${width} × ${height}`}</bdi>
}
