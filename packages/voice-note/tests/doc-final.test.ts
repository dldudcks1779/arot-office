/** Writing down that must not go on by itself, and changes that are in the file already. */
import { describe, expect, it, vi } from 'vitest'
import { draftOf, renameSpeaker } from '../src/index'
import { Computer, forever, PATH, rest, TEXT, tell } from './computer'
import { start } from './heard-helpers'

/** An engine that dies as soon as it begins. */
function deadly(): Computer {
  const computer = new Computer()
  computer.words = () => Promise.reject(new Error('died'))
  computer.isFinal = true
  return computer
}

describe('an end that is final', () => {
  it('is asked about when the note is opened again, and gone on with when the person says so', async () => {
    const computer = deadly()
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(doc.hearing.state.kind).toBe('failed'))
    await doc.close()

    const again = await computer.open()
    again.goOn()
    await rest()
    expect(again.hearing.state).toEqual({ kind: 'stopped' })
    expect(computer.orders).toHaveLength(1)
    computer.words = new Computer().words
    await again.goOnHearing()
    await vi.waitFor(() => expect(again.saved.transcript.state).toBe('done'))
    expect(computer.orders.filter(({ alike }) => alike !== 'only')).toHaveLength(2)
  })

  it('holds for "transcribe again" as well, and the old text stays', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.state).toBe('done'))
    await doc.save(draftOf(doc.saved), PATH)
    await rest()
    computer.isFinal = true
    computer.words = async (_, told) => {
      await tell(told, [start('again')])
      throw new Error('died')
    }
    await doc.hearAgain('en')
    await vi.waitFor(() => expect(doc.hearing.state.kind).toBe('failed'))
    await doc.close({ keepDrafts: true })
    const asked = computer.orders.length

    const again = await computer.open()
    again.goOn()
    await rest()
    expect(again.hearing.state).toEqual({ kind: 'stopped' })
    expect(again.saved.transcript).toMatchObject({ state: 'done', nextMs: 10_000 })
    expect(computer.orders).toHaveLength(asked)
    computer.words = (_, told) => tell(told, TEXT)
    await again.goOnHearing()
    await vi.waitFor(() => expect(again.redo?.nextMs).toBe(10_000))
    expect(computer.orders).toHaveLength(asked + 1)
  })

  it('is not what happens to a note that was only closed, nor without a word from the engine', async () => {
    const computer = new Computer()
    computer.words = (_, told) => forever(told)
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(computer.orders).toHaveLength(1))
    await doc.close()
    const failing = await computer.open()
    computer.words = () => Promise.reject(new Error('the disk is full'))
    failing.goOn()
    await vi.waitFor(() => expect(failing.hearing.state.kind).toBe('failed'))
    await failing.close()
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.orders).toHaveLength(3))
  })
})

describe('changes that were kept', () => {
  it('are forgotten when the app died after they were written into the file', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    await doc.save(draftOf(doc.saved), PATH)
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.state).toBe('done'))
    await rest()
    const draft = draftOf(renameSpeaker(doc.saved, 'run-s1', '김하나'))
    await doc.keepDraft(draft, false)
    const kept = structuredClone([...computer.folders])
    await doc.save(draft, PATH)
    await doc.close()
    // The app died before anything after the write was done.
    computer.folders.clear()
    for (const [name, folder] of kept) computer.folders.set(name, folder)

    const again = await computer.open()
    expect(again.edited).toBeNull()
    expect(again.saved.transcript.speakers[0]!.name).toBe('김하나')
    expect(await again.conflict()).toBeNull()
  })

  it('stay when they are not in the file', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    await doc.save(draftOf(doc.saved), PATH)
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.state).toBe('done'))
    await rest()
    await doc.keepDraft(draftOf(renameSpeaker(doc.saved, 'run-s1', '김하나')), false)
    const again = await computer.open()
    expect(again.edited?.transcript.speakers[0]!.name).toBe('김하나')
  })
})
