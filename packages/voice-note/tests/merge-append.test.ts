import { describe, expect, it } from 'vitest'

import {
  addSpeaker,
  alikeGroups,
  appendSound,
  joinWithPrevious,
  mergeSpeakers,
  NoteHistory,
  renameSpeaker,
  setTurnToNewSpeaker,
  splitTurn,
  withHeard,
  withRedo,
  type HeardRecord,
  type VoiceNote,
} from '../src/index'
import {
  conversations,
  heardFrom,
  lines,
  piece,
  recording,
  recordsOf,
  spans,
  start,
  turnWith,
  voices,
} from './heard-helpers'

/** A note of 10 s in which A and then B speak. */
const first = withHeard(
  recording(10_000),
  heardFrom([
    start('old'),
    voices('1@0-4900 2@5000-9900'),
    piece(0, 10_000, '가@0-2000 나.@2000-4900 다@5000-7000 라.@7000-9900'),
  ]),
)
const A = 'old-s1'
const B = 'old-s2'

const longer = (note: VoiceNote) =>
  appendSound(note, {
    segments: [{ file: 'audio/0002.opus', durationMs: 10_000, source: 'recorded' }],
    gapMs: 1000,
  })
/** The note recorded on for another 10 s, with the voices of all 20 s told apart anew. */
const appended = (note: VoiceNote, stretches: string, words: string) =>
  withHeard(
    longer(note),
    heardFrom([start('new', 10_000), voices(stretches), piece(10_000, 20_000, words)]),
  )

const MORE = '마@10000-11900 바.@12000-14900 사@15000-17000 아.@17000-19000'

describe('recording on', () => {
  it('brings no half of one result to the half of another', () => {
    const half = heardFrom([start('half'), voices('1@0-10000'), piece(0, 5000, '가@0-4900')])
    const whole = heardFrom([
      start('whole'),
      voices('1@0-10000'),
      piece(0, 10_000, '나@0-4900 다@5000-9900'),
    ])
    const note = withHeard(recording(10_000), half)
    expect(withHeard(note, whole)).toBe(note)
  })

  it('goes on after its own first turn was joined to an old one and split off again', () => {
    const records = [
      start('new', 10_000),
      voices('1@0-4900 2@5000-20000'),
      piece(10_000, 15_000, '마@10000-11900'),
    ]
    const half = withHeard(longer(first), heardFrom(records))
    const own = half.transcript.turns.at(-1)!
    const joined = joinWithPrevious(half, own.id)
    const apart = splitTurn(joined, joined.transcript.turns.at(-1)!.id, '다 라.'.length)
    expect(apart.transcript.turns.some(({ id }) => id.startsWith('new-'))).toBe(false)
    const whole = heardFrom([...records, piece(15_000, 20_000, '바.@15000-17000')])
    expect(lines(withHeard(apart, whole)).at(-1)).toContain('바.')
  })

  it('finds the people of the note again under other numbers', () => {
    const note = appended(first, '7@0-4900 3@5000-9900 3@10000-14900 7@15000-19900', MORE)
    expect(lines(note)).toEqual(['A: 가 나.', 'B: 다 라.', 'B: 마 바.', 'A: 사 아.'])
    expect(note.transcript.speakers).toEqual(first.transcript.speakers)
    expect(note.transcript).toMatchObject({ state: 'done', nextMs: 20_000 })
  })

  it('leaves the old text, names, speakers and lanes exactly as they were', () => {
    const named = renameSpeaker(first, A, '김하나')
    const note = appended(named, '7@0-9900 3@10000-19900', MORE)
    expect(note.transcript.turns.slice(0, 2)).toEqual(named.transcript.turns)
    named.transcript.turns.forEach((turn, i) => expect(note.transcript.turns[i]).toBe(turn))
    expect(note.transcript.speakers.slice(0, 2)).toEqual(named.transcript.speakers)
    expect(note.transcript.lanes.slice(0, 2)).toEqual(named.transcript.lanes)
  })

  it('makes a voice that nobody matches somebody new', () => {
    const note = appended(first, '1@0-4900 2@5000-9900 3@10000-14900 1@15000-19900', MORE)
    expect(lines(note).slice(2)).toEqual(['C: 마 바.', 'A: 사 아.'])
    expect(note.transcript.speakers[2]).toEqual({ id: 'new-s3', name: null })
  })

  it('follows what the person corrected: a merge, and a turn given to somebody new', () => {
    const stretches = '1@0-4900 2@5000-9900 1@10000-14900 2@15000-19900'
    const merged = appended(mergeSpeakers(first, B, A), stretches, MORE)
    // Two voices, one person.
    expect(new Set(merged.transcript.turns.map((turn) => turn.speaker))).toEqual(new Set([A]))
    expect(merged.transcript.speakers).toHaveLength(1)

    const given = setTurnToNewSpeaker(first, turnWith(first, '다').id, 'guest')
    expect(turnWith(appended(given, stretches, MORE), '사').speaker).toBe('guest')
  })

  it('gives one voice that covers two old people to the one it shares more with', () => {
    const note = appended(first, '1@0-9900 1@10000-14900 2@15000-19900', MORE)
    expect(lines(note)).toEqual(['A: 가 나.', 'B: 다 라.', 'A: 마 바.', 'C: 사 아.'])
  })

  it('does not take a sliver of old text for the person', () => {
    const before = withHeard(
      recording(10_000),
      heardFrom([
        start('old'),
        voices('1@0-4900 2@5000-9900'),
        piece(0, 10_000, '가.@0-4900 나@5000-9200 다.@9300-9900'),
      ]),
    )
    // The second run hears the end of B's last sentence as the voice that comes after it.
    const note = appended(before, '1@0-4900 2@5000-9250 3@9250-9900 3@10000-19900', MORE)
    expect(lines(note).slice(1)).toEqual(['B: 나 다.', 'C: 마 바. 사 아.'])
    // All a person ever said may be short, and is enough.
    const yes = withHeard(
      recording(10_000),
      heardFrom([
        start('old'),
        voices('1@0-8000 2@9000-9400'),
        piece(0, 10_000, '가.@0-8000 네.@9000-9400'),
      ]),
    )
    expect(lines(appended(yes, '1@0-8000 2@9000-9400 2@10000-19900', MORE))).toEqual([
      'A: 가.',
      'B: 네.',
      'B: 마 바. 사 아.',
    ])
  })

  it('does not take a voice that only murmured under somebody for that person', () => {
    const note = appended(first, '1@0-4900 4@1000-2500 2@5000-9900 4@10000-19900', MORE)
    expect(turnWith(note, '마').speaker).toBe('new-s4')
  })

  it('gives the same note when the new part comes in pieces', () => {
    const records = [
      start('new', 10_000),
      voices('1@0-4900 2@5000-9300 3@9300-9900 1@10000-11900 3@12000-19900'),
      piece(10_000, 13_000, '마@10000-11900 바@12000-12900'),
      piece(13_000, 20_000, '사@13000-15000 아@15000-19000'),
    ]
    let note = longer(first)
    for (let count = 2; count <= records.length; count++) {
      note = withHeard(note, heardFrom(records.slice(0, count)))
    }
    expect(note).toEqual(withHeard(longer(first), heardFrom(records)))
    expect(lines(note).slice(2)).toEqual(['A: 마', 'C: 바 사 아'])
  })

  it('finds everybody in a real conversation of which half was known before', () => {
    const { voices: whole, voicesOfFirst39100, pieces, spoken } = conversations['z4-1-pieces']!
    const FIRST = 39_100
    const parts = pieces.flatMap(({ words }) => spans(words))
    const line = (from: number, to: number) =>
      parts
        .filter(({ startMs }) => startMs >= from && startMs < to)
        .map(({ what, startMs, endMs }) => `${what}@${startMs}-${endMs}`)
        .join(' ')
    const before = withHeard(
      recording(FIRST),
      heardFrom([start('old'), voices(voicesOfFirst39100!), piece(0, FIRST, line(0, FIRST))]),
    )
    const added = appendSound(before, {
      segments: [{ file: 'audio/0002.opus', durationMs: 79_498 - FIRST, source: 'recorded' }],
      gapMs: 0,
    })
    // The same voices under other numbers, as a second run may give them.
    const renumbered = whole.replace(/(\d)@/g, (_, voice) => `${(Number(voice) * 3) % 5}@`)
    const note = withHeard(
      added,
      heardFrom([
        start('new', FIRST),
        voices(renumbered),
        piece(FIRST, 79_498, line(FIRST, 79_498)),
      ]),
    )
    expect(note.transcript.speakers).toEqual(before.transcript.speakers)
    const person = new Map<string, string>()
    for (const turn of note.transcript.turns) {
      const at = (turn.startMs + turn.endMs) / 2
      const truth = spans(spoken).find(({ startMs, endMs }) => startMs <= at && at <= endMs)!.what
      expect(person.get(turn.speaker) ?? truth).toBe(truth)
      person.set(turn.speaker, truth)
    }
    expect(person.size).toBe(4)
  })
})

describe('transcribing again', () => {
  const redo: HeardRecord[] = [
    start('redo'),
    voices('5@0-4900 6@5000-7000 8@7000-9900'),
    piece(0, 10_000, '새@0-2000 글.@2000-4900 둘@5000-7000 셋@7000-9900'),
  ]

  it('replaces all text and lanes, and is one step to undo', () => {
    const history = new NoteHistory(first)
    expect(history.edit(withRedo(history.note, heardFrom(redo)))).toBe(true)
    // Voices 6 and 8 both spoke where B did.
    expect(lines(history.note)).toEqual(['A: 새 글.', 'B: 둘 셋'])
    expect(history.note.transcript).toMatchObject({ state: 'done', nextMs: 10_000 })
    expect(history.note.transcript.turns.every((turn) => turn.id.startsWith('redo-'))).toBe(true)
    history.undo()
    expect(history.note).toEqual(first)
  })

  it('keeps the names and merges of the person', () => {
    const named = addSpeaker(renameSpeaker(first, B, '박 과장'), 'late', '늦은 사람')
    const note = withRedo(addSpeaker(named, 'nobody'), heardFrom(redo))
    expect(note.transcript.speakers).toEqual([
      { id: A, name: null },
      { id: B, name: '박 과장' },
      { id: 'late', name: '늦은 사람' },
    ])
    const merged = withRedo(mergeSpeakers(first, B, A), heardFrom(redo))
    expect(merged.transcript.speakers).toEqual([{ id: A, name: null }])
  })

  it('keeps a speaker whom one voice also spoke for, asks about them, and adds a new voice', () => {
    const records = [
      start('redo'),
      voices('1@0-4900 2@4900-5600 1@5600-9900'),
      piece(0, 10_000, '새@0-4900 글@4900-5600 셋@5700-9900'),
    ]
    const note = withRedo(first, heardFrom(records))
    expect(note.transcript.speakers.map(({ id }) => id)).toEqual([A, B, 'redo-s2'])
    expect(lines(note)).toEqual(['A: 새', 'C: 글', 'B: 셋'])
    expect(alikeGroups(note).map((group) => [...group].sort())).toEqual([[A, B]])
  })

  it('changes nothing before it has heard everything', () => {
    expect(withRedo(first, heardFrom(redo.slice(0, 2)))).toBe(first)
    const half = piece(0, 5000, '새@0-2000')
    expect(withRedo(first, heardFrom([...redo.slice(0, 2), half]))).toBe(first)
    expect(withRedo(recording(0), heardFrom(redo)).transcript.turns).toEqual([])
  })

  it('gives for a real conversation what transcribing it once gave', () => {
    const { durationMs } = conversations['z4-1']!
    const once = withHeard(recording(durationMs), heardFrom(recordsOf('z4-1')))
    const twice = withRedo(once, heardFrom(recordsOf('z4-1', 'redo')))
    expect(lines(twice)).toEqual(lines(once))
    expect(twice.transcript.speakers).toEqual(once.transcript.speakers)
  })
})
