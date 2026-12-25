import { newId } from '../model/ids'
import type { Turn, VoiceNote, Word } from '../model/types'
import { withTranscript } from './speakers'
import { carryWords, isUnspaced, wordPlaces } from './words'

export const replaceTurnText = (note: VoiceNote, turnId: string, text: string): VoiceNote =>
  replaceTurnTexts(note, new Map([[turnId, text]]))

/** Changes the text of many turns as one edit, for replacing everywhere. */
export function replaceTurnTexts(note: VoiceNote, texts: ReadonlyMap<string, string>): VoiceNote {
  let changed = false
  const turns = note.transcript.turns.map((turn) => {
    const text = texts.get(turn.id)
    if (text === undefined || text === turn.text) return turn
    changed = true
    return { ...turn, text, words: carryWords(turn, text), edited: true }
  })
  return changed ? withTranscript(note, { turns }) : note
}

/**
 * Splits a turn at a place in its text (UTF-16 units, as a caret counts them).
 * A word the place falls inside is split with it. Nothing happens where one
 * side would be empty.
 */
export function splitTurn(
  note: VoiceNote,
  turnId: string,
  offset: number,
  id = newId(),
): VoiceNote {
  const { turns } = note.transcript
  const at = turns.findIndex((turn) => turn.id === turnId)
  const turn = turns[at]
  if (!turn) return note
  const cut = wholeCharacter(turn.text, offset)
  const text = [turn.text.slice(0, cut).trimEnd(), turn.text.slice(cut).trimStart()] as const
  if (text[0].trim() === '' || text[1] === '') return note

  const head: Word[] = []
  const tail: Word[] = []
  wordPlaces(turn).forEach(({ start, end }, i) => {
    const word = turn.words[i]!
    if (end <= cut) head.push(word)
    else if (start >= cut) tail.push(word)
    else {
      const spoken = word.text.trim()
      const atMs = between(word.startMs, word.endMs, (cut - start) / (end - start))
      head.push({ ...word, text: spoken.slice(0, cut - start), endMs: atMs })
      tail.push({ ...word, text: spoken.slice(cut - start), startMs: atMs })
    }
  })
  const guess = between(turn.startMs, turn.endMs, cut / turn.text.length)
  const tailMs = tail[0]?.startMs ?? Math.max(guess, head[head.length - 1]?.endMs ?? 0)
  const headMs = Math.min(tailMs, head[head.length - 1]?.endMs ?? tailMs)
  const next = turns.slice()
  next.splice(
    at,
    1,
    { ...turn, text: text[0], words: head, endMs: headMs, edited: true },
    { ...turn, id, text: text[1], words: tail, startMs: tailMs, edited: true },
  )
  return withTranscript(note, { turns: next })
}

/** Adds a turn to the end of the one before it, when both are by the same speaker. */
export function joinWithPrevious(note: VoiceNote, turnId: string): VoiceNote {
  const { turns } = note.transcript
  const at = turns.findIndex((turn) => turn.id === turnId)
  const turn = turns[at]
  const before = turns[at - 1]
  if (!turn || !before || before.speaker !== turn.speaker) return note
  const joined: Turn = {
    ...turn,
    ...before,
    text: before.text + spaceBetween(before.text, turn.text) + turn.text,
    words: [...before.words, ...turn.words],
    endMs: Math.max(before.endMs, turn.endMs),
    edited: true,
    overlap: before.overlap || turn.overlap,
  }
  const next = turns.slice()
  next.splice(at - 1, 2, joined)
  return withTranscript(note, { turns: next })
}

/** Nothing beside an empty text or a space, or between scripts written without spaces. */
function spaceBetween(before: string, after: string): string {
  if (before === '' || after === '' || /\s$/.test(before) || /^\s/.test(after)) return ''
  return isUnspaced(before.slice(-1)) && isUnspaced(after.slice(0, 1)) ? '' : ' '
}

const between = (startMs: number, endMs: number, share: number): number =>
  Math.round(startMs + (endMs - startMs) * share)

/** A caret position that does not cut a surrogate pair in two. */
function wholeCharacter(text: string, offset: number): number {
  const at = Math.max(0, Math.min(text.length, Math.trunc(offset)))
  return /[\udc00-\udfff]/.test(text.charAt(at)) && /[\ud800-\udbff]/.test(text.charAt(at - 1))
    ? at - 1
    : at
}
