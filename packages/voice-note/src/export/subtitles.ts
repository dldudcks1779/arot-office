/**
 * The note as SRT subtitles in note time.
 *
 * The text of a turn decides what is shown and its words only say when, so text
 * that lost its words is still there, with a share of the time around it.
 */

import type { Turn, VoiceNote } from '../model/types'
import { isUnspaced, wordPlaces } from '../ops/words'
import { oneLine, speakerNames, type ExportLabels } from './timeline'

const MAX_CAPTION_MS = 7000
/** A shorter one cannot be read. When people speak at once, the one before gives way. */
const MIN_CAPTION_MS = 700
/** Characters in one line. A caption has at most two lines. */
const LINE_OF_NARROW = 42
/** Hangul, kana, Chinese characters and emoji are wider and take longer to read. */
const LINE_OF_WIDE = 20

/** The width of a full line, in a unit that counts both kinds of characters in whole numbers. */
const LINE = LINE_OF_NARROW * LINE_OF_WIDE
const SPACE = LINE_OF_WIDE

/** The smallest piece of text a caption can end after. */
interface Unit {
  text: string
  width: number
  /** The text goes on from the unit before it without a space. */
  joined: boolean
  startMs: number
  endMs: number
}

interface Caption {
  startMs: number
  endMs: number
  lines: string[]
}

export function noteToSrt(
  { transcript }: VoiceNote,
  labels: Pick<ExportLabels, 'speaker'>,
  choice: { speakers: boolean },
): string {
  const names = choice.speakers ? speakerNames(transcript, labels) : new Map<string, string>()
  const captions = transcript.turns.flatMap((turn) =>
    captionsOf(unitsOf(turn), names.get(turn.speaker) ?? ''),
  )
  return apart(captions)
    .map(({ startMs, endMs, lines }, i) => {
      // Some players look for this arrow in any line.
      const text = lines.join('\n').replace(/-->/g, '→')
      return `${i + 1}\n${srtTime(startMs)} --> ${srtTime(endMs)}\n${text}\n`
    })
    .join('\n')
}

function srtTime(ms: number): string {
  const part = (value: number, digits = 2) => String(Math.floor(value)).padStart(digits, '0')
  const clock = [ms / 3_600_000, (ms / 60_000) % 60, (ms / 1000) % 60].map((value) => part(value))
  return `${clock.join(':')},${part(ms % 1000, 3)}`
}

/** Orders captions and moves them so that none overlap and all can be read. */
function apart(captions: readonly Caption[]): Caption[] {
  const out: Caption[] = []
  for (const caption of [...captions].sort((a, b) => a.startMs - b.startMs)) {
    const before = out[out.length - 1]
    const startMs = Math.max(caption.startMs, before ? before.startMs + MIN_CAPTION_MS : 0)
    if (before) before.endMs = Math.min(before.endMs, startMs)
    const endMs = Math.max(caption.endMs, startMs + MIN_CAPTION_MS)
    out.push({ ...caption, startMs, endMs: Math.min(endMs, startMs + MAX_CAPTION_MS) })
  }
  return out
}

/** The name stands only in the first caption of a turn. */
function captionsOf(words: readonly Unit[], name: string): Caption[] {
  const first = words[0]
  if (!first) return []
  const units = name === '' ? words : [nameUnit(name, first.startMs), ...words]
  const out: Caption[] = []
  let from = 0
  while (from < units.length) {
    // The name never stands alone. It is at most a line, as is every word.
    const least = from + (from === 0 && name !== '' ? 2 : 1)
    let to = least
    const { startMs } = units[from]!
    while (
      to < units.length &&
      units[to]!.endMs - startMs <= MAX_CAPTION_MS &&
      breakOf(units, from, to + 1) !== null
    ) {
      to++
    }
    if (to < units.length) to = Math.max(least, goodEnd(units, from, to))
    const middle = breakOf(units, from, to)!
    const lines = [textOf(units.slice(from, middle)), textOf(units.slice(middle, to))]
    out.push({ startMs, endMs: units[to - 1]!.endMs, lines: lines.filter(Boolean) })
    from = to
  }
  return out
}

const SENTENCE_END = /[.?!。？！…]["'”’」』)\]]*$/

const endsSentence = (unit: Unit): boolean => SENTENCE_END.test(unit.text)

/**
 * A better end for a caption that is full at `to`: after a sentence in its
 * second half, or halfway when only a word or two of the sentence would be left
 * for the next one. The verb of a Korean sentence would often stand alone there.
 */
function goodEnd(units: readonly Unit[], from: number, to: number): number {
  for (let end = to; end - from > (to - from) / 2; end--) {
    if (endsSentence(units[end - 1]!)) return end
  }
  let shown = widthBetween(units, from, to)
  const little = shown / 3
  let left = 0
  let i = to
  do left += units[i]!.width
  while (left <= little && !endsSentence(units[i]!) && ++i < units.length)
  if (left > little) return to
  let end = to
  while (shown > left) {
    end--
    shown -= units[end]!.width
    left += units[end]!.width
  }
  return end
}

const widthBetween = (units: readonly { width: number }[], from: number, to: number): number =>
  units.slice(from, to).reduce((sum, unit) => sum + unit.width, 0)

/**
 * Where the second line starts so that both are about as long, `to` when one
 * line is enough, and null when two are not.
 */
function breakOf(units: readonly Unit[], from: number, to: number): number | null {
  const spaceBefore = (i: number) => (units[i]!.joined ? 0 : SPACE)
  let total = units[from]!.width
  for (let i = from + 1; i < to; i++) total += spaceBefore(i) + units[i]!.width
  if (total <= LINE) return to
  let best: number | null = null
  let bestWidth = LINE + 1
  let head = units[from]!.width
  for (let i = from + 1; i < to; i++) {
    const longer = Math.max(head, total - head - spaceBefore(i))
    if (longer < bestWidth) {
      best = i
      bestWidth = longer
    }
    head += spaceBefore(i) + units[i]!.width
  }
  return best
}

const textOf = (units: readonly Unit[]): string =>
  units.map((unit, i) => (i === 0 || unit.joined ? '' : ' ') + unit.text).join('')

const WIDE =
  /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\u3000-\u303f\uff00-\uff60]/u
/** Accents, and the parts of an emoji that is made of several. */
const NO_WIDTH = /\u200d.|[\p{M}\p{Cf}\p{Emoji_Modifier}]/gu

function widthOf(text: string): number {
  let width = 0
  for (const character of text.replace(NO_WIDTH, '')) {
    width += WIDE.test(character) ? LINE_OF_NARROW : LINE_OF_WIDE
  }
  return width
}

function nameUnit(name: string, atMs: number): Unit {
  let shown = `${name}:`
  if (widthOf(shown) > LINE) {
    const characters = segments(name, 'grapheme')
    do characters.pop()
    while (widthOf(`${characters.join('')}…:`) > LINE)
    shown = `${characters.join('').trimEnd()}…:`
  }
  return { text: shown, width: widthOf(shown), joined: false, startMs: atMs, endMs: atMs }
}

function unitsOf(turn: Turn): Unit[] {
  const heard = wordPlaces(turn)
    .map((place, i) => ({ ...place, word: turn.words[i]! }))
    .filter((place) => place.end > place.start)
  let at = 0
  const units: (Omit<Unit, 'startMs' | 'endMs'> & { time: [number, number] | null })[] = []
  for (const piece of turn.text.matchAll(/\S+/g)) {
    let start = piece.index
    for (const [i, raw] of cut(piece[0]).entries()) {
      const end = start + raw.length
      while (at < heard.length && heard[at]!.end <= start) at++
      let last = at
      while (last + 1 < heard.length && heard[last + 1]!.start < end) last++
      const [first, final] = [heard[at], heard[last]]
      const time: [number, number] | null =
        first && final && first.start < end ? [timeAt(first, start), timeAt(final, end)] : null
      const text = oneLine(raw)
      if (text !== '') units.push({ text, width: widthOf(text), joined: i > 0, time })
      start = end
    }
  }
  return timed(units, turn)
}

/** The time at a place in the text, inside a word by its share of the characters. */
function timeAt(
  { start, end, word }: { start: number; end: number; word: Turn['words'][number] },
  at: number,
): number {
  const share = Math.max(0, Math.min(1, (at - start) / (end - start)))
  return Math.round(word.startMs + (word.endMs - word.startMs) * share)
}

/** Gives units without a time their share of the time between their neighbours. */
function timed(
  units: readonly (Omit<Unit, 'startMs' | 'endMs'> & { time: [number, number] | null })[],
  turn: Turn,
): Unit[] {
  const out: Unit[] = []
  let nowMs = turn.startMs
  for (let i = 0; i < units.length;) {
    let next = i
    while (next < units.length && units[next]!.time === null) next++
    const untilMs = Math.max(nowMs, units[next]?.time?.[0] ?? turn.endMs)
    const total = widthBetween(units, i, next)
    const fromMs = nowMs
    let passed = 0
    for (; i < next; i++) {
      const { time: _, ...unit } = units[i]!
      passed += unit.width
      const endMs = Math.round(fromMs + ((untilMs - fromMs) * passed) / Math.max(1, total))
      out.push({ ...unit, startMs: nowMs, endMs })
      nowMs = endMs
    }
    if (next < units.length) {
      const { time, ...unit } = units[next]!
      const startMs = untilMs
      nowMs = Math.max(startMs, time![1])
      out.push({ ...unit, startMs, endMs: nowMs })
      i = next + 1
    }
  }
  return out
}

/** Cuts a piece that stands between spaces where it has no spaces of its own to break at. */
function cut(piece: string): string[] {
  const words = isUnspaced(piece) ? wordsOf(piece) : [piece]
  return words.flatMap((word) => (widthOf(word) <= LINE ? [word] : linesOf(word)))
}

/** Words of a script without spaces, each with the marks that belong to it. */
function wordsOf(piece: string): string[] {
  const out: string[] = []
  let opening = ''
  for (const segment of segments(piece, 'word')) {
    if (/^[\p{Ps}\p{Pi}]+$/u.test(segment)) opening += segment
    else if (/[\p{L}\p{N}]/u.test(segment) || opening !== '' || out.length === 0) {
      out.push(opening + segment)
      opening = ''
    } else out[out.length - 1] += segment
  }
  if (opening !== '') out.push(opening)
  return out
}

/** A word longer than a line, in pieces as long as a line. */
function linesOf(word: string): string[] {
  const out: string[] = []
  let line = ''
  for (const character of segments(word, 'grapheme')) {
    if (line !== '' && widthOf(line + character) > LINE) {
      out.push(line)
      line = ''
    }
    line += character
  }
  out.push(line)
  return out
}

const segments = (text: string, granularity: 'grapheme' | 'word'): string[] =>
  Array.from(segmenter(granularity).segment(text), ({ segment }) => segment)

const segmenters = new Map<string, Intl.Segmenter>()

function segmenter(granularity: 'grapheme' | 'word'): Intl.Segmenter {
  const known = segmenters.get(granularity) ?? new Intl.Segmenter(undefined, { granularity })
  segmenters.set(granularity, known)
  return known
}
