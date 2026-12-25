/**
 * One undo history over the whole note: text, speakers, marks, memos and sound.
 *
 * A step holds only what changed, by key, not a picture of the note. That keeps
 * hours of typing in a three-hour note small, and it lets an old edit be undone
 * after the engine has added more text, without taking that text away.
 */

import type { Lane, VoiceNote } from '../model/types'

type Keyed = { readonly id: string } | Lane
type Fields = Readonly<Record<string, unknown>>

type Change =
  | { kind: 'value'; from: unknown; to: unknown }
  | { kind: 'fields'; fields: ReadonlyMap<string, Change> }
  /** The stretch of a list between its equal ends, and the item before it. */
  | { kind: 'list'; at: number; after: Keyed | null; from: readonly Keyed[]; to: readonly Keyed[] }

type ListChange = Extract<Change, { kind: 'list' }>

/** What one undo takes back. */
interface Step {
  /** One after the other: what the engine added in between is in none of them. */
  changes: Change[]
  /** The group that may still add to it, although the note was saved or the engine wrote since. */
  lasting: string | null
  /** It took speakers off the list. */
  merged: boolean
  /** How much of the sound the note had in text when it was made. */
  heardMs: number
}

/**
 * Gives what was heard since a step, from `sinceMs` on, to whom it belongs once
 * the step is undone. `before` is the note as it was before that undo.
 */
export type GiveBack = (after: VoiceNote, before: VoiceNote, sinceMs: number) => VoiceNote

export class NoteHistory {
  private current: VoiceNote
  private past: Step[] = []
  private future: Step[] = []
  /** How many steps deep the saved note lies, or null when undo can no longer reach it. */
  private savedDepth: number | null = 0
  /** Lets edits with the same group become one step. */
  private open: { group: string; before: VoiceNote } | null = null
  private giveBack: GiveBack | null = null

  /** `saved` is false for a recovered draft or a note that has no file yet. */
  constructor(note: VoiceNote, saved = true) {
    this.current = note
    if (!saved) this.savedDepth = null
  }

  get note(): VoiceNote {
    return this.current
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  /** An undo can put speakers back on the list that were merged. */
  get mayUnmerge(): boolean {
    return this.past.some(({ merged }) => merged)
  }

  /** The person has changed something that is not saved. */
  get dirty(): boolean {
    return this.savedDepth !== this.past.length
  }

  /**
   * Takes the result of an edit as one step. Edits that follow one another with
   * the same `group`, such as the letters typed into one turn, stay one step
   * until the note is saved or the engine writes. A `lasting` group, such as one
   * answer of an AI, goes on after that too, and only ends with another edit.
   * Returns false when the edit changed nothing.
   */
  edit(next: VoiceNote, group?: string, lasting = false): boolean {
    if (next === this.current) return false
    const before = group !== undefined && this.open?.group === group ? this.open.before : null
    const change = compare(before ?? this.current, next)
    if (before !== null) {
      const { changes } = this.past[this.past.length - 1]!
      changes.pop()
      if (changes.length === 0) this.past.pop()
    }
    const name = (lasting && group) || null
    const last = this.past[this.past.length - 1]
    const goesOn = name !== null && last?.lasting === name
    if (this.savedDepth !== null && this.savedDepth > this.past.length) this.savedDepth = null
    if (change !== null && goesOn) {
      // What was saved is now in the middle of a step, where no undo stops.
      if (this.savedDepth === this.past.length) this.savedDepth = null
      last!.changes.push(change)
      last!.merged ||= takesOff(this.current, next)
    } else if (change !== null) {
      const step = { changes: [change], lasting: name }
      this.past.push({ ...step, ...reached(before ?? this.current, next) })
    }
    this.future = []
    this.open =
      group !== undefined && change !== null ? { group, before: before ?? this.current } : null
    this.current = next
    return true
  }

  /** One undo takes back all that this `lasting` group did, and nothing else. */
  undoesAllOf(group: string): boolean {
    const own = this.past.filter(({ lasting }) => lasting === group)
    return own.length === 1 && own[0] === this.past[this.past.length - 1]
  }

  /**
   * Takes a change the person did not make, such as new text from the engine. It
   * is no step. `giveBack` knows whose voice the text is.
   */
  absorb(next: VoiceNote, giveBack: GiveBack | null = null): void {
    this.open = null
    if (next.transcript.nextMs > this.current.transcript.nextMs) this.dropWhatHadMore()
    this.current = next
    this.giveBack = giveBack ?? this.giveBack
  }

  /**
   * A text heard again was undone, and the old one goes on from where it was. To redo the
   * undone one would now put both side by side, so it goes, with all that was done after it.
   */
  private dropWhatHadMore(): void {
    const { nextMs } = this.current.transcript
    const last = this.future.map(({ heardMs }) => heardMs > nextMs).lastIndexOf(true)
    if (last < 0) return
    this.future = this.future.slice(last + 1)
    const depth = this.past.length + this.future.length
    if (this.savedDepth !== null && this.savedDepth > depth) this.savedDepth = null
  }

  undo(): boolean {
    return this.step(this.past, this.future, 'undo')
  }

  redo(): boolean {
    return this.step(this.future, this.past, 'redo')
  }

  markSaved(): void {
    this.open = null
    this.savedDepth = this.past.length
  }

  private step(from: Step[], to: Step[], way: 'undo' | 'redo'): boolean {
    const step = from.pop()
    if (step === undefined) return false
    this.open = null
    const before = this.current
    const changes = way === 'undo' ? step.changes.map(reverse).reverse() : step.changes
    let after = keepWhoSpeaks(before, changes.reduce<unknown>(apply, before) as VoiceNote)
    if (way === 'undo' && (step.merged || this.mayUnmerge)) {
      after = this.giveBack?.(after, before, step.heardMs) ?? after
    }
    this.current = after
    // With what the engine has added since, going back is more than the step was. The way
    // back from here is taken from the two notes, so that it always ends where this began.
    const [undone, done] = way === 'undo' ? [after, before] : [before, after]
    const change = compare(undone, done)
    to.push({
      changes: change === null ? [] : [change],
      lasting: step.lasting,
      ...(way === 'undo' ? { merged: step.merged, heardMs: step.heardMs } : reached(undone, done)),
    })
    return true
  }
}

const takesOff = (from: VoiceNote, to: VoiceNote): boolean => {
  const listed = new Set(to.transcript.speakers.map(({ id }) => id))
  return from.transcript.speakers.some(({ id }) => !listed.has(id))
}

const reached = (from: VoiceNote, to: VoiceNote): Pick<Step, 'merged' | 'heardMs'> => ({
  merged: takesOff(from, to),
  heardMs: to.transcript.nextMs,
})

/**
 * A step may take a speaker off the list, as redoing a merge does. When the
 * engine has written down more of what that speaker says since the step was
 * made, the speaker has to stay.
 */
function keepWhoSpeaks(before: VoiceNote, after: VoiceNote): VoiceNote {
  const { speakers, turns, lanes } = after.transcript
  const listed = new Set(speakers.map((speaker) => speaker.id))
  const gone = before.transcript.speakers.filter((speaker) => !listed.has(speaker.id))
  if (gone.length === 0) return after
  const speaking = new Set([...turns, ...lanes].map((item) => item.speaker))
  const kept = gone.filter((speaker) => speaking.has(speaker.id))
  if (kept.length === 0) return after
  return { ...after, transcript: { ...after.transcript, speakers: [...speakers, ...kept] } }
}

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Lanes have no id. The same speaker at the same time is the same lane. */
const keyOf = (item: Keyed): string =>
  'id' in item && typeof item.id === 'string'
    ? item.id
    : `${(item as Lane).speaker} ${(item as Lane).startMs} ${(item as Lane).endMs}`

const isKeyedList = (value: unknown): value is readonly Keyed[] =>
  Array.isArray(value) &&
  value.every((item) => isFields(item) && ('id' in item || 'speaker' in item))

const timeOf = (item: Keyed): number => {
  const { startMs, atMs } = item as { startMs?: number; atMs?: number }
  return startMs ?? atMs ?? 0
}

function compare(from: unknown, to: unknown): Change | null {
  if (from === to) return null
  if (isKeyedList(from) && isKeyedList(to)) return compareLists(from, to)
  if (!isFields(from) || !isFields(to)) return { kind: 'value', from, to }
  const fields = new Map<string, Change>()
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const change = compare(from[key], to[key])
    if (change !== null) fields.set(key, change)
  }
  return fields.size > 0 ? { kind: 'fields', fields } : null
}

/** Most edits touch one item among thousands, so this only looks in from both ends. */
function compareLists(from: readonly Keyed[], to: readonly Keyed[]): Change | null {
  const same = (a: Keyed, b: Keyed) => a === b || compare(a, b) === null
  const shorter = Math.min(from.length, to.length)
  let at = 0
  while (at < shorter && same(from[at]!, to[at]!)) at++
  let tail = 0
  while (tail < shorter - at && same(from[from.length - 1 - tail]!, to[to.length - 1 - tail]!)) {
    tail++
  }
  if (at + tail === from.length && at + tail === to.length) return null
  return {
    kind: 'list',
    at,
    after: from[at - 1] ?? null,
    from: from.slice(at, from.length - tail),
    to: to.slice(at, to.length - tail),
  }
}

function reverse(change: Change): Change {
  if (change.kind !== 'fields') return { ...change, from: change.to, to: change.from } as Change
  const fields = new Map([...change.fields].map(([key, inner]) => [key, reverse(inner)]))
  return { kind: 'fields', fields }
}

function apply(value: unknown, change: Change): unknown {
  if (change.kind === 'value') return change.to
  if (change.kind === 'list') return applyToList(value as readonly Keyed[], change)
  const out: Record<string, unknown> = { ...(value as Fields) }
  for (const [key, inner] of change.fields) {
    const next = apply(out[key], inner)
    if (next === undefined) delete out[key]
    else out[key] = next
  }
  return out
}

function applyToList(list: readonly Keyed[], change: ListChange): readonly Keyed[] {
  const { at, after, from, to } = change
  const before = new Set(from.map(keyOf))
  const added = new Set(to.map(keyOf).filter((key) => !before.has(key)))
  const untouched =
    (list[at - 1] ?? null) === after &&
    from.every((item, i) => list[at + i] === item) &&
    // Something that was kept although a step took it away must not come back twice.
    (added.size === 0 || !list.some((item) => added.has(keyOf(item))))
  if (untouched) return [...list.slice(0, at), ...to, ...list.slice(at + from.length)]
  return applyByKey(list, change)
}

/** The list has changed since the step was made, so each item is looked up on its own. */
function applyByKey(list: readonly Keyed[], { after, from, to }: ListChange): readonly Keyed[] {
  const before = new Map(from.map((item) => [keyOf(item), item]))
  const staying = to.map(keyOf).filter((key) => before.has(key))
  const order = new Set(staying)
  // Items that changed places are taken out and put back in.
  const moved = [...before.keys()]
    .filter((key) => order.has(key))
    .some((key, i) => key !== staying[i])
  const changes = new Map<string, Change | null>()
  const added = new Map<string | null, Keyed[]>()
  let previous = after && keyOf(after)
  for (const item of to) {
    const key = keyOf(item)
    const old = before.get(key)
    if (old !== undefined && !moved) changes.set(key, compare(old, item))
    else added.set(previous, [...(added.get(previous) ?? []), item])
    previous = key
  }

  const out: Keyed[] = []
  const present = new Set(list.map(keyOf).filter((key) => !before.has(key) || changes.has(key)))
  const follow = (first: string | null) => {
    const next = added.get(first) ?? []
    added.delete(first)
    for (let item = next.shift(); item !== undefined; item = next.shift()) {
      const key = keyOf(item)
      if (!present.has(key)) out.push(item)
      next.unshift(...(added.get(key) ?? []))
      added.delete(key)
    }
  }
  follow(null)
  for (const item of list) {
    const key = keyOf(item)
    const change = changes.get(key)
    if (present.has(key)) out.push(change ? (apply(item, change) as Keyed) : item)
    follow(key)
  }
  if (added.size === 0) return out
  // What these followed is gone since, so time decides. Speakers have none and stay in order.
  for (const left of added.values()) out.push(...left)
  return out.sort((a, b) => timeOf(a) - timeOf(b))
}
