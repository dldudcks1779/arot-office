/** An open note and the question which voices are one person. The rest of `src/doc` is tested in apps/voice. */
import { describe, expect, it, vi } from 'vitest'

import {
  alikeGroups,
  dismissAlike,
  draftOf,
  mergeSpeakers,
  renameSpeaker,
  withRedo,
  type HeardRecord,
  UnsavedRecordings,
} from '../src/index'
import { piece, start, voices } from './heard-helpers'

import { Computer, forever, PATH, rest, tell, TEXT } from './computer'

const SUGGESTED = [['run-s1', 'run-s2']]
const nothing = () => Promise.resolve()

/** A note whose text is in its file, while it is still looked whose voices are one. */
async function comparing(computer = new Computer()) {
  const doc = await computer.open()
  await doc.save(draftOf(doc.saved), PATH)
  const { compare } = computer
  computer.compare = forever
  doc.goOn()
  await vi.waitFor(() => expect(doc.hearing.state).toEqual({ kind: 'idle', comparing: true }))
  computer.compare = compare
  return { computer, doc }
}

describe('the question which voices are one person', () => {
  it('keeps nobody waiting: the text is in the file and done before', async () => {
    const { computer, doc } = await comparing()
    expect((await computer.inFile()).transcript).toMatchObject({ state: 'done', nextMs: 10_000 })
    expect(doc.dirty).toBe(false)
    expect(computer.orders.map(({ alike }) => alike)).toEqual([undefined, 'only'])
    expect(computer.orders[1]).toMatchObject({ known: 'voices', fromMs: 10_000 })
    expect(computer.orders[1]!.stretches).toHaveLength(2)
    await doc.close()
  })

  it('is only told of as something that can be overlooked', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    const states: object[] = []
    doc.on('hearing', (state) => states.push(state))
    doc.goOn()
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await rest()
    expect(states).toEqual([{ kind: 'idle' }, { kind: 'idle', comparing: true }, { kind: 'idle' }])
    expect(doc.dirty).toBe(false)
  })

  it('is asked again after a save, and the answer goes into the file by itself', async () => {
    const { computer, doc } = await comparing()
    await doc.save(draftOf(renameSpeaker(doc.saved, 'run-s1', '김하나')), PATH)
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(computer.compared).toBe(2)
    const note = await computer.inFile()
    expect(alikeGroups(note)).toEqual(SUGGESTED)
    expect(note.transcript.speakers[0]!.name).toBe('김하나')
    expect([doc.dirty, doc.edited]).toEqual([false, null])
  })

  it('survives any number of saves', async () => {
    const { computer, doc } = await comparing()
    computer.compare = forever
    for (let i = 2; i < 5; i++) {
      await doc.save(draftOf(renameSpeaker(doc.saved, 'run-s1', `이름 ${i}`)), PATH)
      await vi.waitFor(() => expect(computer.compared).toBe(i))
    }
    await doc.close()
    expect(computer.folders.size).toBe(1)
  })

  it('leaves no text beside the note, only the voices, from the moment the file has it', async () => {
    const { computer, doc } = await comparing()
    const kept = () => JSON.stringify([...computer.folders.values()])
    expect(computer.heard()).toEqual([])
    expect(kept()).not.toContain('하나')
    expect(kept()).toContain('"stretches"')
    await doc.close()
    expect(kept()).not.toContain('하나')
    // Also what the second opening hears is the question alone.
    const again = await computer.open()
    expect(again.saved).toEqual(doc.saved)
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(computer.orders.at(-1)).toMatchObject({ alike: 'only', fromMs: 10_000 })
    expect(alikeGroups(await computer.inFile())).toEqual(SUGGESTED)
  })

  it('goes with the note when its file is gone, but not changes that were kept', async () => {
    const { computer, doc } = await comparing()
    await doc.close()
    const unsaved = new UnsavedRecordings({ ...computer.host(), isSearching: () => false })
    expect(await unsaved.list()).toEqual([])
    expect(computer.folders.size).toBe(1)
    computer.files.delete(PATH)
    const [folder] = computer.folders.values()
    folder!.draft = { ...draftOf(doc.saved), madeOn: null }
    await unsaved.list()
    expect(computer.folders.size).toBe(1)
    delete folder!.draft
    expect(await unsaved.list()).toEqual([])
    expect(computer.folders.size).toBe(0)
  })

  it('is given up for good after three openings', async () => {
    const { computer, doc } = await comparing()
    await doc.close()
    for (const count of [2, 3]) {
      computer.compare = count === 2 ? forever : nothing
      const again = await computer.open()
      again.goOn()
      await vi.waitFor(() => expect(computer.compared).toBe(count))
      await rest()
      // The third time it ended without an answer, and everything goes at once.
      expect(computer.folders.size).toBe(count === 2 ? 1 : 0)
      await again.close()
    }
    const last = await computer.open()
    last.goOn()
    await rest()
    expect(computer.compared).toBe(3)
  })

  it('is given up as well when the third opening is cut short, by closing or by a crash', async () => {
    for (const crash of [false, true]) {
      const { computer, doc } = await comparing()
      computer.compare = forever
      await doc.close()
      for (const count of [2, 3]) {
        const again = await computer.open()
        again.goOn()
        await vi.waitFor(() => expect(computer.compared).toBe(count))
        await again.close({ keepDrafts: crash })
      }
      const last = await computer.open()
      last.goOn()
      await rest()
      await last.close()
      expect([computer.compared, computer.folders.size]).toEqual([3, 0])
    }
  })

  it('is asked when the note is opened again, and then what it needed is gone', async () => {
    const { computer, doc } = await comparing()
    await doc.close()
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([1, 1])
    const again = await computer.open()
    await rest()
    expect(computer.compared).toBe(1)
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(alikeGroups(await computer.inFile())).toEqual(SUGGESTED)
    const third = await computer.open()
    third.goOn()
    await rest()
    expect(computer.compared).toBe(2)
  })

  it('keeps a voice whose speaker a person merged away before the answer came', async () => {
    const computer = new Computer()
    computer.words = (_order, told) =>
      tell(told, [
        start('run'),
        voices('1@0-3000 2@3000-6000 3@6000-10000'),
        piece(0, 10_000, '하나.@0-2900 둘.@3000-5900 셋.@6000-9900'),
      ])
    const { doc } = await comparing(computer)
    // The third voice is the first person, says the person, and the text goes into the file.
    await doc.save(draftOf(mergeSpeakers(doc.saved, 'run-s3', 'run-s1')), PATH)
    await doc.close()
    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [[2, 3]] }])
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    const note = await computer.inFile()
    // Whoever has the third voice's words now is asked about, and nobody is merged by it.
    expect(alikeGroups(note).map((group) => [...group].sort())).toEqual([['run-s1', 'run-s2']])
    expect(note.transcript.turns.map(({ speaker }) => speaker)).toEqual([
      'run-s1',
      'run-s2',
      'run-s1',
    ])
  })

  it('is not asked twice in one opening when no answer comes', async () => {
    const computer = new Computer()
    computer.compare = nothing
    const { doc } = await comparing(computer)
    await doc.save(draftOf(doc.saved), PATH)
    await vi.waitFor(() => expect(computer.compared).toBe(2))
    await rest()
    await doc.save(draftOf(renameSpeaker(doc.saved, 'run-s1', '김하나')), PATH)
    doc.goOn()
    await rest()
    expect(computer.compared).toBe(2)
    await doc.close()

    computer.compare = () => Promise.reject(new Error('the engine died'))
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.compared).toBe(3))
    await rest()
    expect([computer.compared, again.hearing.state]).toEqual([3, { kind: 'idle' }])
  })

  it('leaves the file as it is when no two are one person', async () => {
    const { computer, doc } = await comparing()
    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [] }])
    await doc.close()
    const { writes } = computer
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(computer.writes).toBe(writes)
  })

  it('does not touch what the person changes meanwhile', async () => {
    const { computer, doc } = await comparing()
    const changed = renameSpeaker(doc.saved, 'run-s2', '이두리')
    await doc.keepDraft(draftOf(changed), false)
    await doc.close({ keepDrafts: true })
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(alikeGroups(again.edited!)).toEqual(SUGGESTED))
    expect(again.edited!.transcript.speakers[1]!.name).toBe('이두리')
    expect((await computer.inFile()).transcript).not.toHaveProperty('alike')
    // [Do not save]: what was found is no change of the person's.
    await again.dropDraft()
    const note = await computer.inFile()
    expect(note.transcript.speakers[1]!.name).toBeNull()
    expect(alikeGroups(note)).toEqual(SUGGESTED)
    expect(computer.folders.size).toBe(0)
  })

  it('that was answered stays answered, saved or not', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await doc.keepDraft(draftOf(dismissAlike(doc.saved, SUGGESTED[0]!)), false)
    expect(alikeGroups(doc.now)).toEqual([])
    expect(alikeGroups(doc.saved)).toEqual(SUGGESTED)
    await doc.save(draftOf(doc.now), PATH)
    const again = await computer.open()
    again.goOn()
    await rest()
    expect(alikeGroups(again.now)).toEqual([])
    expect([computer.compared, computer.folders.size]).toEqual([1, 0])
  })
})

describe('it is never asked', () => {
  const after = async (computer: Computer) => {
    const doc = await computer.open()
    await doc.save(draftOf(doc.saved), PATH)
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.state).toBe('done'))
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([0, 0])
  }

  it('of one voice alone', async () => {
    const computer = new Computer()
    const said = [start('run'), voices('1@0-9000'), TEXT[1]]
    computer.words = (_order, told) => tell(told, said)
    await after(computer)
  })

  it('of an engine that does not know the question', async () => {
    const computer = new Computer()
    computer.cannotCompare = true
    await after(computer)
  })

  it('once the sound was erased, for which it is stopped first', async () => {
    const { computer, doc } = await comparing()
    computer.compare = forever
    const { write } = computer
    computer.write = (order) => {
      expect(computer.comparing).toBe(0)
      return write(order)
    }
    await doc.deleteSound()
    expect((await computer.inFile()).manifest.soundRemoved).toBe(true)
    doc.goOn()
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([1, 0])
  })
})

describe('"transcribe again"', () => {
  it('asks after the words, once the new text is the note’s, and again when that failed', async () => {
    const { computer, doc } = await comparing()
    const said = [start('again'), TEXT[0]] as HeardRecord[]
    computer.words = (_order, told) => tell(told, said)
    await doc.hearAgain('ko')
    await vi.waitFor(() => expect(computer.orders).toHaveLength(3))
    expect(computer.orders[2]).toMatchObject({ known: 'nothing' })
    expect(computer.orders[2]).not.toHaveProperty('alike')
    await rest()
    computer.words = (_order, told) => tell(told, TEXT.slice(1))
    doc.goOn()
    await rest()
    expect(computer.orders[3]).toMatchObject({ known: 'voices' })
    expect(computer.orders[3]).not.toHaveProperty('alike')

    // The text comes without waiting for anything else, and asks nothing yet.
    const taken = withRedo(doc.saved, doc.redo!)
    expect(alikeGroups(taken)).toEqual([])
    computer.compare = () => Promise.reject(new Error('no answer'))
    await doc.keepDraft(draftOf(taken), true)
    await rest()
    expect(computer.orders[4]).toMatchObject({ alike: 'only', known: 'voices' })
    expect(computer.orders[4]!.stretches).toHaveLength(2)
    expect(doc.redo).toBeNull()
    expect(doc.heard?.run).toBe('again')

    // It failed. The voices stay beside the saved note, and the next opening asks again.
    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [[1, 2]] }])
    await doc.save(draftOf(taken), PATH, true)
    await rest()
    expect(computer.folders.size).toBe(1)
    await doc.close()
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(alikeGroups(await computer.inFile())).toEqual([['run-s1', 'run-s2']])
  })

  it('that cannot become the note’s result yet keeps its folder, and asks when it can', async () => {
    const { computer, doc } = await comparing()
    computer.words = (_order, told) => tell(told, [start('again'), ...TEXT] as HeardRecord[])
    await doc.hearAgain('ko')
    doc.goOn()
    await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
    computer.adoptFails = true
    await doc.save(draftOf(withRedo(doc.saved, doc.redo!)), PATH, true)
    await doc.close()
    await rest()
    expect([...computer.folders.values()].map((folder) => Object.keys(folder))).toEqual([
      ['note', 'redo.json'],
    ])
    computer.adoptFails = false
    const again = await computer.open()
    // The text is the note's already: it is not taken a second time.
    expect(again.redo).toBeNull()
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(alikeGroups(await computer.inFile())).toEqual([['run-s1', 'run-s2']])
  })

  it('that is stopped leaves the old text, about which it is still asked', async () => {
    const { computer, doc } = await comparing()
    computer.words = (_order, told) => forever(told)
    await doc.hearAgain('ko')
    await vi.waitFor(() => expect(computer.orders).toHaveLength(3))
    await doc.stopHearing()
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
  })
})

describe('sound that was decoded to be heard', () => {
  it('is kept until the voices were compared as well', async () => {
    const { computer, doc } = await comparing()
    await rest()
    expect(computer.letGo).toEqual([])
    // Stopped in the middle, as by a save, there is still something to hear.
    await doc.save(draftOf(doc.saved), PATH)
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await vi.waitFor(() =>
      expect(new Set(computer.letGo)).toEqual(new Set([computer.compared + 1])),
    )
  })

  it('is let go at once where nothing is compared', async () => {
    const computer = new Computer()
    computer.cannotCompare = true
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(computer.letGo).toEqual([1]))
  })

  it('is let go when no answer comes', async () => {
    const computer = new Computer()
    computer.compare = () => Promise.reject(new Error('no answer'))
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(computer.letGo.length).toBeGreaterThan(0))
    expect(new Set(computer.letGo)).toEqual(new Set([2]))
  })

  it('is kept when the person stops it or it is paused, and for "transcribe again"', async () => {
    const computer = new Computer()
    computer.words = async (order, told) => {
      await tell(told, [start('run'), TEXT[0], piece(0, 4_000, '하나.@0-3900')])
      return forever(told)
    }
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.nextMs).toBe(4_000))
    await doc.stopHearing()
    await rest()
    expect(computer.letGo).toEqual([])
    await doc.hearAgain('en')
    await rest()
    expect(computer.letGo).toEqual([])
    await doc.close()
  })
})
