/**
 * Markup + memo pairs shared by the PC and mobile editors (decision 0229 6, spec S14):
 * a note beside a markup's last line belongs to that markup, and the eraser leaves a
 * markup carrying a memo (such a pair, or a saved markup that roots a comment thread).
 */
import { describe, expect, it } from 'vitest'
import type { LocalMarkup } from '../src/renderer/annotations'
import type { SavedMarkupAnnot } from '../src/renderer/edit-state'
import type { NoteThreadItem, SavedNoteAnnot } from '../src/renderer/note-threads'
import { findNoteLinks, markupKey, markupsWithMemo, NOTE_HEIGHT } from '../src/renderer/note-links'

/** One line of text from x 60 to 220, y 95..110 */
const LINE = [60, 110, 220, 110, 60, 95, 220, 95]

const root = (o: Partial<NoteThreadItem> & Pick<NoteThreadItem, 'key' | 'at'>): NoteThreadItem => ({
  saved: null,
  pendingId: null,
  author: '',
  contents: 'memo',
  timeMs: null,
  color: null,
  replies: [],
  ...o,
})

/** A pending note right of LINE, vertically centred on it */
const beside = root({ key: 'Pn1', pendingId: 'n1', at: [224, (95 + 110) / 2 + NOTE_HEIGHT / 2] })
/** A pending note far below LINE */
const away = root({ key: 'Pn2', pendingId: 'n2', at: [224, 400] })

const pending = (id: string, pageIndex = 0): LocalMarkup => ({
  id,
  pageIndex,
  type: 'highlight',
  color: [1, 0.95, 0.6],
  quads: [LINE],
})

const saved = (objNum: number): SavedMarkupAnnot => ({
  pageIndex: 0,
  objNum,
  type: 'highlight',
  quads: [LINE],
  rect: [60, 95, 220, 110],
})

describe('note links', () => {
  it('pairs a markup with the note beside its last line', () => {
    const links = findNoteLinks([{ pending: pending('hl') }], [beside, away])
    expect(links).toHaveLength(1)
    expect(links[0]!.note.key).toBe('Pn1')
    expect(markupKey(links[0]!.markup)).toBe('p:hl')
  })

  it('finds the markups with a memo: a pair, and a saved markup rooting a thread', () => {
    const commented: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 41,
      type: 'highlight',
      rect: [60, 95, 220, 110],
      color: null,
      author: '',
      contents: 'a comment',
      timeMs: null,
      inReplyTo: null,
    }
    const thread = root({ key: 'S41', saved: commented, at: [60, 110] })
    const memo = markupsWithMemo(
      [pending('hl'), pending('other-page', 1)],
      0,
      [saved(41)],
      [beside, thread],
    )
    expect([...memo].sort()).toEqual(['p:hl', 's:41'])
  })

  it('pairs a locked note with a locked markup only: a pair is deleted as one', () => {
    const locked: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 50,
      type: 'note',
      rect: [224, 94, 244, 112],
      color: null,
      author: '',
      contents: 'kept',
      timeMs: null,
      inReplyTo: null,
      locked: true,
    }
    const note = root({ key: 'S50', saved: locked, at: beside.at })
    expect(findNoteLinks([{ pending: pending('hl') }, { saved: saved(40) }], [note])).toEqual([])
    const own = { saved: { ...saved(41), locked: true as const } }
    expect(findNoteLinks([own], [note])).toEqual([{ markup: own, note }])
    // a thread with one locked reply counts as locked
    const thread = root({ ...beside, key: 'Pn3', replies: [note] })
    expect(findNoteLinks([{ saved: saved(40) }], [thread])).toEqual([])
  })

  it('leaves the memo of a locked markup with it when another is painted over', () => {
    const under = { saved: { ...saved(41), locked: true as const } }
    const file: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 50,
      type: 'note',
      rect: [224, 94, 244, 112],
      color: null,
      author: '',
      contents: 'of the locked one',
      timeMs: null,
      inReplyTo: null,
    }
    const memo = root({ key: 'S50', saved: file, at: beside.at })
    // painted further right than the locked one, so it sits closer to the memo
    const wide = [60, 110, 223, 110, 60, 95, 223, 95]
    for (const over of [
      { pending: { ...pending('hl'), quads: [wide] } },
      { saved: { ...saved(40), quads: [wide] } },
    ])
      expect(findNoteLinks([over, under], [memo])).toEqual([{ markup: under, note: memo }])
    // a memo made in this session goes with the markup it was written on, wherever that ends
    const word = [100, 110, 140, 110, 100, 95, 140, 95]
    const top = { pending: { ...pending('hl'), quads: [word] } }
    const onTop = { ...beside, memoOf: 'p:hl' }
    expect(findNoteLinks([top, under], [onTop])).toEqual([{ markup: top, note: onTop }])
    const same = { pending: pending('hl') }
    const onLocked = { ...beside, memoOf: 's:41' }
    expect(findNoteLinks([same, under], [onLocked])).toEqual([{ markup: under, note: onLocked }])
    // gone meanwhile (a recolour makes a new one): by place again
    const orphan = { ...beside, memoOf: 'p:gone' }
    expect(findNoteLinks([same], [orphan])).toEqual([{ markup: same, note: orphan }])
    // a locked one on the line below whose box reaches a little into this line
    const below = { saved: { ...under.saved, quads: [[60, 98, 220, 98, 60, 80, 220, 80]] } }
    const over = { pending: { ...pending('hl'), quads: [wide] } }
    expect(findNoteLinks([over, below], [memo])).toEqual([{ markup: over, note: memo }])
    // beside the locked one, not over it: its own memo
    const right = { pending: { ...pending('hl'), quads: [[221, 110, 223, 110, 221, 95, 223, 95]] } }
    expect(findNoteLinks([right, under], [memo])).toEqual([{ markup: right, note: memo }])
  })

  it('finds no memo without notes', () => {
    expect([...markupsWithMemo([pending('hl')], 0, [saved(40)], [])]).toEqual([])
  })
})
