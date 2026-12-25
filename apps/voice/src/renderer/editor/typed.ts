/** What typing in a turn comes to. Pure: the page around it is in `TurnText.tsx`. */

/**
 * The text of a turn after a person made `typed` out of `before`. The engine may
 * have added words to the turn since `before` was drawn; they stay behind it.
 */
export function mergeTyped(before: string, typed: string, now: string): string {
  if (now === before || !now.startsWith(before)) return typed
  return typed + now.slice(before.length)
}

/** A turn is one line, wherever its text came from. */
export const asOneLine = (text: string): string => text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ')

/** Where the caret belongs when a text is replaced under it: behind what changed. */
export function caretAfter(before: string, after: string): number {
  const shorter = Math.min(before.length, after.length)
  let head = 0
  while (head < shorter && before[head] === after[head]) head++
  let tail = 0
  while (tail < shorter - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++
  return after.length - tail
}
