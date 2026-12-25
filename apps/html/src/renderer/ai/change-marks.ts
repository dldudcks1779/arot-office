import { ancestorsOf, elementCovering, isSortedByStart, type ParseMap } from '../document/parse-map'

/**
 * Where the preview marks what the AI changed. The source pane marks source
 * ranges; the preview draws boxes over page elements, so each range becomes
 * the elements it wrote (the topmost ones wholly inside it) or, when it sits
 * inside one element (a text, an attribute, a style), that element.
 */

/** never drawn as a box of their own: the page itself, or things with no place on it */
const NOT_DRAWN = new Set([
  'html',
  'head',
  'body',
  'base',
  'link',
  'meta',
  'noscript',
  'script',
  'style',
  'template',
  'title',
])
/** nothing inside these has a place on the page */
const HIDDEN_INSIDE = new Set(['head', 'noscript', 'script', 'style', 'template'])

export interface ChangedElements {
  /** the elements to mark, none inside another */
  sids: number[]
  /** every range found an element to mark (no head or style edit, no whole-page rewrite) */
  complete: boolean
}

export function changedElements(
  map: ParseMap,
  source: string,
  ranges: ReadonlyArray<readonly [number, number]>,
): ChangedElements {
  const drawn = (sid: number): boolean => {
    const entry = map.bySid.get(sid)
    if (!entry || NOT_DRAWN.has(entry.tag)) return false
    return !ancestorsOf(map, sid).some((a) => HIDDEN_INSIDE.has(a.tag))
  }
  let textStart = 0
  while (textStart < source.length && /\s/.test(source[textStart]!)) textStart++
  if (textStart >= source.length) textStart = -1
  let textEnd = source.length
  while (textEnd > 0 && /\s/.test(source[textEnd - 1]!)) textEnd--
  const picked = new Set<number>()
  let complete = true
  const els = map.elements
  const sorted = isSortedByStart(map)
  for (const range of ranges) {
    let [from, to] = range
    // a range's edge whitespace belongs to no element
    while (from < to && /\s/.test(source[from]!)) from++
    while (to > from && /\s/.test(source[to - 1]!)) to--
    if (to <= from) continue
    // the whole page was written anew: a box over all of it would only hide what it looks like
    if (from <= textStart && to >= textEnd) {
      complete = false
      continue
    }
    // In a start-ordered map the elements that begin inside the range are one run, found by
    // binary search. Markup the parser has to move (a `<p>` straight inside a `<table>`) leaves
    // the map out of order, and then every element is looked at, as before.
    let lo = 0
    if (sorted) {
      let hi = els.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (els[mid]!.range[0] < from) lo = mid + 1
        else hi = mid
      }
    }
    let foundInside = false
    for (let i = lo; i < els.length; i++) {
      const e = els[i]!
      if (e.range[0] > to) {
        if (sorted) break
        continue
      }
      if (e.range[0] >= from && e.range[1] <= to && drawn(e.sid)) {
        picked.add(e.sid)
        foundInside = true
      }
    }
    if (foundInside) continue
    const covering = elementCovering(map, from, to)
    if (covering && drawn(covering.sid)) picked.add(covering.sid)
    else complete = false
  }
  // a box inside another marked box would only darken it
  const sids = [...picked].filter(
    (sid) => !ancestorsOf(map, sid).some((ancestor) => picked.has(ancestor.sid)),
  )
  return { sids, complete }
}
