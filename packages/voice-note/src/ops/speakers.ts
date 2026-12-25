import { regroup } from '../model/alike'
import { newId } from '../model/ids'
import type { Lane, Speaker, Transcript, Turn, VoiceNote } from '../model/types'

export const withTranscript = (note: VoiceNote, change: Partial<Transcript>): VoiceNote => ({
  ...note,
  transcript: { ...note.transcript, ...change },
})

/**
 * The number to show for a speaker without a name: the order in which people
 * first speak. Named speakers are counted too, so naming one does not renumber
 * the others. So is somebody who speaks and is not on the list: whoever says
 * something is shown and sent as somebody.
 */
export function speakerNumbers({ speakers, turns, lanes }: Transcript): Map<string, number> {
  const numbers = new Map<string, number>()
  const heard = [...lanes].sort((a, b) => a.startMs - b.startMs)
  const inOrder = [turns, heard].flatMap((list) => list.map((item) => item.speaker))
  for (const id of [...inOrder, ...speakers.map((speaker) => speaker.id)]) {
    if (!numbers.has(id)) numbers.set(id, numbers.size + 1)
  }
  return numbers
}

/** An empty name goes back to the shown number. */
export function renameSpeaker(note: VoiceNote, id: string, name: string): VoiceNote {
  const next = name.trim() || null
  const { speakers } = note.transcript
  if (!speakers.some((speaker) => speaker.id === id && speaker.name !== next)) return note
  return withTranscript(note, {
    speakers: speakers.map((speaker) => (speaker.id === id ? { ...speaker, name: next } : speaker)),
  })
}

/** Gives one turn to another speaker, with its part of the playback lanes. */
export function setTurnSpeaker(note: VoiceNote, turnId: string, speaker: string): VoiceNote {
  const { speakers, turns, lanes } = note.transcript
  const at = turns.findIndex((turn) => turn.id === turnId)
  const turn = turns[at]
  if (!turn || turn.speaker === speaker || !speakers.some(({ id }) => id === speaker)) return note
  const next = turns.slice()
  next[at] = { ...turn, speaker, edited: true }
  return withTranscript(note, { turns: next, lanes: moveLanes(lanes, turn, speaker) })
}

/** "A new speaker" on one turn. */
export function setTurnToNewSpeaker(note: VoiceNote, turnId: string, id = newId()): VoiceNote {
  if (!note.transcript.turns.some((turn) => turn.id === turnId)) return note
  return setTurnSpeaker(addSpeaker(note, id), turnId, id)
}

/** There is no limit: the model tells eight people apart, a person may add more. */
export function addSpeaker(note: VoiceNote, id = newId(), name: string | null = null): VoiceNote {
  const { speakers } = note.transcript
  if (speakers.some((speaker) => speaker.id === id)) return note
  return withTranscript(note, { speakers: [...speakers, { id, name }] })
}

/**
 * Makes two speakers one. `from` leaves the list, and everything it said points
 * to `into`, which keeps its own name or else takes over the other's.
 */
export const mergeSpeakers = (note: VoiceNote, from: string, into: string): VoiceNote =>
  mergeAll(note, [from, into], into)

/**
 * Makes several speakers one, in one step. `keep` stays, with its own name or
 * else that of whoever spoke most. Left out, it is the one a person has named,
 * or else the one who spoke most. Speakers the note does not list are passed over.
 */
export function mergeAll(note: VoiceNote, ids: readonly string[], keep?: string): VoiceNote {
  const { transcript } = note
  const { speakers, turns, lanes } = transcript
  const spoke = spokenTime(transcript)
  const time = ({ id }: Speaker) => spoke.get(id) ?? 0
  const meant = speakers.filter(({ id }) => ids.includes(id)).sort((a, b) => time(b) - time(a))
  const named = meant.find(({ name }) => name !== null)
  const kept = keep === undefined ? (named ?? meant[0]) : meant.find(({ id }) => id === keep)
  if (!kept || meant.length < 2) return note
  const into = kept.id
  const gone = new Set(meant.map(({ id }) => id).filter((id) => id !== into))
  const one = { ...kept, name: kept.name ?? named?.name ?? null }
  const whose = <T extends Turn | Lane>(item: T): T =>
    gone.has(item.speaker) ? { ...item, speaker: into } : item
  const next = {
    ...transcript,
    speakers: speakers.flatMap((speaker) =>
      speaker === kept ? one : gone.has(speaker.id) ? [] : speaker,
    ),
    turns: turns.map(whose),
    lanes: joinLanes(lanes.map(whose), into),
  }
  return { ...note, transcript: regroup(next, (id) => (gone.has(id) ? into : id)) }
}

/** How long each speaker speaks. */
function spokenTime({ turns, lanes }: Transcript): Map<string, number> {
  const times = new Map<string, number>()
  for (const { speaker, startMs, endMs } of lanes.length > 0 ? lanes : turns) {
    times.set(speaker, (times.get(speaker) ?? 0) + endMs - startMs)
  }
  return times
}

function moveLanes(lanes: readonly Lane[], turn: Turn, speaker: string): readonly Lane[] {
  const { startMs, endMs } = turn
  const out: Lane[] = []
  for (const lane of lanes) {
    if (lane.speaker !== turn.speaker || lane.endMs <= startMs || lane.startMs >= endMs) {
      out.push(lane)
      continue
    }
    if (lane.startMs < startMs) out.push({ ...lane, endMs: startMs })
    out.push({
      ...lane,
      speaker,
      startMs: Math.max(lane.startMs, startMs),
      endMs: Math.min(lane.endMs, endMs),
    })
    if (lane.endMs > endMs) out.push({ ...lane, startMs: endMs })
  }
  return joinLanes(out, speaker)
}

/** In time order, with this speaker's overlapping stretches made one. */
function joinLanes(lanes: readonly Lane[], speaker: string): Lane[] {
  const out: Lane[] = []
  let last = -1
  for (const lane of [...lanes].sort((a, b) => a.startMs - b.startMs)) {
    const before = out[last]
    if (lane.speaker === speaker && before && lane.startMs <= before.endMs) {
      out[last] = { ...before, endMs: Math.max(before.endMs, lane.endMs) }
      continue
    }
    if (lane.speaker === speaker) last = out.length
    out.push(lane)
  }
  return out
}
