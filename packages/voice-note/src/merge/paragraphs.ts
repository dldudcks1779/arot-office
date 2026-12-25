/** Makes turns out of words whose speakers are known. */

import type { Turn } from '../model/types'
import { isUnspaced } from '../ops/words'
import type { HeardWord } from './heard'
import { endsSentence, gapBetween } from './voices'

export interface SaidWord {
  word: HeardWord
  speaker: string
  /** Somebody else is heard under this word too. */
  overlap: boolean
  /** Given where two voices of one speaker must not get into one turn. */
  voice?: number
}

/** Silence after which the same speaker starts a new turn. */
export const LONG_PAUSE_MS = 2000
/** A turn this long ends with its sentence. */
export const LONG_TURN_MS = 30_000
/** A turn this long, with no end of a sentence in sight, ends at any small pause. */
export const ENDLESS_TURN_MS = 60_000
export const SMALL_PAUSE_MS = 300

/**
 * Goes on from `open`, the last turn so far, or starts afresh. Each word is
 * judged only by the turn before it, so it makes no difference how many words
 * come at a time. `openVoice`: whose words end `open`, where voices stay apart.
 */
export function makeTurns(
  open: Turn | null,
  said: readonly SaidWord[],
  gaps: readonly number[],
  newTurnId: (startMs: number) => string,
  openVoice?: number,
): Turn[] {
  const out: Turn[] = []
  let turn = open && { ...open, words: [...open.words] }
  if (turn !== null) out.push(turn)
  let speaking = openVoice
  for (const { word, speaker, overlap, voice } of said) {
    const { text, startMs, endMs, glued } = word
    const goesOn = turn?.speaker === speaker && speaking === voice
    speaking = voice
    if (turn === null || !goesOn || endsBefore(turn, startMs, gaps)) {
      const id = newTurnId(startMs)
      turn = { id, speaker, startMs, endMs, text, words: [], edited: false, overlap: false }
      out.push(turn)
    } else {
      turn.text += (glued || areUnspaced(turn.text, text) ? '' : ' ') + text
      turn.endMs = Math.max(turn.endMs, endMs)
    }
    turn.words.push({ text, startMs, endMs })
    turn.overlap ||= overlap
  }
  return out
}

function endsBefore(turn: Turn, startMs: number, gaps: readonly number[]): boolean {
  const pause = startMs - turn.endMs
  const length = turn.endMs - turn.startMs
  return (
    pause >= (length >= ENDLESS_TURN_MS ? SMALL_PAUSE_MS : LONG_PAUSE_MS) ||
    (length >= LONG_TURN_MS && endsSentence(turn.text)) ||
    gapBetween(gaps, turn.endMs, startMs)
  )
}

/** Only for the first word of a piece: within one the engine says where spaces go. */
const areUnspaced = (before: string, after: string): boolean =>
  isUnspaced(before.replace(/[\p{P}\p{S}]+$/u, '').slice(-1)) && isUnspaced(after.slice(0, 1))
