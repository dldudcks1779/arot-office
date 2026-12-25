/**
 * Keeps word times right when a person changes the text of a turn.
 *
 * Text is compared in pieces that stand between spaces. A piece that did not
 * change keeps its words, a changed one takes over the time of what stood
 * there, and a new one gets a share of the time between its neighbours.
 */

import type { Turn, Word } from '../model/types'

interface Piece {
  text: string
  words: readonly Word[]
}

/** Scripts written without spaces: one piece there can be a whole sentence. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

export const isUnspaced = (text: string): boolean => UNSPACED.test(text)

const piecesOf = (text: string): string[] => text.match(/\S+/g) ?? []

/**
 * Where each word stands in the text. A word that is not where it should be
 * gets an empty place, and the words after it are still found.
 */
export function wordPlaces({
  text,
  words,
}: Pick<Turn, 'text' | 'words'>): { start: number; end: number }[] {
  let at = 0
  return words.map((word) => {
    const spoken = word.text.trim()
    const start = spoken === '' ? -1 : text.indexOf(spoken, at)
    // Marks the engine left out of its words may stand in between, but not other words.
    if (start < 0 || /\S\s+\S/.test(text.slice(at, start))) return { start: at, end: at }
    at = start + spoken.length
    return { start, end: at }
  })
}

export function carryWords(turn: Turn, text: string): readonly Word[] {
  const next = piecesOf(text)
  const before = piecesOf(turn.text)
  if (next.length === before.length && next.every((piece, i) => piece === before[i])) {
    return turn.words
  }
  const places = wordPlaces(turn)
  const old: Piece[] = []
  let word = 0
  for (const match of turn.text.matchAll(/\S+/g)) {
    const end = match.index + match[0].length
    const from = word
    while (word < places.length && places[word]!.start < end) word++
    old.push({ text: match[0], words: turn.words.slice(from, word) })
  }
  return align(old, next, turn.startMs, turn.endMs)
}

function align(
  old: readonly Piece[],
  next: readonly string[],
  fromMs: number,
  toMs: number,
  refine = true,
): Word[] {
  const out: Word[] = []
  let oldAt = 0
  let nextAt = 0
  const fillUpTo = (oldEnd: number, nextEnd: number, untilMs: number) => {
    const after = out[out.length - 1]?.endMs ?? fromMs
    const room = { fromMs: Math.min(after, untilMs), toMs: untilMs }
    out.push(...retime(old.slice(oldAt, oldEnd), next.slice(nextAt, nextEnd), room, refine))
  }
  for (const [i, j] of unchanged(old, next)) {
    const { words } = old[i]!
    fillUpTo(i, j, words[0]!.startMs)
    out.push(...words)
    oldAt = i + 1
    nextAt = j + 1
  }
  fillUpTo(old.length, next.length, Math.max(toMs, out[out.length - 1]?.startMs ?? toMs))
  return out
}

/** Times for the pieces that now stand where `old` stood, or between two words if nothing did. */
function retime(
  old: readonly Piece[],
  next: readonly string[],
  room: { fromMs: number; toMs: number },
  refine: boolean,
): Word[] {
  if (next.length === 0) return []
  const words = old.flatMap((piece) => piece.words)
  if (words.length === 0) return share(next, room.fromMs, room.toMs)
  const first = words[0]!
  const last = words[words.length - 1]!
  if (refine && words.length > 1 && next.some(isUnspaced)) {
    const pieces = words.map((word) => ({ text: word.text.trim(), words: [word] }))
    const known = new Set(pieces.map((piece) => piece.text))
    const parts = next.flatMap((piece) => splitByWords(piece, known))
    return align(pieces, parts, first.startMs, last.endMs, false)
  }
  if (old.length === next.length && old.every((piece) => piece.words.length > 0)) {
    return old.map((piece, i) => ({
      text: next[i]!,
      startMs: piece.words[0]!.startMs,
      endMs: piece.words[piece.words.length - 1]!.endMs,
    }))
  }
  return share(next, first.startMs, Math.max(first.startMs, last.endMs))
}

/** Divides a stretch of time by the length of each text. */
function share(texts: readonly string[], fromMs: number, toMs: number): Word[] {
  const total = texts.reduce((sum, text) => sum + text.length, 0)
  let passed = 0
  let startMs = fromMs
  return texts.map((text) => {
    passed += text.length
    const endMs = Math.round(fromMs + ((toMs - fromMs) * passed) / total)
    const word = { text, startMs, endMs }
    startMs = endMs
    return word
  })
}

/** Cuts unspaced text where words that were there before still stand. */
function splitByWords(text: string, known: ReadonlySet<string>): string[] {
  const lengths = [...new Set([...known].map((word) => word.length))].sort((a, b) => b - a)
  const out: string[] = []
  let rest = ''
  for (let at = 0; at < text.length;) {
    const size = lengths.find((length) => length > 0 && known.has(text.slice(at, at + length)))
    if (size === undefined) {
      rest += text[at]!
      at++
      continue
    }
    if (rest !== '') out.push(rest)
    rest = ''
    out.push(text.slice(at, at + size))
    at += size
  }
  if (rest !== '') out.push(rest)
  return out
}

/** A longer comparison than this is a rewrite, and no word is worth looking for. */
const MAX_CELLS = 4_000_000

/** Index pairs of pieces that stayed, in order: the longest common run of them. */
function unchanged(old: readonly Piece[], next: readonly string[]): [number, number][] {
  const same = (i: number, j: number) => old[i]!.text === next[j] && old[i]!.words.length > 0
  let head = 0
  while (head < old.length && head < next.length && same(head, head)) head++
  let tail = 0
  while (
    tail < old.length - head &&
    tail < next.length - head &&
    same(old.length - 1 - tail, next.length - 1 - tail)
  ) {
    tail++
  }
  const pairs: [number, number][] = Array.from({ length: head }, (_, i) => [i, i])

  const rows = old.length - head - tail
  const columns = next.length - head - tail
  if (rows > 0 && columns > 0 && rows * columns <= MAX_CELLS) {
    const width = columns + 1
    const best = new Uint16Array((rows + 1) * width)
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = columns - 1; j >= 0; j--) {
        best[i * width + j] = same(head + i, head + j)
          ? best[(i + 1) * width + j + 1]! + 1
          : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!)
      }
    }
    for (let i = 0, j = 0; i < rows && j < columns;) {
      if (same(head + i, head + j)) pairs.push([head + i++, head + j++])
      else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i++
      else j++
    }
  }
  for (let k = tail; k > 0; k--) pairs.push([old.length - k, next.length - k])
  return pairs
}
