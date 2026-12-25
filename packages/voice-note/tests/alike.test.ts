import { describe, expect, it } from 'vitest'

import {
  absorbHeard,
  addRecord,
  alikeGroups,
  appendSound,
  clearestMoment,
  cutAfter,
  dismissAlike,
  heardLine,
  joinAlike,
  mergeAll,
  mergeSpeakers,
  noteTextForAi,
  NoteHistory,
  noteToMarkdown,
  noteToSrt,
  openNote,
  parseHeard,
  renameSpeaker,
  withHeard,
  withRedo,
  writeNote,
  type HeardRecord,
  type VoiceNote,
} from '../src/index'
import { LABELS } from './export-note'
import { heardFrom, lines, piece, recording, start, voices } from './heard-helpers'
import { noteZip, sink, source, transcript, turn } from './helpers'

/** Four voices; 1 speaks most, then 2, 3 and 4. */
const SPOKEN: HeardRecord[] = [
  start('run'),
  voices('1@0-4000 2@4000-7000 3@7000-9000 4@9000-10000'),
  piece(0, 10_000, '하나.@0-3900 둘.@4000-6900 셋.@7000-8900 넷.@9000-9900'),
]
const alike = (...groups: number[][]): HeardRecord => ({ kind: 'alike', groups })
const [A, B, C, D] = ['run-s1', 'run-s2', 'run-s3', 'run-s4'] as const

const plain = withHeard(recording(10_000), heardFrom(SPOKEN))
const suggested = (...groups: number[][]): VoiceNote =>
  withHeard(plain, heardFrom([...SPOKEN, alike(...groups)]))

describe('the record', () => {
  it('is taken once, after the voices, with what it says about voices there are', () => {
    const heard = heardFrom(SPOKEN)
    expect(heard.alike).toBeNull()
    const more = addRecord(heard, alike([1, 3, 3, 9], [2, 8], [4]))!
    expect(more.alike).toEqual([[1, 3]])
    expect(addRecord(more, alike([1, 2]))).toBe(more)
    const begun = heardFrom(SPOKEN.slice(0, 1))
    expect(addRecord(begun, alike([1, 2]))).toBe(begun)
    expect(addRecord(heard, { kind: 'alike', groups: 'all' })).toBe(heard)
  })

  it('reads back from the file, also when words follow it', () => {
    const records = [SPOKEN[0]!, SPOKEN[1]!, alike([1, 3]), SPOKEN[2]!]
    const file = records.map(heardLine).join('')
    expect(parseHeard(file)).toEqual({ heard: heardFrom(records), damaged: false })
    const { transcript: text } = withHeard(recording(10_000), heardFrom(records))
    expect(text).toEqual(suggested([1, 3]).transcript)
  })
})

describe('the suggestion in a note', () => {
  it('names the speakers the voices have become, and changes nothing else', () => {
    const note = suggested([1, 3], [2, 4])
    expect(alikeGroups(note)).toEqual([
      [A, C],
      [B, D],
    ])
    const { alike: _groups, alikeRuns: _runs, ...rest } = note.transcript
    expect({ ...note, transcript: rest }).toEqual(plain)
    expect(suggested()).toBe(plain)
  })

  it('waits until the text is complete', () => {
    const half = [SPOKEN[0]!, SPOKEN[1]!, alike([1, 3]), piece(0, 4000, '하나.@0-3900')]
    expect(withHeard(recording(10_000), heardFrom(half)).transcript).not.toHaveProperty('alike')
  })

  it('is no step of the person, and older steps can still be undone', () => {
    const history = new NoteHistory(plain)
    history.edit(renameSpeaker(history.note, B, '박 과장'))
    absorbHeard(history, heardFrom([...SPOKEN, alike([1, 3])]))
    expect(alikeGroups(history.note)).toEqual([[A, C]])
    history.undo()
    expect(history.note).toEqual(suggested([1, 3]))
    expect(history.dirty).toBe(false)
  })

  it('leaves out who was merged or told apart before it came', () => {
    const heard = heardFrom([...SPOKEN, alike([1, 3, 4])])
    expect(alikeGroups(withHeard(mergeSpeakers(plain, C, A), heard))).toEqual([[A, D]])
    const both = mergeSpeakers(mergeSpeakers(plain, C, A), D, A)
    expect(withHeard(both, heard).transcript).not.toHaveProperty('alike')
    const named = renameSpeaker(renameSpeaker(plain, A, '김하나'), C, '이두리')
    expect(withHeard(named, heard).transcript).not.toHaveProperty('alike')
    const one = renameSpeaker(renameSpeaker(plain, A, '김하나'), C, '김하나')
    expect(alikeGroups(withHeard(one, heard))).toEqual([[A, C, D]])
  })

  it('does not ask while two of them have different names', () => {
    const note = renameSpeaker(renameSpeaker(suggested([1, 3]), A, '김하나'), C, '김')
    expect(alikeGroups(note)).toEqual([])
    expect(alikeGroups(renameSpeaker(note, C, '김하나'))).toEqual([[A, C]])
  })

  it('does not come back once it was answered', () => {
    const heard = heardFrom([...SPOKEN, alike([1, 3], [2, 4])])
    const answered = dismissAlike(joinAlike(withHeard(plain, heard), [A, C]), [B, D])
    expect(answered.transcript).not.toHaveProperty('alike')
    expect(withHeard(answered, heard)).toBe(answered)
  })

  it('is found for a note that was recorded on, among the people of the old text', () => {
    const longer = appendSound(suggested([2, 4]), {
      segments: [{ file: 'audio/0002.opus', durationMs: 10_000, source: 'recorded' }],
      gapMs: 1000,
    })
    const more = heardFrom([
      start('new', 10_000),
      voices('7@0-4000 5@4000-7000 6@7000-9000 3@9000-10000 8@10000-20000'),
      piece(10_000, 20_000, '다섯.@10000-19900'),
      alike([8, 7]),
    ])
    const note = withHeard(longer, more)
    // The older question still waits: the new one is about others.
    expect(alikeGroups(note)).toEqual([
      ['new-s8', A],
      [B, D],
    ])
    expect(withHeard(dismissAlike(note, [A, 'new-s8']), more).transcript.alike).toEqual([[B, D]])
  })

  it('is made anew when the text is', () => {
    const redo = heardFrom([
      start('redo'),
      voices('5@0-4000 6@4000-7000 7@7000-9000 8@9000-10000'),
      alike([5, 8]),
      piece(0, 10_000, '새.@0-3900 글.@4000-6900 셋.@7000-8900 넷.@9000-9900'),
    ])
    const history = new NoteHistory(suggested([1, 3]))
    history.edit(withRedo(history.note, redo))
    expect(alikeGroups(history.note)).toEqual([[A, D]])
    // What the first result said is not put onto the second text.
    expect(withHeard(history.note, heardFrom([...SPOKEN, alike([1, 3])]))).toBe(history.note)
    history.undo()
    expect(history.note).toEqual(suggested([1, 3]))
    // Who is still the same speaker was told apart for good.
    const told = withRedo(dismissAlike(suggested([1, 4]), [A, D]), redo).transcript
    expect(told.notAlike).toEqual([[A, D]])
    expect(told).not.toHaveProperty('alike')
  })
})

describe('two people of the old text that a new result hears as one voice', () => {
  // The new result hears the first and the third person as one voice.
  const redo = heardFrom([
    start('redo'),
    voices('5@0-4000 6@4000-7000 5@7000-9000 8@9000-10000'),
    piece(0, 10_000, '하나.@0-3900 둘.@4000-6900 셋.@7000-8900 넷.@9000-9900'),
  ])

  it('stay apart when the text is made anew and hears them as one voice', () => {
    const told = dismissAlike(suggested([1, 3]), [A, C])
    const { transcript } = withRedo(told, redo)
    const said = (who: string) => transcript.turns.filter(({ speaker }) => speaker === who)
    expect(said(A).map(({ text }) => text)).toEqual(['하나.'])
    expect(said(C).map(({ text }) => text)).toEqual(['셋.'])
    expect(transcript.lanes.filter(({ speaker }) => speaker === C)).toEqual([
      { speaker: C, startMs: 7000, endMs: 8900 },
    ])
    expect(transcript.lanes.filter(({ speaker }) => speaker === A)).toEqual([
      { speaker: A, startMs: 0, endMs: 4000 },
    ])
    expect(transcript.notAlike).toEqual([[A, C]])
  })

  it('who were not told apart are not made one either, but asked about', () => {
    const note = withRedo(plain, redo)
    expect(lines(note)).toEqual(['A: 하나.', 'B: 둘.', 'C: 셋.', 'D: 넷.'])
    expect(alikeGroups(note).map((group) => [...group].sort())).toEqual([[A, C]])
    // Joined only when the person says so.
    const joined = joinAlike(note, alikeGroups(note)[0]!)
    expect(lines(joined)).toEqual(['A: 하나.', 'B: 둘.', 'A: 셋.', 'C: 넷.'])
  })
})

describe('a new text of the whole sound', () => {
  const redoOf = (line: string, words: string) =>
    heardFrom([start('redo'), voices(line), piece(0, 10_000, words)])

  it('keeps the old division where one voice spans two people, and asks about them', () => {
    const note = withRedo(
      plain,
      redoOf(
        '5@0-1000 6@1000-7000 5@7000-9000 8@9000-10000',
        '하나.@0-900 둘.@1000-6900 셋.@7000-8900 넷.@9000-9900',
      ),
    )
    expect(lines(note)).toEqual(['A: 하나.', 'B: 둘.', 'C: 셋.', 'D: 넷.'])
    expect(alikeGroups(note).map((group) => [...group].sort())).toContainEqual([A, B])
  })

  it('opens whole after a save, though a person of the old text says nothing in it', async () => {
    for (const note of [dismissAlike(suggested([1, 3]), [A, C]), plain]) {
      const said = withRedo(
        note,
        redoOf(
          '5@0-4000 6@4000-7000 9@7000-9000 8@9000-10000',
          '하나.@0-3900 둘.@4000-6900 넷.@9000-9900',
        ),
      )
      const out = sink()
      await writeNote({
        note: said,
        sounds: new Map([['audio/0001.opus', source(new Uint8Array(900))]]),
        sink: out,
      })
      const opened = await openNote(source(out.bytes()))
      expect(opened.issues).toEqual({ manifest: null, transcript: null, notes: null })
      expect(opened.note.transcript.speakers.map(({ id }) => id)).toEqual([A, B, D])
    }
  })
})

describe('the answer', () => {
  /** Makes the edit and checks that one undo and one redo are exact. */
  const once = (note: VoiceNote, edit: (note: VoiceNote) => VoiceNote): VoiceNote => {
    const history = new NoteHistory(note)
    expect(history.edit(edit(note))).toBe(true)
    const result = history.note
    history.undo()
    expect(history.note).toEqual(note)
    expect(history.canUndo).toBe(false)
    history.redo()
    expect(history.note).toEqual(result)
    return result
  }
  const speakers = (note: VoiceNote) => note.transcript.speakers

  it('"the same" makes one speaker of all of them, in one step', () => {
    const note = once(suggested([1, 3, 4], [2, 4]), (n) => joinAlike(n, [A, C, D]))
    expect(lines(note)).toEqual(['A: 하나.', 'B: 둘.', 'A: 셋.', 'A: 넷.'])
    expect(note.transcript.lanes.map(({ speaker }) => speaker)).toEqual([A, B, A])
    // Who was also asked about with somebody else still is, as the one speaker there is now.
    expect(alikeGroups(note)).toEqual([[B, A]])
  })

  it('keeps the name a person gave, or else whoever spoke most, or whom the person picks', () => {
    expect(speakers(mergeAll(plain, [D, C, B]))).toEqual([
      { id: A, name: null },
      { id: B, name: null },
    ])
    const named = renameSpeaker(plain, D, '늦은 사람')
    expect(speakers(mergeAll(named, [B, C, D]))[1]).toEqual({ id: D, name: '늦은 사람' })
    expect(speakers(mergeAll(named, [B, C, D], C))[1]).toEqual({ id: C, name: '늦은 사람' })
    const two = renameSpeaker(named, B, '박 과장')
    expect(speakers(mergeAll(two, [D, C, B]))[1]).toEqual({ id: B, name: '박 과장' })
  })

  it('needs two people the note knows', () => {
    expect(mergeAll(plain, [A, 'nobody'])).toBe(plain)
    expect(mergeAll(plain, [A, A])).toBe(plain)
    expect(mergeAll(plain, [A, B], 'nobody')).toBe(plain)
  })

  it('"not the same" only takes the question away', () => {
    const note = once(suggested([1, 3], [2, 4]), (n) => dismissAlike(n, [C, A]))
    expect(alikeGroups(note)).toEqual([[B, D]])
    expect(note.transcript.notAlike).toEqual([[A, C]])
    expect(speakers(note)).toEqual(speakers(plain))
    expect(dismissAlike(note, [A, C])).toBe(note)
    expect(dismissAlike(plain, [A, C])).toBe(plain)
  })

  it('"not the same" is final for every two of them, also when more is recorded', () => {
    const no = dismissAlike(suggested([1, 3, 4]), [A, C, D])
    expect(no.transcript.notAlike).toHaveLength(3)
    const longer = appendSound(no, {
      segments: [{ file: 'audio/0002.opus', durationMs: 10_000, source: 'recorded' }],
      gapMs: 1000,
    })
    const recordedOn = (...groups: number[][]) =>
      withHeard(
        longer,
        heardFrom([
          start('new', 10_000),
          voices('1@0-4000 2@4000-7000 3@7000-9000 4@9000-10000 8@10000-20000'),
          piece(10_000, 20_000, '다섯.@10000-19900'),
          alike(...groups),
        ]),
      )
    expect(recordedOn([1, 3, 4]).transcript).not.toHaveProperty('alike')
    expect(alikeGroups(recordedOn([4, 2]))).toEqual([[D, B]])
    // About somebody new it may be asked, with the one of them who spoke most.
    expect(alikeGroups(recordedOn([8, 1, 3]))).toEqual([['new-s8', A]])
  })

  it('"not the same" holds for whom the two have become, and ends when they are merged', () => {
    const no = dismissAlike(suggested([1, 3], [2, 4]), [A, C])
    const merged = mergeSpeakers(no, C, B)
    expect(merged.transcript.notAlike).toEqual([[A, B]])
    expect(alikeGroups(merged)).toEqual([[B, D]])
    expect(mergeSpeakers(no, C, A).transcript).not.toHaveProperty('notAlike')
    expect(cutAfter(no, 6000).transcript).not.toHaveProperty('notAlike')
  })

  it('is also given by merging by hand, and by cutting a speaker away', () => {
    const asked = suggested([1, 3, 4])
    expect(alikeGroups(once(asked, (n) => mergeSpeakers(n, C, A)))).toEqual([[A, D]])
    expect(alikeGroups(once(asked, (n) => mergeSpeakers(n, A, B)))).toEqual([[B, C, D]])
    expect(alikeGroups(once(asked, (n) => cutAfter(n, 8500)))).toEqual([[A, C]])
    expect(cutAfter(asked, 6000).transcript).not.toHaveProperty('alike')
  })
})

describe('the file', () => {
  const opened = async (extra: object) =>
    openNote(source(await noteZip({ 'transcript.json': transcript(extra) })))

  it('keeps a suggestion and that it was answered', async () => {
    for (const note of [suggested([1, 3]), dismissAlike(suggested([1, 3]), [A, C])]) {
      const out = sink()
      const sounds = new Map([['audio/0001.opus', source(new Uint8Array(9))]])
      await writeNote({ note, sounds, sink: out })
      const again = await openNote(source(out.bytes()))
      expect(again.issues.transcript).toBeNull()
      expect(again.note.transcript).toEqual(note.transcript)
      const heard = heardFrom([...SPOKEN, alike([1, 3])])
      expect(withHeard(again.note, heard)).toBe(again.note)
    }
  })

  it('may say anything there: the text is not damaged by it', async () => {
    const pairs = [['a', 'b'], ['b', 'a'], ['a', 'gone'], ['a'], 'ab', null]
    const told = (await opened({ notAlike: pairs })).note.transcript
    expect(told.notAlike).toEqual([['a', 'b']])
    const odd = [['a', 'b', 'b'], ['a', 'gone'], ['b'], 'ab', null, [{}, 'a'], 7]
    const { note, issues } = await opened({ alike: odd, alikeRuns: ['run', 3] })
    expect(issues.transcript).toBeNull()
    expect(note.transcript.alike).toEqual([['a', 'b']])
    expect(note.transcript.alikeRuns).toEqual(['run'])
    for (const nothing of [[], 'x', null, [['a']], { a: 1 }]) {
      const without = (await opened({ alike: nothing, alikeRuns: nothing, notAlike: nothing })).note
        .transcript
      expect(without).toEqual((await opened({})).note.transcript)
    }
  })
})

describe('texts that leave the note', () => {
  it('do not know about it', () => {
    const note = suggested([1, 3])
    const all = { speakers: true, times: true, items: true }
    expect(noteTextForAi(note, LABELS)).toEqual(noteTextForAi(plain, LABELS))
    expect(noteToMarkdown(note, LABELS, all)).toBe(noteToMarkdown(plain, LABELS, all))
    expect(noteToSrt(note, LABELS, all)).toBe(noteToSrt(plain, LABELS, all))
  })
})

describe('the clearest moment of a speaker', () => {
  const said = (lanes: [string, number, number][], gaps: number[] = []): VoiceNote => {
    const note = recording(
      60_000,
      gaps.map((atMs) => ({ atMs, lengthMs: 1, reason: 'pause' })),
    )
    const spoken = lanes.map(([speaker, startMs, endMs]) => ({ speaker, startMs, endMs }))
    return { ...note, transcript: { ...note.transcript, lanes: spoken } }
  }

  it('is the beginning of the longest time in which nobody else speaks', () => {
    const note = said([
      ['a', 0, 4000],
      ['a', 10_000, 22_000],
      ['b', 12_000, 13_000],
      ['b', 21_000, 30_000],
    ])
    expect(clearestMoment(note, 'a')).toEqual({ startMs: 13_100, endMs: 18_100 })
    expect(clearestMoment(note, 'b')).toEqual({ startMs: 22_100, endMs: 27_100 })
    expect(clearestMoment(note, 'nobody')).toBeNull()
  })

  it('does not run over a place where the recording was interrupted', () => {
    const note = said([['a', 0, 9000]], [2000, 5000])
    expect(clearestMoment(note, 'a')).toEqual({ startMs: 5100, endMs: 8900 })
  })

  it('is null for somebody who never speaks alone, and goes by the text without lanes', () => {
    const under = said([
      ['b', 0, 9000],
      ['a', 1000, 3000],
    ])
    expect(clearestMoment(under, 'a')).toBeNull()
    const turns = [turn('t1', 'a', 0, '하나 둘 셋 넷')]
    const note = { ...under, transcript: { ...under.transcript, lanes: [], turns } }
    expect(clearestMoment(note, 'a')).toEqual({ startMs: 100, endMs: 3700 })
  })
})
