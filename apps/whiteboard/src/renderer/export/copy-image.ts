import type { BoardDocument, BoardObject } from '@genoffice/whiteboard-engine'
import { objectBounds, type Rect } from '../canvas/geometry'
import { renderPageToSvg } from './render-svg'

export function renderBoardCopy(
  doc: BoardDocument,
  pageId: string,
  urls: ReadonlyMap<string, string>,
  selectedIds: readonly string[],
): ReturnType<typeof renderPageToSvg> {
  if (selectedIds.length === 0) return renderPageToSvg(doc, pageId, urls)
  const ids = new Set(selectedIds)
  const pageObjects = doc.objects.filter((obj) => obj.pageId === pageId)
  const byId = new Map(pageObjects.map((obj) => [obj.id, obj]))
  const selected = pageObjects.filter((obj) => ids.has(obj.id))
  if (selected.length === 0) return null

  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const obj of selected) {
    const rect = copyBounds(obj, byId)
    left = Math.min(left, rect.x)
    top = Math.min(top, rect.y)
    right = Math.max(right, rect.x + rect.width)
    bottom = Math.max(bottom, rect.y + rect.height)
  }
  const pad = 16
  return renderPageToSvg(doc, pageId, urls, undefined, {
    ids,
    bounds: {
      x: left - pad,
      y: top - pad,
      width: right - left + 2 * pad,
      height: bottom - top + 2 * pad,
    },
  })
}

function copyBounds(obj: BoardObject, byId: ReadonlyMap<string, BoardObject>): Rect {
  if (obj.kind === 'connector' || !obj.rotation) return objectBounds(obj, byId)
  const angle = (obj.rotation * Math.PI) / 180
  const sin = Math.abs(Math.sin(angle))
  const cos = Math.abs(Math.cos(angle))
  const width = obj.width * cos + obj.height * sin
  const height = obj.width * sin + obj.height * cos
  return {
    x: obj.x + (obj.width - width) / 2,
    y: obj.y + (obj.height - height) / 2,
    width,
    height,
  }
}
