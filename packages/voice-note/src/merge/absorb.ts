/**
 * Brings what the engine heard into a note.
 *
 * Only what was heard after `transcript.nextMs` is brought in, and only the
 * last turn can still grow, so nothing a person did before that point can be
 * overwritten or come back: not a corrected word, not a turn that was split,
 * joined, emptied or given to somebody else. The same call therefore serves the
 * open note, the last saved one ("do not save") and a recovered draft.
 */

import { readGroups, regroup, stillOpen, withGroups } from '../model/alike'
import { newId } from '../model/ids'
import type { Lane, Speaker, Transcript, Turn, VoiceNote, Word } from '../model/types'
import { NoteHistory } from '../ops/history'
import type { Heard, HeardWord } from './heard'
import { makeTurns, type SaidWord } from './paragraphs'
import { firstFrom, Voices } from './voices'

/** Brings new results into the open note. It is no step of the person's and cannot be undone. */
export function absorbHeard(history: NoteHistory, heard: Heard): void {
  if (!isResultOf(history.note, heard)) return
  // "Redo" puts back the text a turn had then. A turn that had grown since would lose what is new.
  const growLast = !history.canRedo
  const next = withHeard(history.note, heard, { growLast, apart: history.mayUnmerge })
  history.absorb(next, (after, before, sinceMs) => givenBack(after, before, heard, sinceMs))
}

/**
 * The note with everything in `heard` that it does not have yet. Nothing
 * happens while the voices are unknown, or when `heard` begins after the place
 * the note has got to: text would be missing in between. Nor when the note has the
 * text of another result there: half of one and half of the other is nobody's text.
 *
 * `apart`: speakers were merged and may be two again (`givenBack`), so what is
 * new keeps the voices of one speaker apart, each in turns and lanes of its own.
 */
export function withHeard(
  note: VoiceNote,
  heard: Heard,
  { growLast = true, apart = false } = {},
): VoiceNote {
  if (!isResultOf(note, heard)) return note
  const old = oldTurns(note.transcript, heard)
  return withSuggestion(bringIn(note, heard, old, { growLast, apart }), heard, old)
}

/** The text that was there before this result began. */
const oldTurns = ({ turns }: Transcript, { fromMs }: Heard): readonly Turn[] =>
  fromMs > 0 ? turns.filter((turn) => turn.startMs < fromMs) : []

/**
 * An undo changed whose a voice is, above all by putting a speaker back on the
 * list who was merged away. What was heard since the step it took back, from
 * `sinceMs` on, went to somebody else: these voices get their turns and lanes.
 * Whose a voice is, the text from before that time tells, then and now.
 */
function givenBack(after: VoiceNote, before: VoiceNote, heard: Heard, sinceMs: number): VoiceNote {
  const { transcript } = after
  const { nextMs } = transcript
  if (heard.stretches === null || nextMs <= sinceMs) return after
  const gaps = after.notes.gaps.map((gap) => gap.atMs)
  const voices = new Voices(heard.stretches)
  const peopleIn = ({ transcript: at }: VoiceNote) =>
    new People({ ...at, nextMs: sinceMs }, heard, voices, oldTurns(at, heard), gaps)
  const [then, now] = [peopleIn(before), peopleIn(after)]
  const moved = new Map<number, string>()
  for (const voice of voices.spans.keys()) {
    const speaker = now.find(voice)
    if (speaker !== null && speaker !== then.find(voice)) moved.set(voice, speaker)
  }
  if (moved.size === 0) return after

  const at = ({ startMs, endMs, text }: Word) => `${startMs} ${endMs} ${text}`
  const said = new Map<string, number>()
  for (const { words, spokenBy } of spoken(heard, voices, gaps, sinceMs)) {
    words.forEach((word, i) => said.set(at(word), spokenBy[i]!))
  }
  const turns = transcript.turns.map((turn) => {
    const [first] = turn.words
    // Nothing a person did since is left at this point: all of it was undone before.
    if (turn.edited || turn.endMs < sinceMs || first === undefined) return turn
    const speaker = moved.get(said.get(at(first))!)
    return speaker === undefined || speaker === turn.speaker ? turn : { ...turn, speaker }
  })

  // Two voices of one speaker may have had the same stretch, which was one lane then.
  const key = (speaker: string | null, { startMs, endMs }: Span) => `${speaker} ${startMs} ${endMs}`
  const owners = new Map<string, Set<string>>()
  for (const voice of voices.spans.keys()) {
    const speaker = then.find(voice)
    if (speaker === null) continue
    for (const span of voices.within(voice, heard.fromMs, after.manifest.durationMs)) {
      if (span.startMs < sinceMs || span.startMs >= nextMs) continue
      const all = owners.get(key(speaker, span)) ?? new Set()
      owners.set(key(speaker, span), all.add(moved.get(voice) ?? speaker))
    }
  }
  const lanes = transcript.lanes.flatMap((lane) =>
    [...(owners.get(key(lane.speaker, lane)) ?? [lane.speaker])].map((speaker) =>
      speaker === lane.speaker ? lane : { ...lane, speaker },
    ),
  )
  return { ...after, transcript: { ...transcript, turns, lanes: inOrder(lanes) } }
}

/**
 * "Transcribe again": the note with all of its text replaced, for
 * `NoteHistory.edit`. The same note comes back until `redo` has heard the whole
 * sound.
 *
 * A voice that spoke where a person of the old text did stays that person, with
 * the name and the merging a person gave. A named speaker nobody matches stays
 * in the list without text, so the name can still be picked.
 */
export function withRedo(note: VoiceNote, redo: Heard): VoiceNote {
  const { transcript, manifest } = note
  const { durationMs } = manifest
  if (redo.stretches === null || redo.fromMs > 0) return note
  if (durationMs === 0 || redo.nextMs < durationMs) return note
  const emptied = { ...transcript, state: 'partial', nextMs: 0, turns: [], lanes: [] } as const
  const empty = withGroups(emptied, [])
  const together: Together = new Map()
  const next = bringIn({ ...note, transcript: empty }, redo, transcript.turns, { together })
  const speaking = new Set(next.transcript.turns.map((turn) => turn.speaker))
  const speakers = next.transcript.speakers.filter(
    ({ id, name }) => name !== null || speaking.has(id),
  )
  const listed = new Set(speakers.map(({ id }) => id))
  // A speaker who is left without words takes the stretches the new result gave them along.
  const lanes = next.transcript.lanes.filter(({ speaker }) => listed.has(speaker))
  const told = { ...next.transcript, speakers, lanes }
  const written = { ...next, transcript: regroup(told, (id) => (listed.has(id) ? id : null)) }
  const suggested = withSuggestion(written, redo, transcript.turns)
  const heardAsOne = [...together.values()].map((group) =>
    [...group].filter((id) => listed.has(id)),
  )
  return withAsked(suggested, heardAsOne)
}

/** The note has the text of this result: its turns carry the `run` of what they were made from. */
export const hasTextOf = ({ transcript }: VoiceNote, { run }: Heard): boolean =>
  transcript.turns.some(({ id }) => id.startsWith(`${run}-`))

/** As `bringIn` makes them: with the `run` in front, and unlike the random id of a turn that was split. */
const OF_A_RESULT = /-\d+$/

/**
 * What was heard goes with the text that is shown: it wrote that text, or goes on from its end.
 * Another result that wrote any of it since `fromMs` says that it does not. Behind that end
 * only a recording can have text that was written down alone, which says nothing about this one.
 */
export const isResultOf = (note: VoiceNote, heard: Heard): boolean =>
  hasTextOf(note, heard) ||
  (!heard.isRedo &&
    heard.fromMs <= note.transcript.nextMs &&
    !note.transcript.turns.some(
      ({ id, startMs, endMs }) =>
        startMs < note.transcript.nextMs &&
        startMs >= heard.fromMs &&
        endMs > heard.fromMs &&
        OF_A_RESULT.test(id),
    ))

/** The one of these results, oldest first, that goes with the text that is shown. */
export const resultOf = (note: VoiceNote, results: Iterable<Heard>): Heard | null =>
  [...results].reverse().find((heard) => isResultOf(note, heard)) ?? null

/** Who a voice of a new result spoke for, where the old text had several people. */
type Together = Map<number, Set<string>>

/** Adds groups to ask about, past what the person already answered. */
function withAsked(note: VoiceNote, groups: readonly (readonly string[])[]): VoiceNote {
  const { transcript } = note
  const { alike = [] } = transcript
  const key = (group: readonly string[]) => JSON.stringify([...group].sort())
  const known = new Set(alike.map(key))
  const asked = stillOpen(transcript, groups).filter((group) => !known.has(key(group)))
  if (asked.length === 0) return note
  return { ...note, transcript: withGroups(transcript, [...alike, ...asked]) }
}

/**
 * Adds which speakers sound like one person, once for every result: whatever
 * the person made of it since, merging, naming or saying no, is their answer.
 * It waits for the whole text, because only then every voice is somebody.
 */
function withSuggestion(note: VoiceNote, heard: Heard, old: readonly Turn[]): VoiceNote {
  const { transcript } = note
  const { alikeRuns = [], alike = [] } = transcript
  if (!heard.alike?.length || heard.stretches === null) return note
  if (transcript.state !== 'done' || alikeRuns.includes(heard.run)) return note
  const gaps = note.notes.gaps.map((gap) => gap.atMs)
  // A result kept for its voices alone has no words to follow: the note's text has them.
  const known = heard.pieces.length > 0 ? old : transcript.turns
  const people = new People(transcript, heard, new Voices(heard.stretches), known, gaps)
  const listed = new Set(transcript.speakers.map(({ id }) => id))
  const found = readGroups(heard.alike, (voice) => {
    const speaker = people.find(voice as number)
    return speaker !== null && listed.has(speaker) ? speaker : null
  })
  const open = stillOpen(transcript, found)
  // What an earlier result said and nobody answered stands, unless this one speaks of the same people.
  const now = new Set(open.flat())
  const waiting = alike.filter((group) => !group.some((id) => now.has(id)))
  const told = { ...transcript, alikeRuns: [...alikeRuns, heard.run] }
  return { ...note, transcript: withGroups(told, [...open, ...waiting]) }
}

/** `old` is the text in which the people are already known, from another result than `heard`. */
function bringIn(
  note: VoiceNote,
  heard: Heard,
  old: readonly Turn[],
  how: { growLast?: boolean; apart?: boolean; together?: Together },
): VoiceNote {
  const { growLast = false, apart: voicesApart = false, together } = how
  const { manifest, transcript } = note
  const { durationMs } = manifest
  const fromMs = transcript.nextMs
  // A note whose sound has not been measured yet has no length to compare with.
  if (heard.stretches === null || fromMs < heard.fromMs || durationMs === 0) return note
  const nextMs = Math.min(durationMs, Math.max(fromMs, heard.nextMs))
  if (nextMs === fromMs && transcript.state !== 'none') return note

  const gaps = note.notes.gaps.map((gap) => gap.atMs)
  const voices = new Voices(heard.stretches)
  const fresh: { word: HeardWord; voice: number }[] = []
  for (const { piece, words, spokenBy } of spoken(heard, voices, gaps, fromMs)) {
    words.forEach((word, i) => {
      const whole = piece.startMs >= fromMs || middle(word) >= fromMs
      if (whole && word.startMs < durationMs) fresh.push({ word, voice: spokenBy[i]! })
    })
  }

  const people = new People(transcript, heard, voices, old, gaps)
  const known = new Set([...voices.spans.keys()].filter((voice) => people.find(voice) !== null))
  for (const { voice } of fresh) if (people.find(voice) === null) people.add(voice)

  const apart = keptApart(transcript, old)
  const said = fresh.map(({ word, voice }): SaidWord => {
    const overlap = isOverlapped(word, voices, (other) => people.find(other) ?? `voice ${other}`)
    // A word belongs where most of it is.
    const speaker = people.find(voice)!
    const parts = apart(speaker, word)
    const most = parts.length === 1 ? parts[0]! : mostOf(parts, speaker, old)
    if (most.speaker !== speaker && together) {
      const group = together.get(voice) ?? new Set([speaker])
      together.set(voice, group.add(most.speaker))
    }
    return { word, speaker: most.speaker, overlap, ...(voicesApart && { voice }) }
  })
  const { turns } = transcript
  const last = turns[turns.length - 1]
  const open = growLast && last && !last.edited && last.id.startsWith(`${heard.run}-`) ? last : null
  const taken = new Set(turns.map((turn) => turn.id))
  const idFor = (startMs: number): string => {
    const id = `${heard.run}-${startMs}`
    const free = taken.has(id) ? newId() : id
    taken.add(free)
    return free
  }
  const openVoice = voicesApart ? lastVoice(heard, voices, gaps, fromMs) : undefined
  const made = makeTurns(open, said, gaps, idFor, openVoice)

  const lanes: Lane[] = []
  for (const voice of voices.spans.keys()) {
    const speaker = people.find(voice)
    if (speaker === null) continue
    const since = known.has(voice) ? fromMs : heard.fromMs
    for (const lane of voices.within(voice, heard.fromMs, durationMs)) {
      if (lane.startMs < since || lane.startMs >= nextMs) continue
      const parts = apart(speaker, lane)
      // What is left beside the end of an old turn is only its edge.
      lanes.push(
        ...parts.filter((part) => parts.length === 1 || part.endMs - part.startMs >= OVERLAP_MS),
      )
    }
  }
  return {
    ...note,
    manifest: { ...manifest, models: { ...manifest.models, ...heard.models } },
    transcript: {
      ...transcript,
      state: nextMs >= durationMs ? 'done' : transcript.state === 'stopped' ? 'stopped' : 'partial',
      nextMs,
      speakers: people.speakers,
      turns: said.length === 0 ? turns : [...(open ? turns.slice(0, -1) : turns), ...made],
      lanes:
        lanes.length === 0
          ? transcript.lanes
          : joinLanes([...transcript.lanes, ...lanes], voicesApart),
    },
  }
}

/** The pieces that reach past `sinceMs`, with the voice of each word. */
function* spoken(heard: Heard, voices: Voices, gaps: readonly number[], sinceMs: number) {
  for (const piece of heard.pieces) {
    if (piece.endMs <= sinceMs) continue
    const words = besideGaps(piece.words, gaps)
    yield { piece, words, spokenBy: voices.of(words, gaps) }
  }
}

/** Whose word is the last before this time. */
function lastVoice(
  heard: Heard,
  voices: Voices,
  gaps: readonly number[],
  beforeMs: number,
): number | undefined {
  for (let i = heard.pieces.length - 1; i >= 0; i--) {
    const piece = heard.pieces[i]!
    if (piece.startMs >= beforeMs) continue
    const words = besideGaps(piece.words, gaps)
    let last = words.length - 1
    while (last >= 0 && piece.endMs > beforeMs && middle(words[last]!) >= beforeMs) last--
    if (last >= 0) return voices.of(words, gaps)[last]
  }
  return undefined
}

/**
 * The part of a word that most of it belongs to. Only time in somebody's old
 * turns counts, as the gap between two turns is nobody's; even, the old text wins.
 */
function mostOf<T extends Span & { speaker: string }>(
  parts: readonly T[],
  heardAs: string,
  old: readonly Turn[],
): T {
  const own = (part: T): number => {
    if (part.speaker !== heardAs) return part.endMs - part.startMs
    let time = 0
    const first = Math.max(0, firstFrom(old.length, (k) => old[k]!.startMs >= part.startMs) - 1)
    for (let i = first; i < old.length && old[i]!.startMs < part.endMs; i++) {
      const turn = old[i]!
      if (turn.speaker !== heardAs) continue
      time += Math.max(0, Math.min(part.endMs, turn.endMs) - Math.max(part.startMs, turn.startMs))
    }
    return time
  }
  let best = parts[0]!
  for (const part of parts.slice(1)) {
    const [mine, theirs] = [own(part), own(best)]
    if (mine > theirs || (mine === theirs && best.speaker === heardAs)) best = part
  }
  return best
}

const middle = ({ startMs, endMs }: { startMs: number; endMs: number }): number =>
  (startMs + endMs) / 2

type Span = { startMs: number; endMs: number }

/**
 * A new result never makes one person of two people of the old text: they are
 * only asked about (`Together`). Where the old text gave somebody a stretch, a
 * voice the new result gives to another person of the old text leaves it to them.
 * A voice that is somebody new may take a part of anyone's stretch: that splits,
 * and splitting is not merging.
 */
function keptApart(
  { speakers }: Transcript,
  old: readonly Turn[],
): (speaker: string, span: Span) => (Span & { speaker: string })[] {
  const before = new Set(speakers.map(({ id }) => id))
  const isApart = (a: string, b: string): boolean => a !== b && before.has(a) && before.has(b)
  return (speaker, { startMs, endMs }) => {
    const out: (Span & { speaker: string })[] = []
    let at = startMs
    // The turn before the first one that begins in the span may still reach into it.
    const first = Math.max(0, firstFrom(old.length, (k) => old[k]!.startMs >= startMs) - 1)
    for (let i = before.has(speaker) ? first : old.length; i < old.length; i++) {
      const turn = old[i]!
      if (turn.startMs >= endMs) break
      if (turn.endMs <= at || !isApart(speaker, turn.speaker)) continue
      const from = Math.max(at, turn.startMs)
      const to = Math.min(endMs, turn.endMs)
      if (from > at) out.push({ speaker, startMs: at, endMs: from })
      out.push({ speaker: turn.speaker, startMs: from, endMs: to })
      at = to
    }
    if (at < endMs || out.length === 0) out.push({ speaker, startMs: at, endMs })
    return out
  }
}

/**
 * Where the recording was interrupted two sounds touch, and the engine may hear
 * one word across the seam. Such a word keeps only its longer side.
 */
function besideGaps(words: readonly HeardWord[], gaps: readonly number[]): readonly HeardWord[] {
  if (gaps.length === 0) return words
  let after = 0
  return words.map((word) => {
    let { startMs, endMs } = word
    for (let i = firstFrom(gaps.length, (k) => gaps[k]! > startMs); i < gaps.length; i++) {
      const gap = gaps[i]!
      if (gap >= endMs) break
      if (gap - startMs >= endMs - gap) endMs = gap
      else startMs = gap
    }
    startMs = Math.max(startMs, after)
    after = startMs
    return { ...word, startMs, endMs: Math.max(startMs, endMs) }
  })
}

/** Less than this is only the edge of somebody else's stretch. */
const OVERLAP_MS = 150

function isOverlapped(
  { startMs, endMs }: HeardWord,
  voices: Voices,
  personOf: (voice: number) => string,
): boolean {
  const spans: { person: string; startMs: number; endMs: number }[] = []
  for (const voice of voices.spans.keys()) {
    for (const span of voices.within(voice, startMs, endMs)) {
      spans.push({ person: personOf(voice), ...span })
    }
  }
  return spans.some((a, i) =>
    spans.some(
      (b, k) =>
        k > i &&
        a.person !== b.person &&
        Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs) >= OVERLAP_MS,
    ),
  )
}

/** A voice that covers this much of somebody's old text is that person. */
const SAME_PERSON_MS = 1000

/**
 * Who in the note each voice is.
 *
 * A voice that was new got a speaker whose id names the result and the voice,
 * so it is found again whatever the person does to single turns. When that
 * speaker is gone because the person merged it, whoever has its words now takes
 * over.
 *
 * A voice in a result that goes on from older text is first looked for there:
 * it is the person, as the note shows them now, with whom it shares the most
 * time. Two voices may be the same person. One voice that covers two people
 * becomes the one it shares more time with: their old text stays apart, and
 * what is new can be given to the other by hand. A voice with only a sliver of
 * someone's text is somebody new, because merging two speakers is one step and
 * pulling two people apart is not.
 */
class People {
  speakers: readonly Speaker[]
  private readonly found = new Map<number, string | null>()
  private oldTime: Times | null = null
  private newTime: { untouched: Times; edited: Times } | null = null

  constructor(
    private readonly transcript: Transcript,
    private readonly heard: Heard,
    private readonly voices: Voices,
    private readonly old: readonly Turn[],
    private readonly gaps: readonly number[],
  ) {
    this.speakers = transcript.speakers
  }

  find(voice: number): string | null {
    const before = this.found.get(voice)
    if (before !== undefined) return before
    const own = this.ownId(voice)
    const speaker = this.speakers.some(({ id }) => id === own)
      ? own
      : (this.inOldText(voice) ?? this.mergedInto(voice))
    this.found.set(voice, speaker)
    return speaker
  }

  add(voice: number): void {
    const id = this.ownId(voice)
    this.speakers = [...this.speakers, { id, name: null }]
    this.found.set(voice, id)
  }

  private ownId(voice: number): string {
    return `${this.heard.run}-s${voice}`
  }

  private inOldText(voice: number): string | null {
    this.oldTime ??= this.timeInOldText()
    const speaker = longest(this.oldTime.get(voice))
    if (speaker === null) return null
    let whole = 0
    for (const shared of this.oldTime.values()) whole += shared.get(speaker) ?? 0
    const time = this.oldTime.get(voice)!.get(speaker)!
    return time >= SAME_PERSON_MS || time * 2 >= whole ? speaker : null
  }

  private timeInOldText(): Times {
    const said = this.old.flatMap(({ words, speaker, text, startMs, endMs }) =>
      // A turn without words is one a person emptied.
      (words.length > 0 ? words : [{ text, startMs, endMs }]).map((word) => ({ word, speaker })),
    )
    const words = said.map(({ word }) => word)
    const times: Times = new Map()
    this.voices.of(words, this.gaps).forEach((voice, i) => {
      addTime(times, voice, said[i]!.speaker, words[i]!)
    })
    return times
  }

  private mergedInto(voice: number): string | null {
    this.newTime ??= this.timeInNewText()
    // A turn given to somebody by hand says nothing about the rest of what the voice says.
    return longest(this.newTime.untouched.get(voice)) ?? longest(this.newTime.edited.get(voice))
  }

  /** The same for what this result has already put into the note. */
  private timeInNewText(): { untouched: Times; edited: Times } {
    const { turns, nextMs } = this.transcript
    const times = { untouched: new Map(), edited: new Map() } satisfies Record<string, Times>
    for (const piece of this.heard.pieces) {
      if (piece.startMs >= nextMs) break
      const words = besideGaps(piece.words, this.gaps)
      this.voices.of(words, this.gaps).forEach((voice, i) => {
        const atMs = middle(words[i]!)
        const turn = turns[firstFrom(turns.length, (k) => turns[k]!.startMs > atMs) - 1]
        if (atMs >= nextMs || turn === undefined) return
        addTime(turn.edited ? times.edited : times.untouched, voice, turn.speaker, words[i]!)
      })
    }
    return times
  }
}

/** For each voice, how long it shares with each person. */
type Times = Map<number, Map<string, number>>

function addTime(
  times: Times,
  voice: number,
  speaker: string,
  { startMs, endMs }: { startMs: number; endMs: number },
): void {
  const shared = times.get(voice) ?? new Map<string, number>()
  shared.set(speaker, (shared.get(speaker) ?? 0) + Math.max(1, endMs - startMs))
  times.set(voice, shared)
}

function longest(times: ReadonlyMap<string, number> | undefined): string | null {
  let speaker: string | null = null
  let most = 0
  for (const [id, time] of times ?? []) {
    if (time > most) {
      most = time
      speaker = id
    }
  }
  return speaker
}

const inOrder = (lanes: readonly Lane[]): Lane[] =>
  [...lanes].sort(
    (a, b) => a.startMs - b.startMs || a.endMs - b.endMs || (a.speaker < b.speaker ? -1 : 1),
  )

/**
 * In time order, with what one speaker says without a break as one lane. With
 * `apart` only a lane that is there already is left out.
 */
function joinLanes(lanes: readonly Lane[], apart: boolean): Lane[] {
  const out: Lane[] = []
  const last = new Map<string, number>()
  for (const lane of inOrder(lanes)) {
    const at = last.get(lane.speaker)
    const before = at === undefined ? undefined : out[at]
    const same = before?.startMs === lane.startMs && before.endMs === lane.endMs
    if (before !== undefined && (apart ? same : lane.startMs <= before.endMs)) {
      if (lane.endMs > before.endMs) out[at!] = { ...before, endMs: lane.endMs }
      continue
    }
    last.set(lane.speaker, out.length)
    out.push(lane)
  }
  return out
}
