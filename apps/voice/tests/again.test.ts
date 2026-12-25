/** "Transcribe again" with the note of the main process and the note of the page, joined as the bridge joins them. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  alikeGroups,
  draftOf,
  heardStart,
  renameSpeaker,
  replaceTurnText,
} from '@genoffice/voice-note'
import type { NoteDoc } from '../src/main/note-doc'
import { readNoteFile } from '../src/main/note-file'
import { OpenNote } from '../src/renderer/note/open-note'
import type { EditedNote, VoiceApi } from '../src/shared/ipc'
import { MODELS, Place, textOf, until } from './desk-helpers'
import { noteScreenOf } from './fake-page'

let place: Place
beforeEach(() => {
  place = new Place()
})
afterEach(() => place.remove())

function shownBy(doc: NoteDoc): OpenNote {
  const keep = ({ tookRedo = false, ...draft }: EditedNote) => doc.keepDraft(draft, tookRedo)
  const api: Partial<VoiceApi> = {
    setDirty: (dirty) => {
      if (dirty) doc.dirty = true
      else if (doc.dirty) void doc.dropDraft()
    },
    writeDraft: keep,
    stopHearing: () => doc.stopHearing(),
    save: async ({ note: { tookRedo = false, ...draft } }) => {
      const { soundMissing } = await doc.save(draft, doc.path!, tookRedo)
      doc.dirty = false
      return { ok: true, filePath: doc.path!, soundMissing }
    },
  }
  const open = new OpenNote(
    api as VoiceApi,
    noteScreenOf({
      filePath: doc.path,
      note: doc.now,
      restored: doc.edited !== null,
      heard: doc.heardNow,
      redo: doc.redo,
      unsavedSound: null,
      justRecorded: false,
    }),
  )
  doc.on('hearing', (state) => open.hears(state))
  doc.on('record', (file, record, run) => open.heardRecord(record, file === 'redo.json', run))
  return open
}
const correct = (open: OpenNote, text: string): void =>
  open.edit(replaceTurnText(open.note, open.note.transcript.turns[0]!.id, text))
const inFile = async (path: string) => textOf((await readNoteFile(path)).opened.note)

/** A saved note of four seconds that is being written down again, two of them done. */
async function halfway(): Promise<{ doc: NoteDoc; open: OpenNote; path: string }> {
  const path = place.file('a.voicenote')
  const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
  await doc.save(draftOf(doc.saved), path)
  place.speech.allow(4)
  doc.goOn()
  await until('the text', () => doc.saved.transcript.state === 'done')
  await until('some rest', () => place.speech.running === 0)
  const open = shownBy(doc)
  place.speech.word = 'again'
  await doc.hearAgain('en')
  place.speech.allow(2)
  await until('half of it', () => doc.redo?.nextMs === 2_000)
  return { doc, open, path }
}

it('a save in the middle of it does not lose the new text, which never comes back later', async () => {
  const { doc, open, path } = await halfway()
  correct(open, 'corrected meanwhile')
  expect((await open.save('save')).ok).toBe(true)
  place.speech.allow(2)
  await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')

  correct(open, 'corrected for an hour')
  await open.save('save')
  await doc.close()
  const next = shownBy(await place.open({ path }))
  expect(textOf(next.note)).toBe('corrected for an hour')
  expect(next.getView().dirty).toBe(false)
  expect(await inFile(path)).toBe('corrected for an hour')
})

it('only [Stop] throws away what it has so far', async () => {
  const { doc, open } = await halfway()
  await open.stopHearing()
  expect(textOf(open.note)).toBe('w0 w1 w2 w3')
  place.speech.word = 'third'
  await doc.hearAgain('en')
  place.speech.allow(4)
  await until('the new text', () => textOf(open.note) === 'third0 third1 third2 third3')
})

it('asks which voices are one person on the page as soon as the new text is taken', async () => {
  const path = place.file('b.voicenote')
  const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
  await doc.save(draftOf(doc.saved), path)
  place.speech.voices = 2
  place.speech.allow(4)
  doc.goOn()
  await until('the text', () => doc.saved.transcript.state === 'done')
  await until('the voices compared', () => doc.heard?.alike !== null)
  const open = shownBy(doc)
  expect(alikeGroups(open.note)).toEqual([])

  place.speech.word = 'again'
  place.speech.alike = [[1, 2]]
  await doc.hearAgain('en')
  place.speech.allow(4)
  await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
  await open.writeDraft()
  await until('the question', () => alikeGroups(open.note).length > 0)
  expect(alikeGroups(open.note)[0]).toHaveLength(2)
})

it('asks on the page about an earlier new text, once a later one is undone', async () => {
  const path = place.file('e.voicenote')
  const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
  await doc.save(draftOf(doc.saved), path)
  place.speech.voices = 2
  place.speech.allow(4)
  doc.goOn()
  await until('the text', () => doc.saved.transcript.state === 'done')
  await until('the voices compared', () => doc.heard?.alike !== null)
  const open = shownBy(doc)
  const again = async (word: string) => {
    place.speech.word = word
    await doc.hearAgain('en')
    place.speech.allow(4)
    const text = [0, 1, 2, 3].map((i) => `${word}${i}`).join(' ')
    await until(`the text ${word}`, () => textOf(open.note) === text)
  }
  // The first of them is undone and redone before its voices are compared.
  const { hearNote } = place.speech
  let isBusy = true
  let waiting = 0
  place.speech.hearNote = async (note, options) => {
    if (note.alike !== 'only' || !isBusy) return hearNote.call(place.speech, note, options)
    waiting++
    await new Promise<void>((_, stopped) =>
      options.signal.addEventListener('abort', () => stopped(options.signal.reason as Error)),
    )
  }
  await again('one')
  await until('its comparison', () => waiting === 1)
  open.undoStep()
  open.redoStep()
  await open.writeDraft()
  await until('its comparison once more', () => waiting === 2)
  isBusy = false
  await again('two')
  await until('the voices of the second compared', () => {
    const { heard } = doc
    return heard?.alike && heard.pieces[0]!.words[0]!.text === 'two0'
  })
  place.speech.alike = [[1, 2]]
  open.undoStep()
  await open.writeDraft()
  expect(textOf(open.note)).toBe('one0 one1 one2 one3')
  await until('the question in the app', () => alikeGroups(doc.now).length > 0)
  await until('some rest', () => place.speech.running === 0)
  expect(alikeGroups(open.note)).toHaveLength(1)
})

describe('new text that is undone', () => {
  /** The whole of it is on the page. */
  async function whole(saved: boolean) {
    const session = await place.recorded({ seconds: 4 })
    const key = saved ? { path: place.file('c.voicenote') } : { session }
    const doc = await place.open({ session })
    if (saved) await doc.save(draftOf(doc.saved), place.file('c.voicenote'))
    place.speech.allow(4)
    doc.goOn()
    await until('the text', () => doc.saved.transcript.state === 'done')
    await until('some rest', () => place.speech.running === 0)
    const open = shownBy(doc)
    place.speech.word = 'again'
    await doc.hearAgain('en')
    place.speech.allow(4)
    await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
    await until('some rest', () => place.speech.running === 0)
    return { doc, open, key }
  }

  it.each([
    ['at once, in a note with a file', true, false],
    ['at once, in a recording that is not saved', false, false],
    ['after it was kept, in a note with a file', true, true],
    ['after it was kept, in a recording that is not saved', false, true],
  ])('does not come back: %s', async (_, saved, kept) => {
    const { doc, open, key } = await whole(saved)
    if (kept) await open.writeDraft()
    open.undoStep()
    expect([textOf(open.note), open.getView().dirty]).toEqual(['w0 w1 w2 w3', false])
    await doc.close()

    const next = await place.open(key)
    const page = shownBy(next)
    expect([textOf(page.note), page.getView().dirty]).toEqual(['w0 w1 w2 w3', false])
    // AutoSave writes whatever the page has.
    if (!saved) return
    await page.save('save', true)
    expect(await inFile(place.file('c.voicenote'))).toBe('w0 w1 w2 w3')
  })

  it('does not come back when the note has other changes, which are kept', async () => {
    const { doc, open, key } = await whole(false)
    open.undoStep()
    correct(open, 'corrected')
    await open.writeDraft()
    await doc.close({ keepDrafts: true })
    const next = await place.open(key)
    expect([textOf(next.now), textOf(next.saved), next.redo]).toEqual([
      'corrected',
      'w0 w1 w2 w3',
      null,
    ])
  })

  it('leaves a text that was stopped halfway, which goes on where it was', async () => {
    const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
    place.speech.allow(2)
    doc.goOn()
    await until('half of it', () => doc.saved.transcript.nextMs === 2_000)
    await doc.stopHearing()
    const open = shownBy(doc)
    place.speech.word = 'again'
    await doc.hearAgain('en')
    place.speech.allow(4)
    await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
    await open.writeDraft()
    open.undoStep()
    await until('the stop', () => open.getView().hearing.kind === 'stopped')
    expect(textOf(open.note)).toBe('w0 w1')
    place.speech.word = 'w'
    await doc.goOnHearing()
    place.speech.allow(2)
    await until('the rest', () => open.note.transcript.state === 'done')
    expect(textOf(open.note)).toBe('w0 w1 w2 w3')
    expect(textOf(doc.saved)).toBe('w0 w1 w2 w3')
    // Redone now, both would stand side by side.
    expect(open.getView().canRedo).toBe(false)
    open.redoStep()
    expect(textOf(open.note)).toBe('w0 w1 w2 w3')
  })

  it('and redone before the old one went on is alone in the note, and so is the old one', async () => {
    const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
    place.speech.allow(2)
    doc.goOn()
    await until('half of it', () => doc.saved.transcript.nextMs === 2_000)
    await doc.stopHearing()
    const open = shownBy(doc)
    place.speech.word = 'again'
    await doc.hearAgain('en')
    place.speech.allow(4)
    await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
    open.undoStep()
    await until('the stop', () => open.getView().hearing.kind === 'stopped')
    place.speech.word = 'w'
    await doc.goOnHearing()
    open.redoStep()
    place.speech.allow(2)
    await until('the rest', () => textOf(doc.saved) === 'w0 w1 w2 w3')
    expect(textOf(open.note)).toBe('again0 again1 again2 again3')
    open.undoStep()
    expect(textOf(open.note)).toBe('w0 w1 w2 w3')
  })

  it.each([
    ['with a file', true],
    ['that is not saved', false],
  ])('and redone still asks which voices are one person, in a note %s', async (_, saved) => {
    place.speech.voices = 2
    // Before the engine begins: it may be done with the voices at any time.
    place.speech.alike = [[1, 2]]
    const { doc, open } = await whole(saved)
    open.undoStep()
    await until('the old text', () => doc.redo === null && doc.edited === null)
    open.redoStep()
    await open.writeDraft()
    expect(textOf(doc.now)).toBe('again0 again1 again2 again3')
    if (!saved) await doc.save(draftOf(open.note), place.file('c.voicenote'))
    await until('the answer about the new text', () => {
      const { alikeRuns = [], turns } = open.note.transcript
      return alikeRuns.some((run) => turns[0]!.id.startsWith(run))
    })
    expect(alikeGroups(open.note)).toHaveLength(1)
    expect(alikeGroups(doc.now)).toHaveLength(1)
  })
})

describe('an answer about the voices of one result', () => {
  /** A, B and C speak for two seconds each. The second time the engine numbers them otherwise. */
  const NUMBERS = { w: [1, 2, 3], again: [2, 3, 1] }

  it.each([
    ['saved', true],
    ['kept', false],
  ])('is not read with the numbers of another, when the new text was %s', async (_, save) => {
    /** The result whose voices are being compared. */
    let comparing: string | null = null
    let answer = () => {}
    place.speech.hearNote = async (note, { signal, onRecord }) => {
      const again = place.speech.word === 'again'
      if (note.alike === 'only') {
        // Which of the two it is asked about, its numbers tell.
        const isFirst = note.stretches?.[0]?.voice === 1
        comparing = isFirst ? 'w' : 'again'
        await new Promise<void>((done, stopped) => {
          answer = done
          signal.addEventListener('abort', () => stopped(signal.reason as Error))
        }).finally(() => (comparing = null))
        // A and B. What the second result calls them are B and C in the first one.
        return onRecord({ kind: 'alike', groups: isFirst ? [[1, 2]] : [[2, 3]] })
      }
      const at = (i: number) => ({ startMs: i * 2_000, endMs: i * 2_000 + 1_900 })
      const words = ['A', 'B', 'C'].map((who, i) => ({
        text: `${place.speech.word}${who}`,
        ...at(i),
      }))
      const numbers = NUMBERS[again ? 'again' : 'w']
      await onRecord(heardStart(0, MODELS))
      await onRecord({
        kind: 'voices',
        stretches: numbers.map((voice, i) => ({ voice, ...at(i) })),
      })
      const text = words.map((word) => word.text).join(' ')
      await onRecord({ kind: 'piece', startMs: 0, endMs: 6_000, text, words })
    }
    const doc = await place.open({ session: await place.recorded({ seconds: 6 }) })
    await doc.save(draftOf(doc.saved), place.file('d.voicenote'))
    doc.goOn()
    await until('the first comparison', () => comparing === 'w')
    const open = shownBy(doc)
    // With a change from before, an undo of the new text leaves something to keep.
    if (!save) open.edit(renameSpeaker(open.note, open.note.transcript.speakers[2]!.id, '김'))
    place.speech.word = 'again'
    await doc.hearAgain('en')
    await until('the new text', () => textOf(open.note) === 'againA againB againC')
    if (save) await open.save('save')
    await until('the second comparison', () => comparing === 'again')
    open.undoStep()
    expect(textOf(open.note)).toBe('wA wB wC')
    // It comes for the second one while the first is shown, which is compared after that.
    answer()
    await open.writeDraft()
    await until('the comparison of what is shown', () => comparing === 'w')
    answer()
    await until('the answer about it', () => doc.heard?.alike && comparing === null)
    const said = (id: string) =>
      open.note.transcript.turns.find(({ speaker }) => speaker === id)?.text
    expect(alikeGroups(open.note).map((group) => group.map(said).sort())).toEqual([['wA', 'wB']])
  })
})
