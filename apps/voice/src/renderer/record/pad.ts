/**
 * The notes a person takes during a recording, apart from the page they stand on:
 * paragraphs, each about the moment in which it was begun, and the marks between
 * them. A paragraph is one memo and is kept from its first letter on, so whoever
 * ends the recording, or leaves the page, takes nothing away that was written.
 */
import { newId, placeItem, type NoteItem } from '@genoffice/voice-note'
import { caretAfter } from '../editor/typed'

/** Letters that follow each other within this time are taken back together. */
const BURST_MS = 1_000

/** Keeps the lines. What it has comes back through `take`, in the window a moment later. */
export interface PadDesk {
  /** `after` as in `placeItem`. */
  add(item: NoteItem, after?: string | null): unknown
  edit(id: string, text: string): unknown
  remove(id: string): unknown
}

export interface PadLine {
  readonly id: string
  readonly kind: NoteItem['kind']
  /** null: nothing is written in it, and nothing of it is kept */
  readonly atMs: number | null
  readonly text: string
}

export interface Caret {
  readonly id: string
  readonly at: number
}

interface EmptyLine {
  id: string
  /** only spaces */
  text: string
}

/** What became of a line. Null: it is not there. */
interface Change {
  readonly id: string
  readonly from: NoteItem | null
  readonly to: NoteItem | null
  /** where it stands, as in `placeItem` */
  readonly after: string | null | undefined
}

const endOf = ({ id, text }: PadLine): Caret => ({ id, at: text.length })
const isEmpty = (text: string): boolean => text.trim() === ''

export class Pad {
  /** in time order */
  private items: readonly NoteItem[]
  /** An empty line among the others, which goes when it is left. `wasMs`: its text was deleted just now. */
  private gap: (EmptyLine & { after: string | null; wasMs: number | null }) | null = null
  /** The empty line at the end is always there. */
  private end: EmptyLine = { id: newId(), text: '' }
  private lines: readonly PadLine[] = []
  /** What is typed in this one counts, whatever the desk says meanwhile. */
  private focused: string | null = null
  /** How many answers of the desk are still to come, by line. */
  private readonly unanswered = new Map<string, number>()
  /** Those the desk has, or was told of. */
  private readonly told = new Set<string>()
  /** What the person did, step by step, and what was taken back of it. */
  private readonly done: Change[][] = []
  private readonly undone: Change[][] = []
  /** What happens now belongs to this one. */
  private step: Change[] = []
  private isGoingBack = false
  /** Where the last letter was typed, and when. */
  private burst: { id: string; at: number } | null = null
  private readonly listeners = new Set<() => void>()

  constructor(
    items: readonly NoteItem[],
    private readonly desk: PadDesk,
    /** how long the recording is by now */
    private readonly nowMs: () => number,
    private readonly onFailed: () => void,
  ) {
    this.items = items
    for (const { id } of items) this.told.add(id)
    this.draw()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getLines = (): readonly PadLine[] => this.lines

  private draw(): void {
    const lines: PadLine[] = [...this.items]
    const empty = ({ id, text }: EmptyLine): PadLine => ({ id, kind: 'memo', atMs: null, text })
    if (this.gap) lines.splice(this.placeOf(this.gap.after), 0, empty(this.gap))
    lines.push(empty(this.end))
    this.lines = lines
  }
  private show(): void {
    this.draw()
    for (const listener of [...this.listeners]) listener()
  }
  /** The index right behind this item. */
  private placeOf(after: string | null): number {
    if (after === null) return 0
    const at = this.items.findIndex(({ id }) => id === after)
    return at < 0 ? this.items.length : at + 1
  }

  // ---- the desk --------------------------------------------------------------------

  /** What the desk has now. Others may have added to it: a mark is made by a button. */
  take(kept: readonly NoteItem[]): void {
    const own = new Map(this.items.map((item) => [item.id, item]))
    const isAhead = (id: string) => id === this.focused || this.unanswered.has(id)
    const isEmptied = (id: string) => id === this.gap?.id || id === this.end.id
    let next = kept
      // One that this page has deleted, and the desk has not heard of it yet.
      .filter(({ id }) => own.has(id) || !(this.unanswered.has(id) || isEmptied(id)))
      .map((item) => (isAhead(item.id) && own.get(item.id)) || item)
    const there = new Set(kept.map(({ id }) => id))
    this.items.forEach((item, i) => {
      const isGone = this.told.has(item.id) && !this.unanswered.has(item.id)
      if (there.has(item.id) || isGone) return
      next = placeItem(next, item, this.items[i - 1]?.id ?? null)
    })
    for (const id of there) this.told.add(id)
    this.items = next
    this.show()
  }

  private tell(id: string, work: () => unknown, onRefused?: () => void): void {
    this.unanswered.set(id, (this.unanswered.get(id) ?? 0) + 1)
    const answered = () => {
      const left = this.unanswered.get(id)! - 1
      if (left > 0) this.unanswered.set(id, left)
      else this.unanswered.delete(id)
    }
    // Its first step is taken at once: the desk hears everything in the order it was typed.
    void (async () => work())().then(answered, () => {
      answered()
      onRefused?.()
      this.onFailed()
    })
  }
  /** The one way in which a line changes: it is added, written over, or deleted (null). */
  private set(id: string, to: NoteItem | null, after?: string | null): void {
    const at = this.items.findIndex((item) => item.id === id)
    const from = this.items[at] ?? null
    if (from === to) return
    const place = from ? (this.items[at - 1]?.id ?? null) : after
    this.log({ id, from, to, after: place })
    if (!to) {
      if (this.gap?.after === id) this.gap.after = place ?? null
      this.items = this.items.filter((item) => item.id !== id)
      if (this.told.delete(id)) this.tell(id, () => this.desk.remove(id))
    } else if (from && this.told.has(id)) {
      this.items = this.items.map((item) => (item.id === id ? to : item))
      this.tell(id, () => this.desk.edit(id, to.text))
    } else {
      this.items = placeItem(this.items, to, place)
      this.told.add(id)
      // With the next letter it is tried again: the words stay on the page.
      this.tell(
        id,
        () => this.desk.add(to, place),
        () => this.told.delete(id),
      )
    }
  }

  // ---- step by step -------------------------------------------------------------------

  /** Before anything the person does. Letters typed in this line in one go are one step. */
  private newStep(typedIn: string | null = null): void {
    const { burst } = this
    const now = Date.now()
    this.burst = typedIn === null ? null : { id: typedIn, at: now }
    if (typedIn === null || burst?.id !== typedIn || now - burst.at > BURST_MS) this.step = []
  }
  private log(change: Change): void {
    const { step, done } = this
    if (!this.isGoingBack && done[done.length - 1] !== step) {
      done.push(step)
      this.undone.length = 0
    }
    const last = step[step.length - 1]
    if (last?.id === change.id) step[step.length - 1] = { ...last, to: change.to }
    else step.push(change)
  }

  /** Gives where the caret goes. Null: there is nothing to take back. */
  undo(): Caret | null {
    return this.goBack(this.done, this.undone)
  }
  redo(): Caret | null {
    return this.goBack(this.undone, this.done)
  }
  private goBack(steps: Change[][], others: Change[][]): Caret | null {
    this.newStep()
    let step = steps.pop()
    // A letter that was typed and deleted again.
    while (step?.every(({ from, to }) => from?.text === to?.text)) step = steps.pop()
    if (!step) return null
    this.gap = null
    this.isGoingBack = true
    let caret: Caret | null = null
    for (const { id, from, after } of [...step].reverse()) {
      const at = this.items.findIndex((item) => item.id === id)
      const text = this.items[at]?.text ?? ''
      this.set(id, from, after)
      if (from) caret = { id, at: caretAfter(text, from.text) }
      else if (at < 0 || this.isLast(at)) caret = this.last
      else caret = at > 0 ? endOf(this.items[at - 1]!) : { id: this.items[0]!.id, at: 0 }
    }
    this.isGoingBack = false
    others.push(this.step)
    this.show()
    return caret
  }
  /** No paragraph is there from this index on. */
  private isLast(at: number): boolean {
    return !this.items.slice(at).some(({ kind }) => kind === 'memo')
  }

  // ---- what the person does ----------------------------------------------------------

  enter(id: string): void {
    this.focused = id
  }
  leave(id: string): void {
    if (this.focused === id) this.focused = null
    if (this.gap?.id === id) this.gap = null
    else if (this.end.id === id && this.end.text !== '') this.end = { ...this.end, text: '' }
    else return
    this.show()
  }

  /** The whole text of a line, as it is after a letter. */
  type(id: string, text: string): void {
    this.newStep(id)
    const item = this.items.find((one) => one.id === id)
    if (item) this.write(item, text)
    else if (isEmpty(text)) {
      if (this.gap?.id === id) this.gap = { ...this.gap, text }
      else if (this.end.id === id) this.end = { id, text }
      else return
    } else this.begin(id, text)
    this.show()
  }

  /** The first letter of a paragraph. */
  private begin(id: string, text: string): void {
    const { gap } = this
    if (gap?.id !== id) {
      if (this.end.id !== id) return
      this.end = { id: newId(), text: '' }
      return this.set(id, { id, kind: 'memo', atMs: this.nowMs(), text })
    }
    this.gap = null
    const at = this.placeOf(gap.after)
    const below = this.items[at]
    // Behind all others it is a new one. Among them it belongs to its place, and so does its time.
    const atMs = below ? (gap.wasMs ?? this.items[at - 1]?.atMs ?? below.atMs) : this.nowMs()
    this.set(id, { id, kind: 'memo', atMs, text }, gap.after)
  }

  private write(item: NoteItem, text: string): void {
    const { id, kind, atMs } = item
    if (text === item.text) return
    if (kind === 'memo' && isEmpty(text)) {
      const after = this.items[this.items.indexOf(item) - 1]?.id ?? null
      this.set(id, null)
      this.gap = { id, text, after, wasMs: atMs }
    } else this.set(id, { ...item, text })
  }

  /** Enter, with what is selected between `start` and `end`. Null: the caret stays. */
  split(id: string, start: number, end: number): Caret | null {
    const at = this.items.findIndex((one) => one.id === id)
    const item = this.items[at]
    if (!item) return null
    this.newStep()
    const [head, tail] = [item.text.slice(0, start), item.text.slice(end)]
    if (isEmpty(tail)) {
      this.write(item, head)
      // All of it was selected: this is the empty line now.
      const isLeft = this.items.some((one) => one.id === id)
      const isLast = this.isLast(at + 1)
      if (isLeft && !isLast) this.gap = { id: newId(), text: '', after: id, wasMs: null }
      this.show()
      if (!isLeft) return { id, at: 0 }
      return { id: isLast ? this.end.id : this.gap!.id, at: 0 }
    }
    if (isEmpty(head) && item.kind === 'memo') {
      this.write(item, tail)
      this.gap = { id: newId(), text: '', after: this.items[at - 1]?.id ?? null, wasMs: null }
      this.show()
      return { id, at: 0 }
    }
    this.write(item, head)
    const made = { id: newId(), kind: 'memo', atMs: item.atMs, text: tail } as const
    this.set(made.id, made, id)
    this.show()
    return { id: made.id, at: 0 }
  }

  /** Backspace at the beginning of a line. Null: there is nothing to do. */
  joinAbove(id: string): Caret | null {
    const at = this.lines.findIndex((line) => line.id === id)
    const line = this.lines[at]
    const above = this.lines[at - 1]
    if (!line) return null
    if (line.kind === 'mark') return line.text === '' ? this.remove(id) : null
    if (!above) return null
    if (line.atMs === null) {
      if (this.gap?.id === id) this.gap = null
      this.show()
      return endOf(above)
    }
    if (above.atMs === null) {
      this.gap = null
      this.show()
      return { id, at: 0 }
    }
    return above.kind === 'mark' ? endOf(above) : this.join(above, line)
  }

  /** Delete at the end of a line. */
  joinBelow(id: string): Caret | null {
    const at = this.lines.findIndex((line) => line.id === id)
    const line = this.lines[at]
    const below = this.lines[at + 1]
    if (!line || !below) return null
    if (this.gap && (this.gap.id === id || this.gap.id === below.id)) {
      const caret = this.gap.id === id ? { id: below.id, at: 0 } : endOf(line)
      this.gap = null
      this.show()
      return caret
    }
    return below.atMs === null || below.kind === 'mark' ? null : this.join(line, below)
  }

  private join(above: PadLine, line: PadLine): Caret {
    this.newStep()
    // Written before it is deleted: a crash in between leaves it twice and not lost.
    this.write(
      this.items.find(({ id }) => id === above.id)!,
      above.text + line.text,
    )
    this.set(line.id, null)
    this.show()
    return endOf(above)
  }

  /** Gives where the caret goes when it was in that line. */
  remove(id: string): Caret | null {
    const at = this.lines.findIndex((line) => line.id === id)
    const [above, below] = [this.lines[at - 1], this.lines[at + 1]]
    this.newStep()
    this.set(id, null)
    this.show()
    return above ? endOf(above) : below ? { id: below.id, at: 0 } : null
  }

  /** The line above or below, for the arrow keys. */
  beside(id: string, by: -1 | 1): Caret | null {
    const line = this.lines[this.lines.findIndex((one) => one.id === id) + by]
    if (!line) return null
    return by < 0 ? endOf(line) : { id: line.id, at: 0 }
  }
  get last(): Caret {
    return { id: this.end.id, at: 0 }
  }
}
