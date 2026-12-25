import { describe, expect, it } from 'vitest'

import {
  absorbHeard,
  addRecord,
  addSpeaker,
  heardLine,
  joinWithPrevious,
  mergeSpeakers,
  NoteHistory,
  parseHeard,
  renameSpeaker,
  replaceTurnText,
  setTurnSpeaker,
  setTurnToNewSpeaker,
  splitTurn,
  withHeard,
  type Heard,
  type HeardRecord,
  type VoiceNote,
} from '../src/index'
import {
  allWords,
  growing,
  heardFrom,
  lines,
  piece,
  recording,
  recordsOf,
  start,
  turnWith,
  voices,
} from './heard-helpers'

const RECORDS: HeardRecord[] = [
  start('run'),
  voices('1@0-2900 2@3000-5900 1@6000-8900 2@9000-12000'),
  piece(0, 5000, '첫@0-900 말입니다.@1000-2900 둘째@3000-3900 말이@4000-4900'),
  piece(5000, 8000, '이어지고@5000-5900 다시@6000-6900 첫@7000-7900'),
  piece(8000, 12_000, '사람이@8000-8900 둘째가@9000-9900 끝냅니다.@10000-11900'),
]
const LENGTH = 12_000
const HALF = RECORDS.slice(0, 3)

const open = (records: readonly HeardRecord[] = HALF) => {
  const heard = heardFrom(records)
  return new NoteHistory(withHeard(recording(LENGTH), heard))
}
/** Goes on with the rest of the sound, a piece at a time, as the engine does. */
const finish = (history: NoteHistory) => {
  for (let count = 4; count <= RECORDS.length; count++) {
    absorbHeard(history, heardFrom(RECORDS.slice(0, count)))
  }
  return history.note
}
const edited = (change: (note: VoiceNote) => VoiceNote) => {
  const history = open()
  history.edit(change(history.note))
  return finish(history)
}

describe('what a person changed while the engine goes on', () => {
  it('starts from this', () => {
    expect(lines(open().note)).toEqual(['A: 첫 말입니다.', 'B: 둘째 말이'])
    expect(lines(finish(open()))).toEqual([
      'A: 첫 말입니다.',
      'B: 둘째 말이 이어지고',
      'A: 다시 첫 사람이',
      'B: 둘째가 끝냅니다.',
    ])
  })

  it('keeps corrected text, and puts what follows in a turn of its own', () => {
    const note = edited((n) => replaceTurnText(n, turnWith(n, '둘째').id, '두 번째 말이'))
    expect(lines(note)).toEqual([
      'A: 첫 말입니다.',
      'B: 두 번째 말이',
      'B: 이어지고',
      'A: 다시 첫 사람이',
      'B: 둘째가 끝냅니다.',
    ])
  })

  it('does not bring back the text of an emptied turn', () => {
    const note = edited((n) => replaceTurnText(n, turnWith(n, '둘째').id, ''))
    expect(lines(note).slice(0, 3)).toEqual(['A: 첫 말입니다.', 'B: ', 'B: 이어지고'])
    expect(allWords(note).filter((word) => word === '말이')).toEqual([])
  })

  it('keeps a split and a join', () => {
    const split = edited((n) => splitTurn(n, turnWith(n, '둘째').id, 2))
    expect(lines(split).slice(0, 4)).toEqual([
      'A: 첫 말입니다.',
      'B: 둘째',
      'B: 말이',
      'B: 이어지고',
    ])
    const joined = edited((n) => {
      const { id, speaker } = turnWith(n, '첫')
      const same = setTurnSpeaker(n, turnWith(n, '둘째').id, speaker)
      expect(id).not.toBe(turnWith(n, '둘째').id)
      return joinWithPrevious(same, turnWith(n, '둘째').id)
    })
    expect(lines(joined).slice(0, 2)).toEqual(['A: 첫 말입니다. 둘째 말이', 'B: 이어지고'])
  })

  it('gives only that turn to somebody else', () => {
    const note = edited((n) => setTurnToNewSpeaker(n, turnWith(n, '둘째').id, 'new'))
    expect(lines(note)).toEqual([
      'A: 첫 말입니다.',
      'C: 둘째 말이',
      'B: 이어지고',
      'A: 다시 첫 사람이',
      'B: 둘째가 끝냅니다.',
    ])
  })

  it('keeps names, and speakers a person added', () => {
    const note = edited((n) =>
      addSpeaker(renameSpeaker(n, turnWith(n, '둘째').speaker, '박 과장'), 'mine', '손님'),
    )
    expect(note.transcript.speakers).toEqual([
      { id: 'run-s1', name: null },
      { id: 'run-s2', name: '박 과장' },
      { id: 'mine', name: '손님' },
    ])
    expect(turnWith(note, '끝냅니다.').speaker).toBe('run-s2')
  })

  it('gives a merged speaker’s new words to whom it was merged into', () => {
    const note = edited((n) =>
      mergeSpeakers(n, turnWith(n, '둘째').speaker, turnWith(n, '첫').speaker),
    )
    expect(note.transcript.speakers).toHaveLength(1)
    // The merge did not touch the text, so the last turn still grows, with the words of the
    // same voice alone: the merge may be undone.
    expect(lines(note)).toEqual([
      'A: 첫 말입니다.',
      'A: 둘째 말이 이어지고',
      'A: 다시 첫 사람이',
      'A: 둘째가 끝냅니다.',
    ])
    expect(note.transcript.lanes.every(({ speaker }) => speaker === 'run-s1')).toBe(true)
  })

  it('follows the merge, not the turns that were given away by hand before it', () => {
    const records = [
      ...HALF.slice(0, 1),
      voices('1@0-900 2@1000-8900 3@9000-9900 2@10000-12000'),
      piece(0, 10_000, '가.@0-900 긴@1000-4900 말.@5000-6900 또.@9000-9900'),
      piece(10_000, LENGTH, '나중@10000-11000'),
    ]
    const history = open(records.slice(0, 3))
    const split = splitTurn(history.note, turnWith(history.note, '긴').id, 1, 'rest')
    history.edit(setTurnToNewSpeaker(split, turnWith(split, '긴').id, 'other'))
    history.undo()
    history.edit(mergeSpeakers(history.note, 'run-s2', 'run-s1'))
    absorbHeard(history, heardFrom(records))
    expect(turnWith(history.note, '나중').speaker).toBe('run-s1')

    const again = open(records.slice(0, 3))
    again.edit(setTurnToNewSpeaker(again.note, turnWith(again.note, '긴').id, 'other'))
    absorbHeard(again, heardFrom(records))
    expect(turnWith(again.note, '나중').speaker).toBe('run-s2')
  })

  it('lets an edit be undone without taking the new text away', () => {
    const history = open()
    history.edit(replaceTurnText(history.note, turnWith(history.note, '둘째').id, '고침'))
    const whole = finish(history)
    history.undo()
    expect(lines(history.note)).toEqual([
      'A: 첫 말입니다.',
      'B: 둘째 말이',
      ...lines(whole).slice(2),
    ])
  })

  it('loses no new text when an undone edit is done again', () => {
    const history = open()
    history.edit(replaceTurnText(history.note, turnWith(history.note, '둘째').id, '고침'))
    history.undo()
    const words = allWords(finish(history))
    expect(words).toHaveLength(10)
    history.redo()
    expect(allWords(history.note)).toEqual(['첫', '말입니다.', '고침', ...words.slice(4)])
  })

  describe('undoing a merge after more was heard', () => {
    const lanesOf = ({ transcript }: VoiceNote) =>
      transcript.lanes.map(({ speaker, startMs, endMs }) => `${speaker} ${startMs}-${endMs}`)

    it('gives every word and every lane back to the voice that spoke', () => {
      const history = open()
      history.edit(mergeSpeakers(history.note, 'run-s2', 'run-s1'))
      const merged = finish(history)
      history.undo()
      const plain = finish(open())
      expect(lines(history.note)).toEqual(lines(plain))
      expect(history.note.transcript.speakers).toEqual(plain.transcript.speakers)
      expect(lanesOf(history.note)).toEqual(lanesOf(plain))
      history.redo()
      expect(history.note).toEqual(merged)
      history.undo()
      expect(lines(history.note)).toEqual(lines(plain))
    })

    it('does so as well when the merged person is one of an older text', () => {
      const first = [
        start('old'),
        voices('1@0-3000 2@3000-6000'),
        piece(0, 6000, '하나.@0-2900 둘.@3000-5900'),
      ]
      const longer = { ...withHeard(recording(6000), heardFrom(first)) }
      const { manifest } = recording(LENGTH)
      const more = [
        start('new', 6000),
        voices('1@0-3000 2@3000-6000 1@6000-8000 2@8000-10000 1@10000-12000'),
        piece(6000, 8000, '셋.@6000-7900'),
        piece(8000, LENGTH, '넷.@8000-9900 다섯.@10000-11900'),
      ]
      const history = new NoteHistory({ ...longer, manifest })
      history.edit(renameSpeaker(history.note, 'old-s2', '이두리'))
      absorbHeard(history, heardFrom(more.slice(0, 3)))
      history.edit(mergeSpeakers(history.note, 'old-s2', 'old-s1'))
      absorbHeard(history, heardFrom(more))
      expect(new Set(history.note.transcript.turns.map((turn) => turn.speaker)).size).toBe(1)
      history.undo()
      expect(lines(history.note)).toEqual(['A: 하나.', 'B: 둘.', 'A: 셋.', 'B: 넷.', 'A: 다섯.'])
      expect(lanesOf(history.note).slice(-2)).toEqual(['old-s2 8000-10000', 'old-s1 10000-12000'])
    })

    it('goes back one merge at a time', () => {
      const records = [
        start('run'),
        voices('1@0-2000 2@2000-4000 3@4000-8000 2@8000-10000 1@10000-12000'),
        piece(0, 6000, '하나.@0-1900 둘.@2000-3900 셋.@4000-5900'),
        piece(6000, LENGTH, '셋이.@6000-7900 둘이.@8000-9900 하나가.@10000-11900'),
      ]
      const history = open(records.slice(0, 3))
      history.edit(mergeSpeakers(history.note, 'run-s3', 'run-s2'))
      history.edit(mergeSpeakers(history.note, 'run-s2', 'run-s1'))
      absorbHeard(history, heardFrom(records))
      const speakers = () => history.note.transcript.turns.map(({ speaker }) => speaker.at(-1))
      // The third voice's paragraph has grown with its own words and no others.
      expect(speakers().join('')).toBe('11111')
      history.undo()
      expect(speakers().join('')).toBe('12221')
      history.undo()
      expect(speakers().join('')).toBe('12321')
      expect(lines(history.note)[2]).toBe('C: 셋. 셋이.')
    })

    it('finds two people again who were heard over exactly the same time', () => {
      const records = [
        start('run'),
        voices('1@0-1900 2@2000-3900 1@4000-6000 2@4000-6000'),
        piece(0, 4000, '하나.@0-1900 둘.@2000-3900'),
        piece(4000, 6000, '함께@4000-5900'),
      ]
      const history = new NoteHistory(withHeard(recording(6000), heardFrom(records.slice(0, 3))))
      history.edit(mergeSpeakers(history.note, 'run-s2', 'run-s1'))
      absorbHeard(history, heardFrom(records))
      expect(lanesOf(history.note).slice(2)).toEqual(['run-s1 4000-6000'])
      history.undo()
      expect(lanesOf(history.note)).toEqual([
        'run-s1 0-1900',
        'run-s2 2000-3900',
        'run-s1 4000-6000',
        'run-s2 4000-6000',
      ])
    })
  })

  it('is no step of the person’s', () => {
    const history = open()
    finish(history)
    expect([history.canUndo, history.dirty]).toEqual([false, false])
  })
})

describe('closing the note (4.5)', () => {
  const saved = withHeard(recording(LENGTH), heardFrom(HALF))
  const history = new NoteHistory(saved)
  history.edit(replaceTurnText(history.note, turnWith(history.note, '둘째').id, '두 번째 말이'))
  absorbHeard(history, heardFrom(RECORDS.slice(0, 4)))
  history.edit(renameSpeaker(history.note, 'run-s1', '김하나'))
  const heard = heardFrom(RECORDS.slice(0, 4))

  it('[save] keeps what the person changed and what the engine heard', () => {
    const note = withHeard(history.note, heard)
    expect(note).toBe(history.note)
    expect(lines(note)).toEqual(['A: 첫 말입니다.', 'B: 두 번째 말이', 'B: 이어지고', 'A: 다시 첫'])
    expect(note.transcript.speakers[0]!.name).toBe('김하나')
  })

  it('[do not save] keeps the last saved text and what the engine heard since', () => {
    const note = withHeard(saved, heard)
    expect(lines(note)).toEqual(['A: 첫 말입니다.', 'B: 둘째 말이 이어지고', 'A: 다시 첫'])
    expect(note.transcript.speakers.every(({ name }) => name === null)).toBe(true)
    expect(note.transcript.nextMs).toBe(8000)
  })

  it('after a crash both the draft and the saved note catch up with the engine', () => {
    // The draft was written a little before the last piece came.
    const draft = new NoteHistory(saved)
    draft.edit(replaceTurnText(saved, turnWith(saved, '둘째').id, '두 번째 말이'))
    const onDisk = parseHeard(RECORDS.slice(0, 4).map(heardLine).join('') + '\n{"kind":"piece"')
    expect(onDisk.heard).toEqual(heard)
    expect(lines(withHeard(draft.note, onDisk.heard!))).toEqual([
      'A: 첫 말입니다.',
      'B: 두 번째 말이',
      'B: 이어지고',
      'A: 다시 첫',
    ])
    expect(withHeard(saved, onDisk.heard!)).toEqual(withHeard(saved, heard))
  })
})

describe('going on later', () => {
  const real = recordsOf('z4-1-pieces')
  const empty = recording(79_498)
  const whole = withHeard(empty, heardFrom(real))

  it('neither repeats nor drops a word when the app died in the middle of a piece', () => {
    const file = real.map(heardLine).join('')
    for (let cut = 0; cut <= file.length; cut += 997) {
      let onDisk = file.slice(0, cut)
      let heard: Heard | null = parseHeard(onDisk).heard
      // What the note file had got by then.
      let note = heard ? withHeard(empty, heard) : empty
      for (const record of real) {
        const next = addRecord(heard, record)
        if (next === heard) continue
        onDisk += heardLine(record)
        heard = next
        note = withHeard(note, heard!)
      }
      expect(note).toEqual(whole)
      expect(parseHeard(onDisk).heard).toEqual(heard)
    }
  })

  it('goes on with a new result where the note has got to, without the old one', () => {
    const half = growing(empty, real.slice(0, 4))[3]!
    const { nextMs } = half.transcript
    const again = [start('two', nextMs), ...recordsOf('z4-1-pieces').slice(1)].filter(
      (record) => record.kind !== 'piece' || record.startMs >= nextMs,
    )
    const note = withHeard(half, heardFrom(again))
    expect(allWords(note)).toEqual(allWords(whole))
    expect(note.transcript.speakers).toEqual(whole.transcript.speakers)
    expect(note.transcript.turns.slice(0, half.transcript.turns.length)).toEqual(
      half.transcript.turns,
    )
  })

  it('takes nothing twice from a result that was cut differently', () => {
    const half = growing(empty, real.slice(0, 4))[3]!
    const words = real.flatMap((record) => (record.kind === 'piece' ? record.words : []))
    const one: HeardRecord = { ...piece(0, 79_498, ''), words, text: '' }
    expect(allWords(withHeard(half, heardFrom([real[0]!, real[1]!, one])))).toEqual(allWords(whole))
  })

  it('adds nothing when text would be missing in between', () => {
    const late = heardFrom([
      start('two', 5000),
      voices('1@0-9000'),
      piece(5000, LENGTH, '끝@6000-7000'),
    ])
    const note = withHeard(recording(LENGTH), heardFrom([start('run')]))
    expect(withHeard(note, late)).toBe(note)
  })
})
