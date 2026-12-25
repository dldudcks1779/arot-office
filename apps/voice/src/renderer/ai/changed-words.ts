/** Shows on the page what the AI wrote into the text of the note. */
import type { Turn } from '@genoffice/voice-note'
import { textOfTurn } from '../editor/TurnText'

const HIGHLIGHT = 'vn-ai'
/** Two turns longer than this are only compared from their ends. */
const MOST_WORDS = 400

interface Word {
  text: string
  start: number
  end: number
}
const wordsOf = (text: string): Word[] =>
  [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => ({
    text: word,
    start: index,
    end: index + word.length,
  }))

/** The words of `now` that are not in `before`, neighbours as one stretch. */
export function changedWords(before: string, now: string): { start: number; end: number }[] {
  const [old, all] = [wordsOf(before), wordsOf(now)]
  let head = 0
  while (head < old.length && head < all.length && old[head]!.text === all[head]!.text) head++
  let tail = 0
  while (
    tail < Math.min(old.length, all.length) - head &&
    old.at(-1 - tail)!.text === all.at(-1 - tail)!.text
  ) {
    tail++
  }
  const from = old.slice(head, old.length - tail)
  const to = all.slice(head, all.length - tail)
  const kept = from.length <= MOST_WORDS && to.length <= MOST_WORDS ? inBoth(from, to) : new Set()
  const out: { start: number; end: number }[] = []
  to.forEach((word, i) => {
    if (kept.has(i)) return
    const last = out.at(-1)
    if (last && i > 0 && !kept.has(i - 1)) last.end = word.end
    else out.push({ start: word.start, end: word.end })
  })
  return out
}

/** The places in `to` of the longest row of words that stands in both, in the same order. */
function inBoth(from: readonly Word[], to: readonly Word[]): Set<number> {
  const longest = Array.from({ length: from.length + 1 }, () => new Uint16Array(to.length + 1))
  for (let a = from.length - 1; a >= 0; a--) {
    for (let b = to.length - 1; b >= 0; b--) {
      longest[a]![b] =
        from[a]!.text === to[b]!.text
          ? longest[a + 1]![b + 1]! + 1
          : Math.max(longest[a + 1]![b]!, longest[a]![b + 1]!)
    }
  }
  const kept = new Set<number>()
  for (let a = 0, b = 0; a < from.length && b < to.length;) {
    if (from[a]!.text === to[b]!.text) {
      kept.add(b)
      a++
      b++
    } else if (longest[a + 1]![b]! >= longest[a]![b + 1]!) a++
    else b++
  }
  return kept
}

/** Call it again whenever the text has changed; what the person writes over loses its mark. */
export function markChangedWords(
  before: ReadonlyMap<string, string> | null,
  turns: readonly Turn[],
): void {
  if (!CSS.highlights) return
  const ranges: Range[] = []
  for (const { id, text } of before ? turns : []) {
    const was = before!.get(id)
    const node = was === undefined || was === text ? null : textOfTurn(id)?.firstChild
    if (!node) continue
    const length = node.textContent?.length ?? 0
    for (const { start, end } of changedWords(was!, text)) {
      if (end > length) continue
      const range = new Range()
      range.setStart(node, start)
      range.setEnd(node, end)
      ranges.push(range)
    }
  }
  if (ranges.length > 0) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges))
  else CSS.highlights.delete(HIGHLIGHT)
}
