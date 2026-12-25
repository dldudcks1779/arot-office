/** The notes of a recording without a page: lines, their times, and what the desk is told. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { placeItem, type NoteItem } from '@genoffice/voice-note'
import { Pad, type Caret, type PadLine } from '../src/renderer/record/pad'

/** Keeps items as the app does. `late`: its news comes only when `arrive` is called, as over the bridge. */
class Desk {
  items: NoteItem[] = []
  refuses = false
  readonly told: string[] = []
  private waiting: (() => void)[] = []
  constructor(private readonly late = false) {}

  private change(what: string, next: () => NoteItem[]): Promise<void> {
    this.told.push(what)
    if (this.refuses) return Promise.reject(new Error('no recording'))
    this.items = next()
    const { items } = this
    if (!this.late) return Promise.resolve()
    return new Promise((done) =>
      this.waiting.push(() => {
        this.pad.take(items)
        done()
      }),
    )
  }
  pad!: Pad
  add = (item: NoteItem, after?: string | null) =>
    this.change(`add ${item.text}`, () => placeItem(this.items, item, after))
  edit = (id: string, text: string) =>
    this.change(`edit ${text}`, () =>
      this.items.map((one) => (one.id === id ? { ...one, text } : one)),
    )
  remove = (id: string) => this.change('remove', () => this.items.filter((one) => one.id !== id))
  /** The oldest answer that is still to come. */
  arrive = async () => {
    this.waiting.shift()?.()
    await settle()
  }
}
const settle = () => new Promise((done) => setTimeout(done, 0))

function padOf(items: NoteItem[] = [], late = false) {
  const desk = new Desk(late)
  desk.items = items
  const clock = { ms: 0 }
  let failed = 0
  const pad = new Pad(
    items,
    desk,
    () => clock.ms,
    () => void failed++,
  )
  desk.pad = pad
  const shown = () =>
    pad.getLines().map(({ kind, atMs, text }) => {
      const time = atMs === null ? '-' : atMs / 1_000
      return `${time} ${kind === 'mark' ? '!' : ''}${text}`.trim()
    })
  const kept = () =>
    desk.items.map(({ kind, atMs, text }) => {
      return `${atMs / 1_000} ${kind === 'mark' ? '!' : ''}${text}`.trim()
    })
  const line = (text: string): PadLine => {
    const found = pad.getLines().find((one) => one.text === text)
    if (!found) throw new Error(`no line ${text}: ${shown().join(' | ')}`)
    return found
  }
  /** Writes letter by letter where the caret is, as a person does. */
  const write = (caret: Caret, words: string, atSecond: number) => {
    clock.ms = atSecond * 1_000
    pad.enter(caret.id)
    const before = pad.getLines().find(({ id }) => id === caret.id)!.text
    for (let i = 1; i <= words.length; i++) {
      pad.type(caret.id, before.slice(0, caret.at) + words.slice(0, i) + before.slice(caret.at))
    }
    return { id: caret.id, at: caret.at + words.length }
  }
  const enter = (caret: Caret) => pad.split(caret.id, caret.at, caret.at)
  return { pad, desk, clock, shown, kept, line, write, enter, failed: () => failed }
}

const memo = (id: string, second: number, text: string): NoteItem => ({
  id,
  kind: 'memo',
  atMs: second * 1_000,
  text,
})
const mark = (id: string, second: number): NoteItem => ({ ...memo(id, second, ''), kind: 'mark' })

describe('the notes of a recording', () => {
  it('give every paragraph the time of its first letter, and keep it from then on', () => {
    const { pad, desk, clock, shown, kept, write, enter } = padOf()
    expect(shown()).toEqual(['-'])
    const first = write(pad.last, '안건', 32)
    expect(desk.told).toEqual(['add 안', 'edit 안건'])
    clock.ms = 100_000
    const next = enter(first)!
    // Nothing is kept of a line that is only there.
    expect(kept()).toEqual(['32 안건'])
    write(next, '사진', 135)
    expect(shown()).toEqual(['32 안건', '135 사진', '-'])
    expect(kept()).toEqual(['32 안건', '135 사진'])
  })

  it('do not take a space for a beginning', () => {
    const { pad, desk, shown, write } = padOf()
    write(pad.last, '  ', 5)
    expect(desk.told).toEqual([])
    pad.leave(pad.last.id)
    expect(shown()).toEqual(['-'])
  })

  it('stand among the marks in the order of time, with the empty line at the end', () => {
    const { pad, desk, shown, write } = padOf()
    write(pad.last, '인쇄', 10)
    desk.items = placeItem(desk.items, mark('m', 20))
    pad.take(desk.items)
    expect(shown()).toEqual(['10 인쇄', '20 !', '-'])
    write(pad.last, '부수', 30)
    expect(shown()).toEqual(['10 인쇄', '20 !', '30 부수', '-'])
  })

  it('go on at the end when Enter is pressed in the last paragraph, also with a mark behind it', () => {
    const { pad, line, shown, write, enter } = padOf([memo('a', 10, '인쇄'), mark('m', 20)])
    const caret = enter({ id: line('인쇄').id, at: 2 })!
    expect(caret).toEqual(pad.last)
    write(caret, '부수', 40)
    expect(shown()).toEqual(['10 인쇄', '20 !', '40 부수', '-'])
  })

  it('give a line between two others the time of the one above it', () => {
    const { shown, kept, line, write, enter } = padOf([memo('a', 10, '하나'), memo('b', 30, '셋')])
    const caret = enter({ id: line('하나').id, at: 2 })!
    expect(shown()).toEqual(['10 하나', '-', '30 셋', '-'])
    write(caret, '둘', 60)
    expect(shown()).toEqual(['10 하나', '10 둘', '30 셋', '-'])
    expect(kept()).toEqual(['10 하나', '10 둘', '30 셋'])
  })

  it('keep the order of lines with the same time', () => {
    const { line, kept, enter } = padOf([memo('a', 10, '하나둘셋'), memo('b', 30, '끝')])
    enter({ id: line('하나둘셋').id, at: 3 })
    enter({ id: line('하나둘').id, at: 2 })
    expect(kept()).toEqual(['10 하나', '10 둘', '10 셋', '30 끝'])
  })

  it('make a line above when Enter is pressed at the beginning', () => {
    const { shown, kept, line, write, enter, pad } = padOf([memo('b', 30, '둘')])
    expect(enter({ id: 'b', at: 0 })).toEqual({ id: 'b', at: 0 })
    const above = pad.beside(line('둘').id, -1)!
    write(above, '하나', 60)
    expect(shown()).toEqual(['30 하나', '30 둘', '-'])
    expect(kept()).toEqual(['30 하나', '30 둘'])
  })

  it('drop an empty line that is left', () => {
    const { pad, shown, enter } = padOf([memo('a', 10, '하나'), memo('b', 30, '둘')])
    const { id } = enter({ id: 'a', at: 2 })!
    pad.enter(id)
    pad.leave(id)
    expect(shown()).toEqual(['10 하나', '30 둘', '-'])
  })

  it('forget the time of one that was given up, unless others follow it', () => {
    const { pad, shown, kept, write, desk } = padOf()
    const caret = write(pad.last, '아', 10)
    pad.type(caret.id, '')
    expect(desk.told.at(-1)).toBe('remove')
    expect(kept()).toEqual([])
    write({ id: caret.id, at: 0 }, '인쇄', 50)
    expect(shown()).toEqual(['50 인쇄', '-'])

    const other = padOf([memo('a', 10, '하나'), memo('b', 30, '둘')])
    other.pad.enter('a')
    other.pad.type('a', '')
    expect(other.shown()).toEqual(['-', '30 둘', '-'])
    other.write({ id: 'a', at: 0 }, '첫째', 60)
    expect(other.kept()).toEqual(['10 첫째', '30 둘'])
  })

  it('join two paragraphs with Backspace or Delete, in one text', () => {
    const lines = [memo('a', 10, '표지 사진은 '), memo('b', 30, '새로')]
    const back = padOf(lines)
    expect(back.pad.joinAbove('b')).toEqual({ id: 'a', at: 7 })
    expect(back.kept()).toEqual(['10 표지 사진은 새로'])
    // Written before it is deleted: a crash in between loses nothing.
    expect(back.desk.told).toEqual(['edit 표지 사진은 새로', 'remove'])
    const forth = padOf(lines)
    expect(forth.pad.joinBelow('a')).toEqual({ id: 'a', at: 7 })
    expect(forth.kept()).toEqual(['10 표지 사진은 새로'])
  })

  it('never join into a mark, and take an empty mark away with Backspace', () => {
    const { pad, kept } = padOf([memo('a', 10, '하나'), mark('m', 20), memo('b', 30, '둘')])
    expect(pad.joinAbove('b')).toEqual({ id: 'm', at: 0 })
    expect(pad.joinBelow('a')).toBeNull()
    expect(kept()).toHaveLength(3)
    expect(pad.joinAbove('m')).toEqual({ id: 'a', at: 2 })
    expect(kept()).toEqual(['10 하나', '30 둘'])
  })

  it('replace what is selected when Enter is pressed over it', () => {
    const { pad, kept, shown } = padOf([memo('a', 10, '하나 둘 셋'), memo('b', 30, '끝')])
    const caret = pad.split('a', 2, 5)!
    expect(kept()).toEqual(['10 하나', '10 셋', '30 끝'])
    expect(caret.at).toBe(0)
    // All of it: the line stays and is empty.
    expect(pad.split('b', 0, 1)).toEqual({ id: 'b', at: 0 })
    expect(shown().slice(-2)).toEqual(['-', '-'])
  })

  it('lead the arrow keys from line to line', () => {
    const { pad } = padOf([memo('a', 10, '하나'), mark('m', 20)])
    expect(pad.beside('a', -1)).toBeNull()
    expect(pad.beside('a', 1)).toEqual({ id: 'm', at: 0 })
    expect(pad.beside('m', -1)).toEqual({ id: 'a', at: 2 })
    expect(pad.beside('m', 1)).toEqual(pad.last)
    expect(pad.beside(pad.last.id, 1)).toBeNull()
  })
})

describe('a desk that answers later', () => {
  it('does not take letters back that were typed meanwhile', async () => {
    const { pad, desk, shown, write } = padOf([], true)
    const caret = write(pad.last, '인쇄', 10)
    await desk.arrive()
    // The desk speaks of the first letter now.
    expect(shown()).toEqual(['10 인쇄', '-'])
    write(caret, ' 300부', 11)
    await desk.arrive()
    expect(shown()).toEqual(['10 인쇄 300부', '-'])
  })

  it('does not show a line again that was joined to another', async () => {
    const { pad, desk, shown } = padOf([memo('a', 10, '하나'), memo('b', 30, '둘')], true)
    pad.joinAbove('b')
    pad.leave('b')
    await desk.arrive()
    expect(shown()).toEqual(['10 하나둘', '-'])
    await desk.arrive()
    expect(shown()).toEqual(['10 하나둘', '-'])
  })

  // An iPhone tells of no composition: it deletes the letter before the caret and writes it
  // anew. The first letter of a paragraph leaves the line empty each time.
  it('keeps the line while an iPhone writes the first letter of a paragraph again and again', async () => {
    const { pad, desk, clock, shown, kept, enter } = padOf(
      [memo('a', 10, '하나'), memo('b', 30, '셋')],
      true,
    )
    const between = enter({ id: 'a', at: 2 })!.id
    const last = pad.last.id
    clock.ms = 60_000
    for (const id of [between, last]) {
      pad.enter(id)
      for (const text of ['ㄷ', '', '두', '', '둘']) {
        pad.type(id, text)
        expect(pad.getLines().find((line) => line.id === id)?.text).toBe(text)
      }
    }
    const all = ['10 하나', '10 둘', '30 셋', '60 둘']
    expect(shown()).toEqual([...all, '-'])
    for (const _ of desk.told) {
      await desk.arrive()
      expect(shown()).toEqual([...all, '-'])
    }
    expect(kept()).toEqual(all)
  })

  it('keeps a new line at its place until the desk has it', async () => {
    const { pad, desk, shown, write, enter } = padOf(
      [memo('a', 10, '하나'), memo('b', 10, '셋')],
      true,
    )
    write(enter({ id: 'a', at: 2 })!, '둘', 60)
    // News of something else, from before the line.
    pad.take([memo('a', 10, '하나'), memo('b', 10, '셋'), mark('m', 50)])
    expect(shown()).toEqual(['10 하나', '10 둘', '10 셋', '50 !', '-'])
    await desk.arrive()
    expect(shown()[1]).toBe('10 둘')
  })
})

describe('a desk that refuses', () => {
  it('leaves the words on the page, says so, and gets them with the next letter', async () => {
    const { pad, desk, kept, shown, write, failed } = padOf()
    desk.refuses = true
    const caret = write(pad.last, '메', 10)
    await settle()
    expect([failed(), shown()]).toEqual([1, ['10 메', '-']])
    // Whoever left the line finds it still there.
    pad.leave(caret.id)
    pad.take([])
    expect(shown()).toEqual(['10 메', '-'])
    desk.refuses = false
    write(caret, '모', 12)
    expect(kept()).toEqual(['10 메모'])
  })
})

describe('going back', () => {
  afterEach(() => void vi.useRealTimers())
  /** So long that what is typed next is a step of its own. */
  const rest = () => vi.advanceTimersByTime(1_500)
  const begin = (...args: Parameters<typeof padOf>) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const made = padOf(...args)
    const { pad, shown, kept } = made
    return {
      ...made,
      /** The desk has what the page shows, and the caret is where it is said to be. */
      undo: () => {
        const caret = pad.undo()
        expect(kept()).toEqual(shown().filter((line) => line !== '-'))
        const line = pad.getLines().find(({ id }) => id === caret?.id)
        return caret && `${line!.text.slice(0, caret.at)}|${line!.text.slice(caret.at)}`
      },
    }
  }

  it('takes letters back that were typed in one go, and then the ones before them', () => {
    const { pad, shown, write, undo } = begin()
    const caret = write(pad.last, '사진은', 10)
    rest()
    write(caret, ' 새로', 12)
    expect(undo()).toBe('사진은|')
    expect(shown()).toEqual(['10 사진은', '-'])
    expect(undo()).toBe('|')
    expect(shown()).toEqual(['-'])
    expect(undo()).toBe(null)
    pad.redo()
    pad.redo()
    expect(pad.redo()).toBe(null)
    // The paragraph is still about the moment in which it was begun.
    expect(shown()).toEqual(['10 사진은 새로', '-'])
  })

  it('puts a paragraph together again that was split, whatever was typed elsewhere before', () => {
    const { pad, shown, line, write, enter, undo } = begin([memo('a', 10, '하나둘')])
    write(pad.last, '셋', 30)
    const split = enter({ id: line('하나둘').id, at: 2 })
    expect(split).toEqual({ id: line('둘').id, at: 0 })
    expect(shown()).toEqual(['10 하나', '10 둘', '30 셋', '-'])
    expect(undo()).toBe('하나둘|')
    expect(shown()).toEqual(['10 하나둘', '30 셋', '-'])
    pad.redo()
    expect(shown()).toEqual(['10 하나', '10 둘', '30 셋', '-'])
  })

  it('brings back what was joined or deleted, with its time and in its place', () => {
    const items = [memo('a', 10, '하나'), memo('b', 10, '둘'), mark('m', 20), memo('c', 30, '셋')]
    const { pad, shown, undo } = begin(items)
    const before = shown()
    pad.joinAbove('b')
    pad.remove('m')
    pad.remove('a')
    expect(shown()).toEqual(['30 셋', '-'])
    expect(undo()).toBe('하나둘|')
    expect(undo()).toBe('|')
    expect(undo()).toBe('하나|')
    expect(shown()).toEqual(before)
  })

  it('gives a paragraph its words back that were deleted to write others', () => {
    const { pad, shown, line, clock, undo } = begin([memo('a', 10, '하나'), memo('b', 30, '셋')])
    clock.ms = 90_000
    pad.type('a', '')
    pad.type(line('').id, '둘')
    expect(shown()).toEqual(['10 둘', '30 셋', '-'])
    expect(undo()).toBe('하나|')
    expect(shown()).toEqual(['10 하나', '30 셋', '-'])
  })

  it('leaves alone what others did meanwhile, and forgets what was taken back when something is typed', () => {
    const { pad, desk, shown, write, undo } = begin()
    write(pad.last, '하나', 10)
    desk.items = placeItem(desk.items, mark('m', 20))
    pad.take(desk.items)
    expect(undo()).toBe('|')
    expect(shown()).toEqual(['20 !', '-'])
    write(pad.last, '둘', 30)
    expect(pad.redo()).toBe(null)
    expect(shown()).toEqual(['20 !', '30 둘', '-'])
  })

  it('does not stop at a letter that was typed and deleted again', () => {
    const { pad, shown, write, undo } = begin()
    write(pad.last, '하나', 10)
    rest()
    const { id } = pad.getLines()[0]!
    pad.type(id, '하나x')
    pad.type(id, '하나')
    expect(undo()).toBe('|')
    expect(shown()).toEqual(['-'])
  })
})
