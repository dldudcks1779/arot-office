/** Who speaks next, as far as it is known before the words are there. */
import { withHeard, type Heard, type Transcript, type VoiceNote } from '@genoffice/voice-note'

const SHOWN = 24

/**
 * The text as it will be divided once the next stretches of speech are written
 * down. They go through the same rules as real words, so a name that is shown
 * early is the name that stays. Turns whose id `note` does not have are still empty.
 */
export function comingText(note: VoiceNote, heard: Heard | null): Transcript {
  const { transcript, manifest } = note
  const { nextMs } = transcript
  const next = (heard?.stretches ?? [])
    .filter(({ startMs, endMs }) => startMs >= nextMs && endMs > startMs)
    .sort((a, b) => a.startMs - b.startMs)
    .slice(0, SHOWN)
  const last = next.at(-1)
  if (!heard || !last) return transcript
  const words = next.map(({ startMs, endMs }) => ({ text: '…', startMs, endMs, glued: false }))
  const guess = withHeard(note, {
    ...heard,
    pieces: [...heard.pieces, { startMs: nextMs, endMs: last.endMs, words }],
    nextMs: Math.min(manifest.durationMs, last.endMs),
  })
  // What is written already stays as it is.
  const written = new Map(transcript.turns.map((turn) => [turn.id, turn]))
  const { turns } = guess.transcript
  return { ...guess.transcript, turns: turns.map((turn) => written.get(turn.id) ?? turn) }
}
