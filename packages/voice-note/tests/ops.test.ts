import { describe, expect, it } from 'vitest'

import {
  addItem,
  addSpeaker,
  appendSound,
  createNote,
  cutAfter,
  editItem,
  joinWithPrevious,
  mergeSpeakers,
  newId,
  NoteHistory,
  nextSoundFile,
  removeItem,
  removeSound,
  renameSpeaker,
  replaceTurnText,
  replaceTurnTexts,
  setTurnSpeaker,
  setTurnToNewSpeaker,
  speakerNumbers,
  splitTurn,
  type Transcript,
  type VoiceNote,
} from '../src/index'
import { NOW, sampleNote, turn } from './helpers'

const texts = (note: VoiceNote) => note.transcript.turns.map((t) => `${t.speaker}: ${t.text}`)
const turnOf = (note: VoiceNote, id: string) => note.transcript.turns.find((t) => t.id === id)!
const lanes = (note: VoiceNote) =>
  note.transcript.lanes.map((lane) => `${lane.speaker} ${lane.startMs}-${lane.endMs}`)

/** Makes the edit, checks that one undo and one redo are exact, and gives the result. */
function once(edit: (note: VoiceNote) => VoiceNote, start = sampleNote()): VoiceNote {
  const untouched = structuredClone(start)
  const history = new NoteHistory(start)
  expect(history.edit(edit(start))).toBe(true)
  const result = history.note
  expect(start).toEqual(untouched)
  const kept = structuredClone(result)
  expect(history.undo()).toBe(true)
  expect(history.note).toEqual(untouched)
  expect(history.canUndo).toBe(false)
  expect(history.redo()).toBe(true)
  expect(history.note).toEqual(kept)
  return result
}

describe('speakers', () => {
  it('names a speaker everywhere, and goes back to the number for an empty name', () => {
    const start = sampleNote()
    const named = once((note) => renameSpeaker(note, 'b', ' 이두리 '), start)
    expect(named.transcript.speakers[1]).toEqual({ id: 'b', name: '이두리' })
    expect(named.transcript.turns).toBe(start.transcript.turns)
    expect(once((note) => renameSpeaker(note, 'a', ' ')).transcript.speakers[0]!.name).toBe(null)
  })

  it('gives one turn to another speaker, with its lane, and marks it as edited', () => {
    const note = once((start) => setTurnSpeaker(start, 't2', 'a'))
    expect(note.transcript.turns.map((t) => [t.speaker, t.edited])).toEqual([
      ['a', false],
      ['a', true],
      ['a', false],
    ])
    expect(lanes(note)).toEqual(['a 0-4800', 'b 4800-5000', 'a 7000-9000'])
  })

  it('makes a new speaker on one turn, past the eight the model knows', () => {
    let note = sampleNote()
    for (let i = 0; i < 10; i++) note = addSpeaker(note)
    const result = once((start) => setTurnToNewSpeaker(start, 't3', 'new'), note)
    expect(result.transcript.speakers).toHaveLength(13)
    expect(result.transcript.speakers[12]).toEqual({ id: 'new', name: null })
    expect(turnOf(result, 't3').speaker).toBe('new')
    expect(turnOf(result, 't1').speaker).toBe('a')
  })

  it('merges two speakers in every turn and lane, without calling the turns edited', () => {
    const note = once((start) => mergeSpeakers(start, 'b', 'a'))
    expect(note.transcript.speakers).toEqual([{ id: 'a', name: '김하나' }])
    expect(note.transcript.turns.every((t) => t.speaker === 'a' && !t.edited)).toBe(true)
    expect(lanes(note)).toEqual(['a 0-5000', 'a 7000-9000'])
  })

  it('keeps the only name when the named speaker is the one merged away', () => {
    const note = once((start) => mergeSpeakers(start, 'a', 'b'))
    expect(note.transcript.speakers).toEqual([{ id: 'b', name: '김하나' }])
  })

  it('never hands out an id again, even after a merge and reopening the file', () => {
    const merged = mergeSpeakers(sampleNote(), 'b', 'a')
    const reopened = JSON.parse(JSON.stringify(merged)) as VoiceNote
    expect(addSpeaker(reopened).transcript.speakers[1]!.id).not.toBe('b')
    expect(new Set(Array.from({ length: 5000 }, () => newId())).size).toBe(5000)
  })

  it('numbers speakers by who spoke first, whether named or not', () => {
    const transcript = {
      ...sampleNote().transcript,
      speakers: ['late', 'silent', 'a', 'heard', 'b'].map((id) => ({ id, name: null })),
      turns: [turn('1', 'b', 0, '네'), turn('2', 'a', 2000, '네'), turn('3', 'b', 3000, '네')],
      lanes: [
        { speaker: 'late', startMs: 9000, endMs: 9500 },
        { speaker: 'heard', startMs: 100, endMs: 200 },
      ],
    } as Transcript
    expect([...speakerNumbers(transcript)]).toEqual([
      ['b', 1],
      ['a', 2],
      ['heard', 3],
      ['late', 4],
      ['silent', 5],
    ])
  })
})

describe('turns', () => {
  it('splits at the caret, words and times with it', () => {
    const note = once((start) => splitTurn(start, 't1', 7, 'x'))
    expect(texts(note)).toEqual([
      'a: 오늘 회의를',
      'a: 시작합니다.',
      'b: 네 좋습니다.',
      'a: 다음 안건입니다.',
    ])
    const [head, tail] = note.transcript.turns
    expect(head).toMatchObject({ id: 't1', startMs: 0, endMs: 1800, edited: true })
    expect(tail).toMatchObject({ id: 'x', startMs: 2000, endMs: 2800, edited: true })
    expect(head!.words.map((w) => w.text)).toEqual(['오늘', '회의를'])
    expect(tail!.words.map((w) => w.text)).toEqual(['시작합니다.'])
  })

  it('splits the word the caret is in by its length', () => {
    const note = once((start) => splitTurn(start, 't1', 5, 'x'))
    expect(texts(note).slice(0, 2)).toEqual(['a: 오늘 회의', 'a: 를 시작합니다.'])
    expect(turnOf(note, 't1').words[1]).toEqual({ text: '회의', startMs: 1000, endMs: 1533 })
    expect(turnOf(note, 'x').words[0]).toEqual({ text: '를', startMs: 1533, endMs: 1800 })
    expect(turnOf(note, 'x').startMs).toBe(1533)
  })

  it('does nothing where one side would be empty, and does not cut a character', () => {
    const note = sampleNote()
    for (const offset of [0, 13, 99, -1]) expect(splitTurn(note, 't1', offset)).toBe(note)
    const smile = replaceTurnText(note, 't1', '가😀나')
    const split = splitTurn(smile, 't1', 2, 'x')
    expect(texts(split).slice(0, 2)).toEqual(['a: 가', 'a: 😀나'])
  })

  it('splits a turn that has no word times', () => {
    const bare = { ...turn('t1', 'a', 1000, '가나 다라'), words: [], endMs: 3000 }
    const start = sampleNote()
    const note = { ...start, transcript: { ...start.transcript, turns: [bare] } }
    const { turns } = splitTurn(note, 't1', 3, 'x').transcript
    expect(turns.map((t) => [t.text, t.startMs, t.endMs])).toEqual([
      ['가나', 1000, 2200],
      ['다라', 2200, 3000],
    ])
  })

  it('joins with the turn before it, only for the same speaker', () => {
    const start = sampleNote()
    expect(joinWithPrevious(start, 't1')).toBe(start)
    expect(joinWithPrevious(start, 't2')).toBe(start)
    const note = once((n) => joinWithPrevious(n, 't2'), setTurnSpeaker(start, 't2', 'a'))
    expect(texts(note)).toEqual(['a: 오늘 회의를 시작합니다. 네 좋습니다.', 'a: 다음 안건입니다.'])
    expect(turnOf(note, 't1')).toMatchObject({ startMs: 0, endMs: 4800, edited: true })
    expect(turnOf(note, 't1').words).toHaveLength(5)
  })

  it('brings a split turn back when its halves are joined', () => {
    const start = sampleNote()
    const back = joinWithPrevious(splitTurn(start, 't1', 7, 'x'), 'x')
    expect({ ...turnOf(back, 't1'), edited: false }).toEqual(turnOf(start, 't1'))
  })

  it('joins text of scripts without spaces as it is', () => {
    const start = sampleNote()
    const turns = [
      turn('1', 'a', 0, '今日は'),
      turn('2', 'a', 2000, '晴れ'),
      turn('3', 'a', 4000, 'ok'),
    ]
    const note = { ...start, transcript: { ...start.transcript, turns } }
    expect(joinWithPrevious(note, '2').transcript.turns[0]!.text).toBe('今日は晴れ')
    expect(joinWithPrevious(note, '3').transcript.turns[1]!.text).toBe('晴れ ok')
  })

  it('changes text and keeps the word times', () => {
    const note = once((start) => replaceTurnText(start, 't1', '오늘 모임을 시작합니다.'))
    expect(turnOf(note, 't1')).toMatchObject({ edited: true, startMs: 0, endMs: 2800 })
    expect(turnOf(note, 't1').words[1]).toEqual({ text: '모임을', startMs: 1000, endMs: 1800 })
  })

  it('replaces in many turns as one step and leaves the others alone', () => {
    const start = sampleNote()
    const replacements = new Map([
      ['t1', '가'],
      ['t2', '네 좋습니다.'],
      ['t3', '나'],
    ])
    const note = once((n) => replaceTurnTexts(n, replacements), start)
    expect(note.transcript.turns.map((t) => t.edited)).toEqual([true, false, true])
    expect(note.transcript.turns[1]).toBe(start.transcript.turns[1])
  })
})

describe('marks and memos', () => {
  it('adds in time order, edits and removes', () => {
    const note = once((n) => addItem(n, { kind: 'memo', atMs: 3000.4, text: '확인' }, 'm3'))
    expect(note.notes.items.map((item) => [item.id, item.atMs])).toEqual([
      ['m1', 1500],
      ['m3', 3000],
      ['m2', 6500],
    ])
    expect(once((n) => editItem(n, 'm3', '다시'), note).notes.items[1]!.text).toBe('다시')
    expect(once((n) => removeItem(n, 'm3'), note).notes).toEqual(sampleNote().notes)
  })
})

describe('sound', () => {
  it('cuts the sound list, text, lanes, marks, memos and gaps after a time', () => {
    const start = sampleNote()
    const atCut = { id: 'm3', kind: 'mark' as const, atMs: 4000, text: '' }
    const note = once((n) => cutAfter(n, 4000), addItem(start, atCut, 'm3'))
    expect(note.manifest).toMatchObject({ durationMs: 4000 })
    expect(note.manifest.audio).toEqual([{ ...start.manifest.audio[0], durationMs: 4000 }])
    expect(texts(note)).toEqual(['a: 오늘 회의를 시작합니다.', 'b: 네'])
    expect(turnOf(note, 't2')).toMatchObject({ endMs: 4000, words: [{ text: '네' }] })
    expect(lanes(note)).toEqual(['a 0-3000', 'b 3000-4000'])
    expect(note.transcript).toMatchObject({ state: 'done', nextMs: 4000 })
    expect(note.notes.items.map((item) => item.id)).toEqual(['m1', 'm3'])
    expect(note.notes.gaps).toEqual([])
  })

  it('cuts a word that is being said at that time, and keeps it', () => {
    const { turns } = cutAfter(sampleNote(), 4500).transcript
    expect(turns[1]!.text).toBe('네 좋습니다.')
    expect(turns[1]!.words[1]).toEqual({ text: '좋습니다.', startMs: 4000, endMs: 4500 })
  })

  it('drops the gap at the cut itself, whole segments after it, and people who only spoke later', () => {
    const start = sampleNote()
    const note = cutAfter(addSpeaker(start, 'added', '박세찌'), 3000)
    expect(note.transcript.speakers.map((s) => s.id)).toEqual(['a', 'added'])
    const atBreak = cutAfter(start, 6000)
    expect(atBreak.manifest.audio).toEqual([start.manifest.audio[0]])
    expect(atBreak.notes.gaps).toEqual([])
    expect(cutAfter(start, 10_000)).toBe(start)
  })

  it('appends sound after the end with its gap, and the text goes on from there', () => {
    const note = once((n) =>
      appendSound(n, {
        segments: [
          { file: 'audio/0003.opus', durationMs: 2000, source: 'recorded' },
          { file: 'audio/0004.opus', durationMs: 500, source: 'recorded' },
        ],
        gapMs: 86_400_000,
        items: [{ id: 'm9', kind: 'mark', atMs: 10_100, text: '' }],
        gaps: [{ atMs: 12_000, lengthMs: 5, reason: 'pause' }],
      }),
    )
    expect(note.manifest.durationMs).toBe(12_500)
    expect(note.manifest.audio.map((s) => s.startMs)).toEqual([0, 6000, 10_000, 12_000])
    expect(note.notes.gaps.slice(1)).toEqual([
      { atMs: 10_000, lengthMs: 86_400_000, reason: 'append' },
      { atMs: 12_000, lengthMs: 5, reason: 'pause' },
    ])
    expect(note.transcript).toMatchObject({ state: 'partial', nextMs: 10_000 })
    expect(cutAfter(note, 10_000).notes.gaps).toEqual(sampleNote().notes.gaps)
    expect(cutAfter(note, 10_000).transcript.state).toBe('done')
  })

  it('names the next sound after every one that is there', () => {
    expect(nextSoundFile(sampleNote(), 'opus')).toBe('audio/0003.opus')
    expect(nextSoundFile(sampleNote(), 'm4a', ['audio/0041.opus', 'x/0099.opus'])).toBe(
      'audio/0042.m4a',
    )
  })

  it('removes the sound only from a finished text, and then it cannot be continued', () => {
    const start = sampleNote()
    const bare = createNote({ createdAt: NOW.toISOString(), segments: [] })
    expect(() => removeSound(bare)).toThrow(expect.objectContaining({ code: 'not-transcribed' }))
    const note = removeSound(start)
    expect(note.manifest).toEqual({ ...start.manifest, audio: [], soundRemoved: true })
    expect(note.transcript).toBe(start.transcript)
    expect(() => appendSound(note, { segments: [], gapMs: 0 })).toThrow(
      expect.objectContaining({ code: 'sound-removed' }),
    )
  })
})

describe('edits that change nothing', () => {
  it('give the same note back, so that no step is made', () => {
    const note = sampleNote()
    const history = new NoteHistory(note)
    for (const same of [
      renameSpeaker(note, 'a', '김하나'),
      renameSpeaker(note, 'nobody', 'x'),
      setTurnSpeaker(note, 't1', 'a'),
      setTurnSpeaker(note, 't1', 'nobody'),
      setTurnToNewSpeaker(note, 'nothing'),
      mergeSpeakers(note, 'a', 'a'),
      mergeSpeakers(note, 'nobody', 'a'),
      replaceTurnText(note, 't1', '오늘 회의를 시작합니다.'),
      editItem(note, 'm2', '표지 사진은 새로'),
      removeItem(note, 'nothing'),
    ]) {
      expect(history.edit(same)).toBe(false)
    }
    expect(history.canUndo).toBe(false)
  })
})
