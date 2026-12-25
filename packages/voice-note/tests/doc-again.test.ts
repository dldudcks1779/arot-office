/**
 * "Transcribe again" and what a person does with it: until the new text is in a file, the old one
 * is there to go back to, whatever happens in between. The app is ended after each thing it writes.
 */
import { describe, expect, it, vi } from 'vitest'

import {
  alikeGroups,
  draftOf,
  mergeSpeakers,
  NoteDoc,
  renameSpeaker,
  replaceTurnText,
  withRedo,
  type HearingOrder,
  type HearingTold,
  type NoteHost,
  type VoiceNote,
} from '../src/index'
import { Computer, forever, PATH, rest, tell } from './computer'
import { piece, start, voices } from './heard-helpers'

// An end for what never comes, not a measure: each of these runs a note many times.
vi.setConfig({ testTimeout: 60_000 })

const said = (note: VoiceNote): string => note.transcript.turns.map(({ text }) => text).join(' ')
const OLD = '하나. 둘.'
const NEW = 'wrong. language.'

/** An app that can be ended: from then on nothing it does reaches the disk. */
class Ended extends Computer {
  /** How many more things it writes. */
  left = Infinity
  written = 0
  override host(): NoteHost {
    const host = super.host()
    const died = () => {
      this.written++
      return this.left-- <= 0
    }
    const ending = <T extends object>(parts: T, names: readonly string[]): T =>
      Object.fromEntries(
        Object.entries(parts).map(([name, part]) => [
          name,
          names.includes(name)
            ? (...args: unknown[]) =>
                died()
                  ? name === 'writeNote'
                    ? undefined
                    : new Promise(() => {})
                  : (part as (...args: unknown[]) => unknown)(...args)
            : part,
        ]),
      ) as T
    return {
      ...host,
      files: ending(host.files, ['write']),
      folders: ending(host.folders, [
        ...['create', 'writeNote', 'addHeard', 'removeHeard', 'adoptRedo', 'writeDraft'],
        ...['removeDraft', 'removeText', 'soundIsSaved'],
      ]),
    }
  }
  /** What is on the disk now, seen by an app that is started anew. */
  async openedAgain(): Promise<NoteDoc> {
    await rest()
    this.left = Infinity
    return this.open()
  }
}

interface Case {
  /** The note has a file with the old text in it. */
  saved: boolean
  /** Another recording was added, and written down as well. */
  added?: boolean
}
const CASES: [string, Case][] = [
  ['without a file', { saved: false }],
  ['with a file', { saved: true }],
  ['with a recording that was added', { saved: false, added: true }],
  ['with a file, and a recording that was added', { saved: true, added: true }],
]
const lengthOf = ({ added }: Case) => (added ? 20_000 : 10_000)
const oldOf = ({ added }: Case) => (added ? `${OLD} ${OLD}` : OLD)
const newOf = ({ added }: Case) => (added ? `${NEW} ${NEW}` : NEW)

const words = (first: string, second: string, whole: number) =>
  Array.from({ length: whole / 10_000 }, (_, i) => i * 10_000)
    .map((at) => `${first}@${at}-${at + 4900} ${second}@${at + 5000}-${at + 9900}`)
    .join(' ')

/** A note that was written down, and then again; the page has all of it and has not said so yet. */
async function heardAgain(of: Case, compares = false) {
  const computer = new Ended()
  if (!compares) computer.cannotCompare = true
  computer.words = (order, told) => {
    const again = order.file === 'redo.json'
    const whole = order.durationMs
    const run = again ? 'again' : `run${order.fromMs}`
    const speaking = voices(words('1', '2', whole))
    const text = again ? words('wrong.', 'language.', whole) : words('하나.', '둘.', whole)
    const from = again ? 0 : order.fromMs
    const inside = text.split(' ').filter((word) => Number(/@(\d+)/.exec(word)![1]) >= from)
    return tell(told, [start(run, from), speaking, piece(from, whole, inside.join(' '))])
  }
  let doc = await computer.open()
  doc.goOn()
  await rest()
  if (of.saved) await doc.save(draftOf(doc.saved), PATH)
  if (of.added) {
    await doc.recordMore((onto) => {
      const createdAt = '2026-12-21T06:00:00.000Z'
      computer.folders.set('more', {
        note: { ...onto, kind: 'append', createdAt, savedPath: null },
      })
      return Promise.resolve('more')
    })
    await doc.reload()
    doc.goOn()
  }
  await rest()
  expect(said(doc.now)).toBe(oldOf(of))
  await doc.close()
  doc = await computer.open()
  doc.goOn()
  await rest()
  await doc.hearAgain('en')
  await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(lengthOf(of)))
  await rest()
  const old = doc.now
  const taken = withRedo(old, doc.redo!)
  expect(said(taken)).toBe(newOf(of))
  return { computer, doc, old, taken }
}
type Page = Awaited<ReturnType<typeof heardAgain>>

/** What a page does as soon as it has all of a redo. Whatever the person does next comes after it. */
const taking = (doc: NoteDoc): void =>
  void doc.keepDraft(draftOf(withRedo(doc.now, doc.redo!)), true)

const GIVEN_UP: [string, (page: Page) => Promise<unknown>][] = [
  ['undone at once', ({ doc }) => (taking(doc), doc.dropDraft())],
  ['not saved, at once', ({ doc }) => (taking(doc), doc.close())],
  [
    'undone later',
    async ({ doc, taken }) => {
      await doc.keepDraft(draftOf(taken), true)
      doc.goOn()
      await doc.dropDraft()
    },
  ],
  [
    'not saved, later',
    async ({ doc, taken }) => {
      await doc.keepDraft(draftOf(taken), true)
      await doc.close()
    },
  ],
  [
    'undone to a text with corrections, which is not saved',
    async ({ doc, old, taken }) => {
      await doc.keepDraft(draftOf(taken), true)
      const id = old.transcript.turns[0]!.id
      await doc.keepDraft(draftOf(replaceTurnText(old, id, '하나!')), true)
      expect(said(doc.now)).toContain('하나!')
      await doc.close()
    },
  ],
]

describe.each(CASES)('a text heard again, of a note %s', (_, of) => {
  it.each(GIVEN_UP)('is gone for good when it is %s', async (_how, giveUp) => {
    const page = await heardAgain(of)
    await giveUp(page)
    await rest()
    if (page.computer.folders.size > 0) await page.doc.close()
    const next = await page.computer.openedAgain()
    expect([said(next.now), next.edited, next.redo]).toEqual([oldOf(of), null, null])
  })

  // With an added recording the same is done, only in another folder: the last ones tell enough.
  const dying = of.added ? GIVEN_UP.slice(-2) : GIVEN_UP
  it.each(dying)('leaves the old one wherever the app dies: %s', async (_how, giveUp) => {
    for (let after = 0, died = true; died; after++) {
      const page = await heardAgain(of)
      const { computer } = page
      computer.left = after
      const work = giveUp(page).then(() => (died = false))
      await Promise.race([work, rest()])
      await rest()
      const next = await computer.openedAgain()
      expect([after, said(next.saved)]).toEqual([after, oldOf(of)])
      expect([oldOf(of), newOf(of)]).toContain(said(next.now).replace('하나!', '하나.'))
      // Asked whether to bring it back, the person says no.
      if (next.edited) await next.dropDraft()
      // Nobody has said anything about one that was not even kept.
      if (next.redo) {
        next.goOn()
        taking(next)
      }
      await next.close()
      const last = await computer.openedAgain()
      expect([said(last.now), last.edited, last.redo]).toEqual([oldOf(of), null, null])
      expect(after).toBeLessThan(40)
    }
  })

  it('is the note’s text once it is saved, and never without a text before', async () => {
    for (let after = 0, died = true; died; after++) {
      const { computer, doc, taken } = await heardAgain(of)
      await doc.keepDraft(draftOf(taken), true)
      computer.left = after
      const work = doc.save(draftOf(taken), PATH, true).then(() => (died = false))
      await Promise.race([work, rest()])
      await rest()
      const next = await computer.openedAgain()
      // Whichever is asked for, the file or what lies beside it, nothing else comes out.
      expect(said(next.now)).toBe(newOf(of))
      expect([oldOf(of), newOf(of)]).toContain(said(next.saved))
      expect(next.redo).toBeNull()
      if (!died) expect([said(next.saved), next.edited]).toEqual([newOf(of), null])
      expect(after).toBeLessThan(40)
    }
  })

  it('leaves the old one to be saved after an undo', async () => {
    const { computer, doc, old, taken } = await heardAgain(of)
    await doc.keepDraft(draftOf(taken), true)
    await doc.save(draftOf(old), PATH, true)
    await doc.close()
    expect(said(await computer.inFile())).toBe(oldOf(of))
    const next = await computer.openedAgain()
    expect([said(next.now), next.edited, next.redo]).toEqual([oldOf(of), null, null])
    expect(computer.folders.size).toBe(0)
  })

  it('comes back with the changes after a crash, and is not taken twice', async () => {
    const { computer, doc, taken } = await heardAgain(of)
    const corrected = replaceTurnText(taken, taken.transcript.turns[0]!.id, 'right.')
    await doc.keepDraft(draftOf(corrected), true)
    await doc.close({ keepDrafts: true })
    const next = await computer.openedAgain()
    expect(said(next.now)).toBe(newOf(of).replace('wrong.', 'right.'))
    expect(next.redo).toBeNull()
    expect(next.heardNow?.run).toBe('again')
    await next.save(draftOf(next.now), PATH)
    await next.close()
    expect(said(await computer.inFile())).toBe(newOf(of).replace('wrong.', 'right.'))
    expect(computer.folders.size).toBe(0)
  })
})

describe('a text heard again that no page has told of', () => {
  it.each<[string, (page: Page, changed: VoiceNote) => Promise<unknown>]>([
    [
      'another change is undone',
      async ({ doc }, changed) => {
        await doc.keepDraft(draftOf(changed), false)
        await doc.dropDraft()
        await doc.close()
      },
    ],
    [
      'another change is undone at once',
      async ({ doc }) => {
        doc.dirty = true
        await doc.dropDraft()
        await doc.close()
      },
    ],
    [
      'another change is not saved',
      async ({ doc }) => {
        doc.dirty = true
        await doc.close()
      },
    ],
    [
      'the note is saved without it',
      async ({ doc, old }) => {
        await doc.save(draftOf(old), PATH)
        doc.dirty = false
        await doc.close()
      },
    ],
  ])('is still there when %s', async (_, happens) => {
    const page = await heardAgain({ saved: true })
    const id = page.old.transcript.turns[0]!.id
    await happens(page, replaceTurnText(page.old, id, '하나!'))
    const next = await page.computer.openedAgain()
    expect([said(next.now), next.edited]).toEqual([OLD, null])
    expect(said(withRedo(next.now, next.redo!))).toBe(NEW)
  })

  it('is none when nobody says a word, as before', async () => {
    const computer = new Computer()
    computer.words = (order, told) =>
      tell(told, [start(order.file), voices(''), piece(0, 10_000, '')])
    const doc = await computer.open()
    doc.goOn()
    await rest()
    await doc.save(draftOf(doc.saved), PATH)
    await doc.hearAgain('en')
    await vi.waitFor(() => expect(computer.orders).toHaveLength(2))
    await rest()
    expect(doc.redo).toBeNull()
    await doc.close()
    expect(computer.folders.size).toBe(0)
  })
})

describe('a recording that is added after a text was heard again', () => {
  const withMore = async () => {
    const page = await heardAgain({ saved: false })
    const { computer, doc, taken } = page
    await doc.keepDraft(draftOf(taken), true)
    await doc.recordMore((onto) => {
      const createdAt = '2026-12-21T06:00:00.000Z'
      computer.folders.set('more', {
        note: { ...onto, kind: 'append', createdAt, savedPath: null },
      })
      return Promise.resolve('more')
    })
    await doc.reload()
    return page
  }

  it('keeps the text the person saw, and saves it with the recording', async () => {
    const { computer, doc } = await withMore()
    expect(said(doc.now)).toBe(NEW)
    doc.goOn()
    await rest()
    expect(said(doc.now)).toBe(`${NEW} ${OLD}`)
    await doc.save(draftOf(doc.now), PATH)
    expect(said(await computer.inFile())).toBe(`${NEW} ${OLD}`)
  })

  it('goes back to the old one with [Don’t save], also once the recording is discarded', async () => {
    const { computer, doc } = await withMore()
    await doc.close()
    const next = await computer.openedAgain()
    expect([said(next.now), next.redo]).toEqual([OLD, null])
    await computer.host().folders.removeText('more')
    const last = await computer.openedAgain()
    expect([said(last.now), last.edited, last.redo]).toEqual([OLD, null, null])
  })

  it('is discarded alone', async () => {
    const { computer, doc } = await withMore()
    const host = computer.host()
    const discard = (name: string) => Promise.resolve(void computer.folders.delete(name))
    const again = await new NoteDoc({ ...host, folders: { ...host.folders, discard } }).load({
      session: 'first',
    })
    await doc.close({ keepDrafts: true })
    await again.discardRecording('more')
    expect([said(again.now), said(again.saved), again.redo]).toEqual([NEW, OLD, null])
    again.dirty = true
    await again.close()
    const last = await computer.openedAgain()
    expect([said(last.now), last.edited, last.redo]).toEqual([OLD, null, null])
  })
})

describe('the rest of a redo', () => {
  it('is turned down also when the disk did not take the draft that told of it', async () => {
    const { computer, doc, taken } = await heardAgain({ saved: true })
    const { folders } = doc['host']
    vi.spyOn(folders, 'writeDraft').mockRejectedValue(new Error('no space'))
    await expect(doc.keepDraft(draftOf(taken), true)).rejects.toThrow('no space')
    await doc.close()
    const next = await computer.openedAgain()
    expect([said(next.now), next.edited, next.redo]).toEqual([OLD, null, null])
  })

  it('asks who is one person when the old text is in no file only after the save', async () => {
    const { computer, doc, taken } = await heardAgain({ saved: false }, true)
    const before = computer.compared
    await doc.keepDraft(draftOf(taken), true)
    await rest()
    expect(computer.compared).toBe(before)
    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [[1, 2]] }])
    await doc.save(draftOf(taken), PATH, true)
    // As the app does once it is saved.
    doc.dirty = false
    await rest()
    expect(computer.compared).toBe(before + 1)
    expect((await computer.inFile()).transcript.alikeRuns).toContain('again')
  })

  it.each<[string, (page: Page) => Promise<unknown>]>([
    ['undone', ({ doc }) => doc.dropDraft()],
    ['undone, and that was saved', ({ doc, old }) => doc.save(draftOf(old), PATH)],
  ])('asks who is one person when it was %s, and redone', async (_, undo) => {
    const page = await heardAgain({ saved: true }, true)
    const { computer, doc, taken } = page
    // The person is faster than the engine.
    computer.compare = forever
    await doc.keepDraft(draftOf(taken), true)
    await rest()
    expect(computer.comparing).toBe(1)
    await undo(page)
    await rest()
    expect([said(doc.now), computer.comparing, computer.folders.size]).toEqual([OLD, 0, 0])

    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [[1, 2]] }])
    await doc.keepDraft(draftOf(taken), false)
    await rest()
    expect(doc.now.transcript.alikeRuns).toContain('again')
    // Asked once, whatever else is changed.
    const before = computer.compared
    await doc.keepDraft(draftOf(doc.now), false)
    await rest()
    expect(computer.compared).toBe(before)
    await doc.save(draftOf(doc.now), PATH)
    doc.dirty = false
    await doc.close()
    expect([said(await computer.inFile()), computer.folders.size]).toEqual([NEW, 0])
  })

  it('goes back to a text that was stopped halfway, which can be gone on with', async () => {
    const computer = new Computer()
    computer.cannotCompare = true
    computer.words = (order, told) =>
      order.file === 'redo.json'
        ? tell(told, [
            start('again'),
            voices('1@0-10000'),
            piece(0, 10_000, 'wrong.@0-4900 language.@5000-9900'),
          ])
        : order.known === 'nothing'
          ? tell(told, [start('run'), voices('1@0-10000'), piece(0, 5000, '하나.@0-4900')]).then(
              () => new Promise((done) => told.signal.addEventListener('abort', () => done())),
            )
          : tell(told, [piece(5000, 10_000, '둘.@5000-9900')])
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(said(doc.saved)).toBe('하나.'))
    await doc.stopHearing()
    await doc.hearAgain('en')
    await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
    await doc.keepDraft(draftOf(withRedo(doc.now, doc.redo!)), true)
    await doc.dropDraft()
    expect(doc.hearing.state).toEqual({ kind: 'stopped' })
    expect(said(doc.now)).toBe('하나.')
    await doc.goOnHearing()
    await vi.waitFor(() => expect(said(doc.now)).toBe(OLD))
  })

  it('does not take the text of the first for that of a second one that was undone', async () => {
    const { computer, doc, old, taken } = await heardAgain({ saved: false })
    await doc.keepDraft(draftOf(taken), true)
    computer.words = (_order, told) =>
      tell(told, [start('third'), voices('1@0-10000'), piece(0, 10_000, '셋째.@0-9900')])
    await doc.hearAgain('ja')
    await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
    await doc.keepDraft(draftOf(withRedo(taken, doc.redo!)), true)
    // Back to the text of the first, with something else changed in it.
    await doc.keepDraft(draftOf(mergeSpeakers(taken, 'again-s2', 'again-s1')), true)
    await doc.close({ keepDrafts: true })
    const next = await computer.openedAgain()
    expect([said(next.now), next.redo]).toEqual([NEW, null])
    expect(said(next.saved)).toBe(said(old))
  })
})

/**
 * More than one result in one opening: whatever was heard or answered belongs to the one it was
 * ordered for, and the text the person has says which of them is the note's.
 */
describe('one result after another', () => {
  // A and B are one person. Every result numbers A, B and C in another way.
  const NUMBERS: Record<string, readonly [number, number, number]> = {
    old: [1, 2, 3],
    one: [1, 2, 3],
    two: [2, 3, 1],
  }
  const saidBy = (run: string) => `${run}A. ${run}B. ${run}C.`
  const asked = (note: VoiceNote) =>
    alikeGroups(note).map((group) =>
      group.map((id) => note.transcript.turns.find(({ speaker }) => speaker === id)?.text).sort(),
    )

  /** A saved note that was heard as `old`; `again` hears the next one and the page takes it. */
  async function several() {
    const computer = new Computer()
    const runs = ['old', 'one', 'two']
    computer.words = (_order, told) => {
      const run = runs.shift()!
      const [a, b, c] = NUMBERS[run]!
      return tell(told, [
        start(run),
        voices(`${a}@0-3000 ${b}@3000-6000 ${c}@6000-10000`),
        piece(0, 10_000, `${run}A.@0-2900 ${run}B.@3000-5900 ${run}C.@6000-9900`),
      ])
    }
    /** Answers the comparison that is going on, truly. */
    let answer: (() => Promise<void>) | null = null
    computer.compare = (told) =>
      new Promise((done) => {
        const { stretches } = computer.orders.at(-1)!
        const at = (ms: number) => stretches!.find(({ startMs }) => startMs === ms)!.voice
        const groups = [[at(0), at(3000)]]
        answer = async () => {
          answer = null
          await tell(told, [{ kind: 'alike', groups }])
          done()
        }
        told.signal.addEventListener('abort', () => done())
      })
    const doc = await computer.open()
    doc.goOn()
    await rest()
    await doc.save(draftOf(doc.saved), PATH)
    doc.dirty = false
    await rest()
    const again = async () => {
      await doc.hearAgain('en')
      await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
      await rest()
      const taken = withRedo(doc.now, doc.redo!)
      await doc.keepDraft(draftOf(taken), true)
      await rest()
      return taken
    }
    const answered = async () => {
      while (answer) {
        await answer()
        await rest()
      }
    }
    return { computer, doc, again, answered }
  }

  it('never reads the answer for one with the numbers of another', async () => {
    const { computer, doc, again, answered } = await several()
    const old = doc.now
    const one = await again()
    // Undone and redone before its voices were compared.
    await doc.dropDraft()
    expect(said(doc.now)).toBe(said(old))
    await doc.keepDraft(draftOf(one), false)
    await again()
    expect([said(doc.now), computer.comparing]).toEqual([saidBy('two'), 1])
    await doc.keepDraft(draftOf(one), false)
    await answered()
    expect(said(doc.now)).toBe(saidBy('one'))
    expect(asked(doc.now)).toEqual([['oneA.', 'oneB.']])
    await doc.save(draftOf(doc.now), PATH)
    doc.dirty = false
    await doc.close()
    expect(asked(await computer.inFile())).toEqual([['oneA.', 'oneB.']])
    expect(computer.folders.size).toBe(0)
  })

  it('does so neither when the new one could not become the note’s result at first', async () => {
    const { computer, doc, again, answered } = await several()
    computer.adoptFails = true
    const one = await again()
    await doc.dropDraft()
    await rest()
    expect([said(doc.now), computer.comparing]).toEqual([saidBy('old'), 1])
    await doc.keepDraft(draftOf(one), false)
    await answered()
    expect(asked(doc.now)).toEqual([['oneA.', 'oneB.']])
  })

  it('still asks about the old text when the new one is undone, at once or later', async () => {
    for (const later of [false, true]) {
      const { computer, doc, again, answered } = await several()
      expect(computer.comparing).toBe(1)
      await again()
      if (later) await rest()
      await doc.dropDraft()
      await rest()
      await answered()
      expect(said(doc.now)).toBe(saidBy('old'))
      expect(asked(doc.now)).toEqual([['oldA.', 'oldB.']])
      expect(asked(await computer.inFile())).toEqual([['oldA.', 'oldB.']])
    }
  })

  it('still asks about the new text of the file when an undo of it is not saved', async () => {
    const { computer, doc, again, answered } = await several()
    const old = doc.now
    const one = await again()
    await doc.save(draftOf(one), PATH, true)
    await doc.keepDraft(draftOf(old), false)
    await rest()
    await doc.close()
    const next = await computer.open()
    next.goOn()
    await rest()
    await answered()
    expect(asked(next.now)).toEqual([['oneA.', 'oneB.']])
  })
})

describe('a text that waits where it was stopped', () => {
  /** A saved note whose redo was undone and redone; then more was recorded, and that is stopped. */
  async function stoppedInWhatWasAdded() {
    const page = await heardAgain({ saved: true })
    const { computer, doc, taken } = page
    await doc.keepDraft(draftOf(taken), true)
    await doc.dropDraft()
    await doc.keepDraft(draftOf(taken), false)
    await doc.save(draftOf(taken), PATH)
    doc.dirty = false
    await doc.recordMore((onto) => {
      const createdAt = '2026-12-21T06:00:00.000Z'
      computer.folders.set('more', {
        note: { ...onto, kind: 'append', createdAt, savedPath: null },
      })
      return Promise.resolve('more')
    })
    await doc.reload()
    computer.words = async (_order, told) => {
      const half = piece(10_000, 15_000, '셋.@10000-14900')
      await tell(told, [start('third', 10_000), voices('1@0-20000'), half])
      return forever(told)
    }
    doc.goOn()
    await vi.waitFor(() => expect(said(doc.now)).toBe(`${NEW} 셋.`))
    await doc.stopHearing()
    return page
  }

  it('waits on when a word is corrected, also at the next opening', async () => {
    const { computer, doc } = await stoppedInWhatWasAdded()
    const { turns } = doc.now.transcript
    await doc.keepDraft(draftOf(replaceTurnText(doc.now, turns[0]!.id, 'right.')), false)
    expect(doc.hearing.state).toEqual({ kind: 'stopped' })
    await doc.save(draftOf(doc.now), PATH)
    doc.dirty = false
    await rest()
    expect(doc.hearing.state).toEqual({ kind: 'stopped' })
    expect((await computer.inFile()).transcript.state).toBe('stopped')
    await doc.close()
    const orders = computer.orders.length
    const next = await computer.openedAgain()
    next.goOn()
    await rest()
    expect([next.hearing.state, computer.orders.length]).toEqual([{ kind: 'stopped' }, orders])
  })

  /** The old text was stopped halfway, heard again, and the new one is taken; `isSaved`: into the file. */
  async function halfBefore(speaking: string, { isSaved = true } = {}) {
    const computer = new Ended()
    computer.compare = forever
    const heard = (order: HearingOrder, told: HearingTold) => {
      if (order.file === 'redo.json') {
        const all = piece(0, 10_000, 'wrong.@0-4900 language.@5000-9900')
        return tell(told, [start('again'), voices(speaking), all])
      }
      if (order.fromMs > 0) {
        const rest = piece(order.fromMs, 10_000, '둘.@5000-9900')
        return tell(told, [start('rest', order.fromMs), voices(speaking), rest])
      }
      const half = piece(0, 5000, '하나.@0-4900')
      return tell(told, [start('run'), voices(speaking), half]).then(() => forever(told))
    }
    computer.words = heard
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(said(doc.saved)).toBe('하나.'))
    await doc.stopHearing()
    await doc.save(draftOf(doc.saved), PATH)
    const old = doc.now
    await doc.hearAgain('en')
    await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
    const taken = withRedo(old, doc.redo!)
    await doc.keepDraft(draftOf(taken), true)
    if (!isSaved) return { computer, doc, old }
    await doc.save(draftOf(taken), PATH, true)
    doc.dirty = false
    await rest()
    expect(said(await computer.inFile())).toBe(NEW)
    return { computer, doc, old }
  }

  it.each([
    ['one voice', '1@0-10000'],
    ['two voices, not compared yet', '1@0-5000 2@5000-10000'],
  ])('is alone in the note and in its file when it comes back (%s)', async (_, speaking) => {
    const { computer, doc, old } = await halfBefore(speaking)
    await doc.keepDraft(draftOf(old), false)
    expect([said(doc.now), doc.hearing.state]).toEqual(['하나.', { kind: 'stopped' }])
    await doc.save(draftOf(old), PATH)
    doc.dirty = false
    await rest()
    expect(doc.hearing.state).toEqual({ kind: 'stopped' })
    expect([said(doc.now), said(await computer.inFile())]).toEqual(['하나.', '하나.'])
    await doc.goOnHearing()
    await vi.waitFor(() => expect(said(doc.now)).toBe(OLD))
    await rest()
    expect(said(await computer.inFile())).toBe(OLD)
  })

  it('is alone as well after a crash, and goes on from where it was', async () => {
    const { computer, doc, old } = await halfBefore('1@0-5000 2@5000-10000')
    await doc.keepDraft(draftOf(old), false)
    await doc.close({ keepDrafts: true })
    const next = await computer.openedAgain()
    next.goOn()
    await rest()
    expect([said(next.now), said(next.saved)]).toEqual(['하나.', NEW])
    expect(next.hearing.state).toEqual({ kind: 'stopped' })
    await next.goOnHearing()
    await vi.waitFor(() => expect(said(next.now)).toBe(OLD))
    expect(said(next.saved)).toBe(NEW)
  })

  it('opens and waits also while the disk takes no writes', async () => {
    const { computer, doc, old } = await halfBefore('1@0-5000 2@5000-10000')
    await doc.keepDraft(draftOf(old), false)
    await doc.close({ keepDrafts: true })
    // The app ended before the stop was noted down.
    for (const { note } of computer.folders.values()) delete note.stopped
    const host = computer.host()
    const full = vi.spyOn(host.folders, 'writeNote').mockRejectedValue(new Error('no space'))
    const next = await new NoteDoc(host).load({ path: PATH })
    next.goOn()
    await rest()
    expect(full).toHaveBeenCalled()
    expect([said(next.now), said(next.saved)]).toEqual(['하나.', NEW])
    expect(next.hearing.state).toEqual({ kind: 'stopped' })
    full.mockRestore()
    await next.goOnHearing()
    await vi.waitFor(() => expect(said(next.now)).toBe(OLD))
  })

  it('waits after [Stop] also when the disk does not take that', async () => {
    const computer = new Computer()
    computer.words = async ({ durationMs }, told) => {
      await tell(told, [start('run'), voices(`1@0-${durationMs}`), piece(0, 5000, '하나.@0-4900')])
      await forever(told)
    }
    const doc = await computer.open()
    doc.goOn()
    await rest()
    vi.spyOn(doc['host'].folders, 'writeNote').mockRejectedValueOnce(new Error('no space'))
    await expect(doc.stopHearing()).rejects.toThrow('no space')
    expect([said(doc.now), doc.hearing.state]).toEqual(['하나.', { kind: 'stopped' }])
  })

  it.each<[string, ('writeDraft' | 'writeNote')[]]>([
    ['the draft', ['writeDraft']],
    ['anything', ['writeDraft', 'writeNote']],
  ])('waits after an undo also when the disk did not take %s at first', async (_, failing) => {
    const { doc, old } = await halfBefore('1@0-10000', { isSaved: false })
    const { folders } = doc['host']
    // A name was changed before, so the undo does not go back to what is saved.
    const { id } = old.transcript.speakers[0]!
    const undone = draftOf(renameSpeaker(old, id, '김'))
    for (const name of failing) {
      vi.spyOn(folders, name).mockRejectedValueOnce(new Error('no space'))
    }
    await expect(doc.keepDraft(undone, false)).rejects.toThrow('no space')
    expect([said(doc.now), doc.hearing.state]).toEqual(['하나.', { kind: 'stopped' }])
    // As the page does until it is taken.
    await doc.keepDraft(undone, false)
    await rest()
    expect([said(doc.now), doc.hearing.state]).toEqual(['하나.', { kind: 'stopped' }])
    await doc.goOnHearing()
    await vi.waitFor(() => expect(said(doc.now)).toBe(OLD))
  })
})
