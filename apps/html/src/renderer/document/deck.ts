import type { ParseMap } from './parse-map'

/** the element itself, then each parent in turn */
function selfAndAncestors(map: ParseMap, sid: number): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  let cur = map.bySid.get(sid)
  while (cur) {
    if (seen.has(cur.sid)) break
    seen.add(cur.sid)
    out.push(cur.sid)
    if (cur.parentSid === null) break
    cur = map.bySid.get(cur.parentSid)
  }
  return out
}

/** index of the slide that is, or contains, the element; -1 when it is in none */
export function slideIndexOf(
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  sid: number,
): number {
  if (!map.bySid.has(sid)) return -1
  const indexBySid = new Map<number, number>()
  for (let i = 0; i < sids.length; i++) {
    const slideSid = sids[i]
    if (slideSid !== null && !indexBySid.has(slideSid)) indexBySid.set(slideSid, i)
  }
  for (const cur of selfAndAncestors(map, sid)) {
    const index = indexBySid.get(cur)
    if (index !== undefined) return index
  }
  return -1
}

/** true for an element that contains every slide (the deck wrapper, the stage) */
export function holdsSlides(
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  sid: number,
): boolean {
  if (!map.bySid.has(sid)) return false
  let slideCount = 0
  for (const slideSid of sids) {
    if (slideSid === null) continue
    slideCount++
    if (!selfAndAncestors(map, slideSid).includes(sid)) return false
  }
  return slideCount > 0
}

/** start offset, in `after`, of the place where the two texts differ (common prefix/suffix); null when equal */
export function changedAt(before: string, after: string): number | null {
  if (before === after) return null
  const limit = Math.min(before.length, after.length)
  let start = 0
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start++
  // Common suffix can overlap the prefix when one text repeats the other
  // ("aa" -> "aaa"); cap it so it never pulls the start left of the real edit.
  let suffix = 0
  const suffixLimit = limit - start
  while (
    suffix < suffixLimit &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) {
    suffix++
  }
  return Math.min(start, after.length - suffix)
}

/** slide whose source range holds the offset, -1 for none */
export function slideAtOffset(
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  offset: number,
): number {
  if (!Number.isFinite(offset)) return -1
  let best = -1
  let bestLength = Infinity
  for (let i = 0; i < sids.length; i++) {
    const sid = sids[i]
    if (sid === null) continue
    const entry = map.bySid.get(sid)
    if (!entry) continue
    if (offset < entry.range[0] || offset >= entry.range[1]) continue
    const length = entry.range[1] - entry.range[0]
    if (length < bestLength) {
      best = i
      bestLength = length
    }
  }
  return best
}
