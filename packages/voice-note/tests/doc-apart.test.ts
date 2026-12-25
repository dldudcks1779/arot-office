/**
 * A recording that was added to a saved note is opened alone while the file of the note is away,
 * and is written down there. Then the file comes back, and both are one note again.
 */
import { expect, it } from 'vitest'

import { draftOf, NoteDoc, replaceTurnText, type VoiceNote } from '../src/index'
import { Computer, forever, PATH, rest, tell } from './computer'
import { piece, start, voices } from './heard-helpers'

const NOTE_MS = 10_000
const HALF_MS = 5_000

/** Every word says what sound it is in, and where: `note5000.`, `more0.` */
const wordAt = (atMs: number, isAlone: boolean): string =>
  isAlone ? `more${atMs}.` : atMs < NOTE_MS ? `note${atMs}.` : `more${atMs - NOTE_MS}.`

const said = (note: VoiceNote): string[] => note.transcript.turns.map(({ text }) => text)
/** What stands in the text at each time in the sound the note had before. */
const saidInNote = ({ transcript }: VoiceNote): [number, string][] =>
  transcript.turns
    .flatMap(({ words }) => words)
    .filter(({ startMs }) => startMs < NOTE_MS)
    .map(({ startMs, text }) => [startMs, text])

/** The note is written down to its half, or to `halfMs`; `more` was added to it and is written down alone. */
async function writtenApart({
  addedMs,
  isStopped,
  halfMs = HALF_MS,
}: {
  addedMs: number
  isStopped: boolean
  halfMs?: number
}) {
  const computer = new Computer()
  computer.cannotCompare = true
  computer.lengths.more = addedMs
  let runs = 0
  let untilMs = halfMs
  let isAlone = false
  computer.words = async (order, told) => {
    const { fromMs, durationMs } = order
    if (order.known === 'nothing') {
      await tell(told, [start(`run${++runs}`, fromMs), voices(`1@0-${durationMs}`)])
    }
    for (let at = fromMs; at < Math.min(durationMs, untilMs); at += 5000) {
      const endMs = Math.min(durationMs, at + 5000)
      await tell(told, [piece(at, endMs, `${wordAt(at, isAlone)}@${at}-${endMs - 100}`)])
    }
    if (untilMs < durationMs) await forever(told)
  }

  const doc = await computer.open()
  doc.goOn()
  await rest()
  if (isStopped) await doc.stopHearing()
  await doc.save(draftOf(doc.saved), PATH)
  doc.dirty = false
  await rest()
  expect(said(await computer.inFile())).toEqual(halfMs > 0 ? ['note0.'] : [])
  await doc.recordMore((onto) => {
    const createdAt = '2026-12-21T06:00:00.000Z'
    computer.folders.set('more', { note: { ...onto, kind: 'append', createdAt, savedPath: null } })
    return Promise.resolve('more')
  })
  await doc.close({ keepDrafts: true })

  const file = computer.files.get(PATH)!
  computer.files.delete(PATH)
  untilMs = Infinity
  isAlone = true
  const alone = await new NoteDoc(computer.host()).load({ session: 'more' })
  alone.goOn()
  await rest()
  expect(alone.now.transcript.state).toBe('done')
  /** The file is there again, and the note is opened. */
  const back = async (): Promise<NoteDoc> => {
    await alone.close({ keepDrafts: true })
    computer.files.set(PATH, file)
    isAlone = false
    const note = await computer.open()
    note.goOn()
    await rest()
    return note
  }
  /** From now on no more than this is heard at once. */
  const hearUntil = (ms: number) => {
    untilMs = ms
  }
  return { computer, alone, back, hearUntil }
}

/** A person corrects the first turn. */
const corrected = (doc: NoteDoc): Promise<void> => {
  const { id } = doc.now.transcript.turns[0]!
  return doc.keepDraft(draftOf(replaceTurnText(doc.now, id, 'mine.')), false)
}

it.each([
  ['that was stopped', 4_000, true],
  ['that was not stopped', 4_000, false],
  // Longer than what is written down of the note.
  ['that was stopped', 10_000, true],
  ['that was not stopped', 10_000, false],
])(
  'writes down the other half of a note %s, before a recording of %s ms corrected alone',
  async (_, addedMs, isStopped) => {
    const { computer, alone, back } = await writtenApart({ addedMs, isStopped })
    await corrected(alone)
    const doc = await back()
    if (isStopped) {
      expect(doc.hearing.state).toEqual({ kind: 'stopped' })
      await doc.goOnHearing()
      await rest()
    }
    expect(doc.now.transcript.state).toBe('done')
    expect(saidInNote(doc.now)).toEqual([
      [0, 'note0.'],
      [HALF_MS, 'note5000.'],
    ])
    expect(said(doc.now)).toContain('mine.')
    await doc.save(draftOf(doc.now), PATH)
    const inFile = await computer.inFile()
    expect([said(inFile), inFile.transcript.state]).toEqual([said(doc.now), 'done'])
  },
)

it.each([
  ['the half', HALF_MS],
  ['nothing', 0],
])('hears all of its sound where %s was written down, and nothing corrected', async (_, halfMs) => {
  const { alone, back } = await writtenApart({ addedMs: 10_000, isStopped: false, halfMs })
  expect(said(alone.now)).toEqual(['more0. more5000.'])
  const doc = await back()
  expect(doc.now.transcript.turns.map(({ text }) => text).join(' ')).toBe(
    'note0. note5000. more0. more5000.',
  )
})

it('keeps what it heard itself after both were one again, also after a crash', async () => {
  const { computer, alone, back } = await writtenApart({ addedMs: 10_000, isStopped: false })
  await corrected(alone)
  const doc = await back()
  const text = said(doc.now)
  await doc.close({ keepDrafts: true })
  const orders = computer.orders.length
  const next = await computer.open()
  next.goOn()
  await rest()
  expect(said(next.now)).toEqual(text)
  expect(computer.orders).toHaveLength(orders)
})

it('keeps what it heard of a recording before that was left alone', async () => {
  const computer = new Computer()
  computer.cannotCompare = true
  computer.words = (order, told) => {
    const { fromMs, durationMs } = order
    const text = piece(fromMs, durationMs, `${wordAt(fromMs, false)}@${fromMs}-${durationMs - 100}`)
    return tell(told, [start(`run${fromMs}`, fromMs), voices(`1@0-${durationMs}`), text])
  }
  const doc = await computer.open()
  doc.goOn()
  await rest()
  await doc.save(draftOf(doc.saved), PATH)
  await doc.recordMore((onto) => {
    const createdAt = '2026-12-21T06:00:00.000Z'
    computer.folders.set('more', { note: { ...onto, kind: 'append', createdAt, savedPath: null } })
    return Promise.resolve('more')
  })
  await doc.reload()
  doc.goOn()
  await rest()
  await corrected(doc)
  await doc.close({ keepDrafts: true })
  // Opened alone, its changes come apart from those of the note, and then together again.
  const file = computer.files.get(PATH)!
  computer.files.delete(PATH)
  const alone = await new NoteDoc(computer.host()).load({ session: 'more' })
  expect(said(alone.now)).toEqual(['more0.'])
  await alone.close({ keepDrafts: true })
  computer.files.set(PATH, file)
  const orders = computer.orders.length
  const next = await computer.open()
  next.goOn()
  await rest()
  expect([said(next.now), said(next.saved)]).toEqual([
    ['mine.', 'more0.'],
    ['note0.', 'more0.'],
  ])
  expect(computer.orders).toHaveLength(orders)
})

it('hears a recording anew that was heard inside the note before it stood alone', async () => {
  const computer = new Computer()
  computer.cannotCompare = true
  let canHear = false
  let isAlone = false
  computer.words = async ({ fromMs, durationMs, known }, told) => {
    if (!canHear) return forever(told)
    if (known === 'nothing') await tell(told, [start('run', fromMs), voices(`1@0-${durationMs}`)])
    for (let at = fromMs; at < durationMs; at += 5000) {
      await tell(told, [piece(at, at + 5000, `${wordAt(at, isAlone)}@${at}-${at + 4900}`)])
    }
  }
  const doc = await computer.open()
  doc.goOn()
  await rest()
  await doc.save(draftOf(doc.saved), PATH)
  await doc.recordMore((onto) => {
    const createdAt = '2026-12-21T06:00:00.000Z'
    computer.folders.set('more', { note: { ...onto, kind: 'append', createdAt, savedPath: null } })
    return Promise.resolve('more')
  })
  canHear = true
  await doc.reload()
  doc.goOn()
  await rest()
  expect(said(doc.now).join(' ')).toBe('note0. note5000. more0. more5000.')
  await doc.close()

  computer.files.delete(PATH)
  isAlone = true
  const alone = await new NoteDoc(computer.host()).load({ session: 'more' })
  alone.goOn()
  await rest()
  expect(said(alone.now).join(' ')).toBe('more0. more5000.')
})

it('leaves the text of the note when a recording alone was half written down again', async () => {
  const { computer, alone, back, hearUntil } = await writtenApart({
    addedMs: 10_000,
    isStopped: false,
  })
  hearUntil(HALF_MS)
  await alone.hearAgain('en')
  await rest()
  hearUntil(Infinity)
  const doc = await back()
  expect(doc.now.transcript.state).toBe('done')
  await doc.save(draftOf(doc.now), PATH)
  expect(saidInNote(await computer.inFile())).toEqual([
    [0, 'note0.'],
    [HALF_MS, 'note5000.'],
  ])
})

it('has no word of the recording in the note after it was half written down again', async () => {
  const { computer, alone, back, hearUntil } = await writtenApart({
    addedMs: 10_000,
    isStopped: true,
  })
  await corrected(alone)
  hearUntil(HALF_MS)
  const doc = await back()
  await doc.hearAgain('en')
  await rest()
  await doc.save(draftOf(doc.now), PATH)
  doc.dirty = false
  await doc.close()
  const next = await computer.open()
  next.goOn()
  await rest()
  await next.stopHearing()
  await rest()
  expect(saidInNote(await computer.inFile())).toEqual([[0, 'note0.']])
  expect(next.hearing.state).toEqual({ kind: 'stopped' })
})
