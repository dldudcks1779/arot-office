import { describe, expect, it } from 'vitest'

import {
  absorbHeard,
  addItem,
  addSpeaker,
  appendSound,
  cutAfter,
  joinWithPrevious,
  mergeSpeakers,
  NoteHistory,
  removeItem,
  renameSpeaker,
  replaceTurnText,
  setTurnSpeaker,
  splitTurn,
  withHeard,
  type HeardRecord,
  type Stretch,
  type VoiceNote,
} from '../src/index'
import { heardFrom, piece, recording, start } from './heard-helpers'
import { sampleNote, turn } from './helpers'

const textOf = (history: NoteHistory, id: string) =>
  history.note.transcript.turns.find((t) => t.id === id)?.text

describe('the undo history', () => {
  it('takes text, speakers, memos and sound back in the order they were made', () => {
    const history = new NoteHistory(sampleNote())
    const edits: ((note: VoiceNote) => VoiceNote)[] = [
      (n) => replaceTurnText(n, 't1', '첫 문장'),
      (n) => renameSpeaker(n, 'b', '이두리'),
      (n) => addItem(n, { kind: 'mark', atMs: 100, text: '' }, 'm0'),
      (n) => cutAfter(n, 5000),
    ]
    const seen = [history.note]
    for (const edit of edits) {
      history.edit(edit(history.note))
      seen.push(history.note)
    }
    for (let i = edits.length - 1; i >= 0; i--) {
      history.undo()
      expect(history.note).toEqual(seen[i])
    }
    expect(history.undo()).toBe(false)
    for (let i = 1; i <= edits.length; i++) {
      history.redo()
      expect(history.note).toEqual(seen[i])
    }
    expect(history.redo()).toBe(false)
  })

  it('makes one step of typing in one turn, and a new one for the next thing', () => {
    const history = new NoteHistory(sampleNote())
    for (const text of ['오', '오늘', '오늘은']) {
      history.edit(replaceTurnText(history.note, 't1', text), 'text:t1')
    }
    history.edit(replaceTurnText(history.note, 't2', '아니요'), 'text:t2')
    history.undo()
    expect(textOf(history, 't1')).toBe('오늘은')
    history.undo()
    expect(history.note).toEqual(sampleNote())
    expect(history.canUndo).toBe(false)
    history.redo()
    expect(textOf(history, 't1')).toBe('오늘은')
    history.edit(replaceTurnText(history.note, 't1', '내일'), 'text:t1')
    history.undo()
    expect(textOf(history, 't1')).toBe('오늘은')
  })

  it('makes no step of typing that ends where it began', () => {
    const history = new NoteHistory(sampleNote())
    const first = renameSpeaker(history.note, 'a', 'x')
    history.edit(first, 'name:a')
    history.edit(renameSpeaker(first, 'a', '김하나'), 'name:a')
    expect(history.canUndo).toBe(false)
    expect(history.dirty).toBe(false)
  })

  it('knows whether the person has something to save', () => {
    const history = new NoteHistory(sampleNote())
    const rename = (name: string, group?: string) =>
      history.edit(renameSpeaker(history.note, 'a', name), group)
    expect(history.dirty).toBe(false)
    rename('1', 'name')
    expect(history.dirty).toBe(true)
    history.markSaved()
    expect(history.dirty).toBe(false)
    rename('2', 'name')
    expect(history.dirty).toBe(true)
    history.undo()
    expect(history.dirty).toBe(false)
    expect(history.note.transcript.speakers[0]!.name).toBe('1')
    history.undo()
    expect(history.dirty).toBe(true)
    history.redo()
    expect(history.dirty).toBe(false)
    history.undo()
    rename('3')
    expect(history.dirty).toBe(true)
    history.undo()
    expect(history.dirty).toBe(true)
    expect(new NoteHistory(sampleNote(), false).dirty).toBe(true)
  })

  it('keeps a lasting group one step across a save and text of the engine', () => {
    const history = new NoteHistory(sampleNote())
    const before = history.note
    const name = (id: string, to: string) =>
      history.edit(renameSpeaker(history.note, id, to), 'answer', true)
    name('a', '1')
    history.markSaved()
    name('b', '2')
    // The file holds half of the step, and no undo leads there.
    expect(history.dirty).toBe(true)
    history.absorb(addItem(history.note, { kind: 'mark', atMs: 100, text: '' }, 'late'))
    name('b', '3')
    expect(history.undoesAllOf('answer')).toBe(true)
    history.undo()
    expect([history.canUndo, history.dirty]).toEqual([false, true])
    expect(history.note.transcript).toEqual(before.transcript)
    expect(history.note.notes.items.map(({ id }) => id)).toContain('late')
    history.redo()
    expect(history.note.transcript.speakers.map((one) => one.name).slice(0, 2)).toEqual(['1', '3'])

    history.edit(renameSpeaker(history.note, 'a', 'person'))
    expect(history.undoesAllOf('answer')).toBe(false)
    name('b', '4')
    expect(history.undoesAllOf('answer')).toBe(false)
    history.undo()
    expect(history.note.transcript.speakers[0]!.name).toBe('person')
  })

  it('undoes an old edit without taking away what the engine added since', () => {
    const history = new NoteHistory(sampleNote())
    history.edit(splitTurn(history.note, 't1', 7, 'x'))
    history.edit(setTurnSpeaker(history.note, 't3', 'b'))
    history.markSaved()
    const { note } = history
    const turns = note.transcript.turns.map((t) =>
      t.id === 't3' ? { ...t, text: `${t.text} 더`, endMs: 9999 } : t,
    )
    history.absorb({
      ...note,
      transcript: {
        ...note.transcript,
        nextMs: 20_000,
        speakers: [...note.transcript.speakers, { id: 'c', name: null }],
        turns: [...turns, turn('t4', 'c', 12_000, '새로 나온 글')],
      },
    })
    expect(history.dirty).toBe(false)
    history.undo()
    history.undo()
    const { transcript } = history.note
    const start = sampleNote().transcript
    expect(transcript.turns.map((t) => t.id)).toEqual(['t1', 't2', 't3', 't4'])
    expect(transcript.turns[0]).toEqual(start.turns[0])
    expect(transcript.turns[2]).toMatchObject({ speaker: 'a', text: '다음 안건입니다. 더' })
    expect(transcript.speakers.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(transcript.nextMs).toBe(20_000)
    history.redo()
    expect(history.note.transcript.turns.map((t) => t.id)).toEqual(['t1', 'x', 't2', 't3', 't4'])
  })

  it('undoes a change of speaker without taking away lanes the engine added since', () => {
    const history = new NoteHistory(sampleNote())
    history.edit(setTurnSpeaker(history.note, 't2', 'a'))
    history.edit(splitTurn(history.note, 't3', 3, 'x'))
    const { note } = history
    const added = { speaker: 'b', startMs: 12_000, endMs: 13_000 }
    const { turns, lanes } = note.transcript
    history.absorb({
      ...note,
      transcript: { ...note.transcript, turns: turns.slice(1), lanes: [...lanes, added] },
    })
    history.undo()
    history.undo()
    expect(history.note.transcript.lanes).toEqual([...sampleNote().transcript.lanes, added])
  })

  it('puts an undone removal in its place by time when its neighbour is gone', () => {
    const history = new NoteHistory(sampleNote())
    history.edit(removeItem(history.note, 'm2'))
    const late = { id: 'm5', kind: 'memo' as const, atMs: 9000, text: '' }
    history.absorb({ ...history.note, notes: { ...history.note.notes, items: [late] } })
    history.undo()
    expect(history.note.notes.items.map((item) => item.id)).toEqual(['m2', 'm5'])
  })

  it('swaps in a whole new text as one step, even when ids move', () => {
    const history = new NoteHistory(sampleNote())
    const { transcript } = history.note
    const next = { ...transcript, turns: [...transcript.turns].reverse(), lanes: [] }
    history.edit({ ...history.note, transcript: next })
    expect(history.note.transcript.turns.map((t) => t.id)).toEqual(['t3', 't2', 't1'])
    for (let i = 0; i < 2; i++) {
      history.undo()
      expect(history.note).toEqual(sampleNote())
      history.redo()
      expect(history.note.transcript).toEqual(next)
      history.absorb(structuredClone(history.note))
    }
  })

  // Copies stand for a note the engine has touched: equal, but no longer the same objects.
  it.each([false, true])('is exact after any mix of edits (on copies: %s)', (onCopies) => {
    let x = 7
    const pick = (n: number) => (x = (Math.imul(x, 48271) >>> 0) % 2147483647) % n
    const any = (list: readonly { id: string }[]) => list[pick(list.length || 1)]?.id ?? ''
    for (let run = 0; run < 40; run++) {
      const history = new NoteHistory(sampleNote())
      const seen = [history.note]
      for (let i = 0; i < 40; i++) {
        const { note } = history
        const { turns, speakers } = note.transcript
        const id = any(turns)
        const segment = { file: `audio/${i}.opus`, durationMs: 900, source: 'recorded' as const }
        const edits = [
          () => splitTurn(note, id, 1 + pick(12)),
          () => joinWithPrevious(note, id),
          () => setTurnSpeaker(note, id, any(speakers)),
          () => mergeSpeakers(note, any(speakers), any(speakers)),
          () => addSpeaker(note),
          () => renameSpeaker(note, any(speakers), `이름 ${pick(9)}`),
          () => replaceTurnText(note, id, ['가 나 다', '네', '회의 끝'][pick(3)]!),
          () => addItem(note, { kind: 'memo', atMs: pick(12_000), text: '메모' }),
          () => removeItem(note, any(note.notes.items)),
          () => (pick(4) ? note : cutAfter(note, 1000 + pick(note.manifest.durationMs))),
          () => appendSound(note, { segments: [segment], gapMs: 5 }),
        ]
        if (history.edit(edits[pick(edits.length)]!())) seen.push(history.note)
      }
      const copies = structuredClone(seen)
      const disturb = () => {
        if (onCopies) history.absorb(structuredClone(history.note))
      }
      for (let i = seen.length - 2; i >= 0; i--) {
        disturb()
        history.undo()
        expect(history.note).toEqual(copies[i])
      }
      expect(history.canUndo).toBe(false)
      while (history.canRedo) {
        disturb()
        history.redo()
      }
      expect(history.note).toEqual(copies[copies.length - 1])
    }
  })

  it('is exact, and gives every voice its words, whenever text arrives among edits and merges', () => {
    const LENGTH = 60_000
    /** Who says each word, and who is heard when, however it is cut into turns and lanes. */
    const spoken = ({ transcript: { turns, lanes } }: VoiceNote) => ({
      words: turns.flatMap(({ speaker, words }) =>
        words.map(({ text, startMs }) => `${startMs} ${text} ${speaker}`),
      ),
      lanes: [
        ...new Set(
          lanes.flatMap(({ speaker, startMs, endMs }) =>
            Array.from({ length: Math.ceil((endMs - startMs) / 100) }, (_, i) =>
              [speaker, Math.floor(startMs / 100) + i].join(' '),
            ),
          ),
        ),
      ].sort(),
    })
    let x = 11
    const pick = (n: number) => (x = (Math.imul(x, 48271) >>> 0) % 2147483647) % n
    const any = (list: readonly { id: string }[]) => list[pick(list.length || 1)]?.id ?? ''
    let unmerged = 0
    for (let run = 0; run < 80; run++) {
      const stretches: Stretch[] = []
      const words: string[] = []
      for (let atMs = 0; atMs < LENGTH;) {
        const [voice, endMs] = [1 + pick(4), Math.min(LENGTH, atMs + 400 + 100 * pick(50))]
        const over = pick(4) ? 0 : 100 * pick(9)
        stretches.push({ voice, startMs: atMs, endMs: Math.min(LENGTH, endMs + over) })
        for (let i = atMs; i + 300 <= endMs; i += 400)
          words.push(`말${pick(3) ? '' : '.'}@${i}-${i + 300}`)
        atMs = endMs
      }
      const records: HeardRecord[] = [start('run'), { kind: 'voices', stretches }]
      for (let atMs = 0; atMs < LENGTH;) {
        const endMs = Math.min(LENGTH, atMs + 1000 + 400 * pick(20))
        const inside = words.filter((word) => {
          const startMs = Number(/@(\d+)/.exec(word)![1])
          return startMs >= atMs && startMs < endMs
        })
        records.push(piece(atMs, endMs, inside.join(' ')))
        atMs = endMs
      }
      let count = 3 + pick(3)
      const arrive = () => {
        count = Math.min(records.length, count + 1 + pick(2))
        absorbHeard(history, heardFrom(records.slice(0, count)))
      }
      const history = new NoteHistory(
        withHeard(recording(LENGTH), heardFrom(records.slice(0, count))),
      )
      const seen = [history.note]
      for (let i = 0; i < 12; i++) {
        const { note } = history
        const { turns, speakers } = note.transcript
        const id = any(turns)
        const edits = [
          () => mergeSpeakers(note, any(speakers), any(speakers)),
          () => mergeSpeakers(note, any(speakers), any(speakers)),
          () => setTurnSpeaker(note, id, any(speakers)),
          () => splitTurn(note, id, 1 + pick(12)),
          () => joinWithPrevious(note, id),
          () => renameSpeaker(note, any(speakers), `이름 ${pick(9)}`),
          () => replaceTurnText(note, id, ['가 나 다', '네'][pick(2)]!),
        ]
        if (history.edit(edits[pick(edits.length)]!())) seen.push(history.note)
        if (pick(2)) arrive()
        if (pick(4) === 0 && history.canUndo) {
          const before = history.note
          history.undo()
          history.redo()
          expect(history.note).toEqual(before)
        }
      }
      for (let depth = seen.length - 2; depth >= 0; depth--) {
        const before = history.note
        history.undo()
        const undone = history.note
        history.redo()
        expect(history.note).toEqual(before)
        history.undo()
        expect(history.note).toEqual(undone)
        if (undone.transcript.speakers.length > before.transcript.speakers.length) unmerged++
        if (pick(3) === 0) arrive()
        // As if nothing after this step had ever been done: also what a person gave away is there.
        const heard = heardFrom(records.slice(0, count))
        expect(spoken(history.note)).toEqual(
          spoken(withHeard(seen[depth]!, heard, { apart: true })),
        )
        const now = new Map(history.note.transcript.turns.map((one) => [one.id, one]))
        for (const one of seen[depth]!.transcript.turns) {
          if (one.edited) expect(now.get(one.id)).toEqual(one)
          else expect(now.get(one.id)!.speaker).toBe(one.speaker)
        }
      }
      expect(history.canUndo).toBe(false)
    }
    expect(unmerged).toBeGreaterThan(80)
  })

  it('keeps a speaker who said more after a merge was undone, when it is redone', () => {
    const history = new NoteHistory(sampleNote())
    history.edit(mergeSpeakers(history.note, 'b', 'a'))
    history.undo()
    const { transcript } = history.note
    const more = [...transcript.turns, turn('t4', 'b', 9000, '마치겠습니다.')]
    history.absorb({ ...history.note, transcript: { ...transcript, turns: more } })
    history.redo()
    const ids = history.note.transcript.speakers.map((speaker) => speaker.id)
    expect(ids).toEqual(['a', 'b'])
    expect(history.note.transcript.turns.map((t) => t.speaker)).toEqual(['a', 'a', 'a', 'b'])
    history.undo()
    expect(history.note.transcript.speakers.map((speaker) => speaker.id)).toEqual(['a', 'b'])
    expect(history.note.transcript.turns.map((t) => t.speaker)).toEqual(['a', 'b', 'a', 'b'])
  })
})

describe('a text that was replaced by another one, which was undone', () => {
  const half = (): VoiceNote => {
    const note = sampleNote()
    return { ...note, transcript: { ...note.transcript, state: 'partial', nextMs: 5_000 } }
  }
  const upTo = (note: VoiceNote, nextMs: number, turns = note.transcript.turns): VoiceNote => ({
    ...note,
    transcript: { ...note.transcript, nextMs, turns },
  })

  it('is gone for good once the old one goes on, but not what was undone after that', () => {
    const history = new NoteHistory(half())
    const [first] = history.note.transcript.turns
    history.edit(replaceTurnText(history.note, first!.id, '고친 글'))
    history.edit(upTo(history.note, 60_000, [turn('new', 'a', 0, '새 글')]))
    history.edit(replaceTurnText(history.note, 'new', '새 글.'))
    history.undo()
    history.undo()
    history.undo()
    expect(history.canRedo).toBe(true)
    // The engine may say something else about it, and the new text is still there to go back to.
    history.absorb({ ...history.note })
    history.redo()
    history.redo()
    expect(history.note.transcript.turns.map(({ text }) => text)).toEqual(['새 글'])
    history.markSaved()
    history.undo()
    history.undo()

    const more = [...history.note.transcript.turns, turn('t9', 'b', 9_000, '더 들은 글')]
    history.absorb(upTo(history.note, 12_000, more))
    history.redo()
    expect(history.note.transcript.turns[0]!.text).toBe('고친 글')
    expect(history.note.transcript.turns.at(-1)!.text).toBe('더 들은 글')
    expect(history.redo()).toBe(false)
    // What was saved can be reached by no step any more.
    expect(history.dirty).toBe(true)
    history.edit(replaceTurnText(history.note, 't9', '또 고친 글'))
    expect(history.dirty).toBe(true)
  })
})

describe('a note of 5000 turns', () => {
  const text = '오늘 회의에서 정한 내용을 다시 한 번 확인하고 다음 주까지 보내 주세요.'
  const big = (): VoiceNote => {
    const start = sampleNote()
    const turns = Array.from({ length: 5000 }, (_, i) =>
      turn(`t${i}`, 'ab'[i % 2]!, i * 13_000, text),
    )
    const lanes = turns.map(({ speaker, startMs, endMs }) => ({ speaker, startMs, endMs }))
    return {
      ...start,
      manifest: { ...start.manifest, durationMs: 65_000_000 },
      transcript: { ...start.transcript, turns, lanes },
    }
  }

  const edits: [string, (note: VoiceNote, i: number) => VoiceNote][] = [
    ['typing', (n, i) => replaceTurnText(n, `t${i * 40}`, `${text} ${i}`)],
    ['splitting', (n, i) => splitTurn(n, `t${i * 40 + 1}`, 12)],
    ['another speaker', (n, i) => setTurnSpeaker(n, `t${i * 40 + 2}`, i % 2 ? 'a' : 'b')],
    ['a mark', (n, i) => addItem(n, { kind: 'mark', atMs: i, text: '' })],
    ['a name', (n, i) => renameSpeaker(n, 'a', `이름 ${i}`)],
    ['merging', (n) => mergeSpeakers(n, 'b', 'a')],
  ]

  it.each(edits)('%s takes a few milliseconds at most', (_, edit) => {
    const history = new NoteHistory(big())
    const times: number[] = []
    for (let i = 0; i < 41; i++) {
      const from = performance.now()
      history.edit(edit(history.note, i))
      times.push(performance.now() - from)
      history.undo()
      // Typing in a note that already has steps must cost the same.
      if (i % 2) history.redo()
    }
    // The middle one, so that a busy machine does not decide.
    times.sort((a, b) => a - b)
    expect(times[20]).toBeLessThan(5)
  })

  it('keeps every other turn the same object, and a step holds only the change', () => {
    const start = big()
    const history = new NoteHistory(start)
    history.edit(replaceTurnText(start, 't2500', '바뀐 글'))
    const { turns } = history.note.transcript
    expect(turns.filter((t, i) => t !== start.transcript.turns[i])).toHaveLength(1)
    const held = JSON.stringify(history, (key, value: unknown) =>
      key === 'current' ? undefined : value instanceof Map ? [...value] : value,
    )
    expect(held).toContain('바뀐 글')
    expect(held.length).toBeLessThan(5000)
  })
})
