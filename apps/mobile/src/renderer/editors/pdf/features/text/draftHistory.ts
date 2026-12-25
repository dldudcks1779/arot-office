// The undo and redo of a text box while it is being typed in: steps of typing and of style
// changes, apart from the document's own history (which a box joins as one step when it is
// confirmed). Pure; useTextFeature.tsx owns the open draft.
import type { TextDraft } from './textModel'

/** Typing this long apart starts a new step. */
const STEP_PAUSE_MS = 1000
/** More characters than this in one change is a paste or a whole word: a step of its own. */
const TYPED_CHARS = 2
/** A single box never needs more; the oldest go first. */
const MAX_STEPS = 200

/** What the person changes in a draft; the rest (fonts read later, the cover) stays as it is. */
const USER_FIELDS = ['value', 'fontSize', 'size', 'color', 'font', 'bold', 'widthPt', 'at'] as const

type Fields = Readonly<Record<string, unknown>>

/** The corner is worked out anew by every width change: only rounding apart is the same place. */
function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => sameValue(v, b[i]))
  return a === b
}

/** Whether the person changed anything between two states of one draft. */
export function draftDiffers(a: TextDraft, b: TextDraft): boolean {
  return USER_FIELDS.some(
    (k) => !sameValue((a as unknown as Fields)[k], (b as unknown as Fields)[k]),
  )
}

function withUserFields(draft: TextDraft, from: TextDraft): TextDraft {
  const next: Record<string, unknown> = { ...draft }
  // the page `at` was taken on goes with it
  for (const k of [...USER_FIELDS, 'geom']) {
    if (k in from) next[k] = (from as unknown as Fields)[k]
    else delete next[k]
  }
  return next as unknown as TextDraft
}

/** Whether `to` goes on with the word being typed in `from`. */
function sameWord(from: string, to: string): boolean {
  if (Math.abs(to.length - from.length) > TYPED_CHARS) return false
  let at = 0
  while (at < from.length && from[at] === to[at]) at += 1
  return !(at > 0 && at < to.length && /\s/.test(from[at - 1]!) && !/\s/.test(to[at]!))
}

export interface DraftHistory {
  /** The person changed the open draft. Changes in a row with the same `drag` are one step. */
  record(from: TextDraft, to: TextDraft, drag?: object): void
  /** The draft one step back or forward; null when there is none. */
  undo(now: TextDraft): TextDraft | null
  redo(now: TextDraft): TextDraft | null
  canRedo(): boolean
  /** Another box was opened, or none is open. */
  clear(): void
}

export function createDraftHistory(now: () => number = () => Date.now()): DraftHistory {
  let past: TextDraft[] = []
  let future: TextDraft[] = []
  let typing: { at: number; grows: boolean } | null = null
  let dragging: object | null = null

  const clear = () => {
    past = []
    future = []
    typing = null
    dragging = null
  }
  return {
    clear,
    record(from, to, drag) {
      if (!draftDiffers(from, to)) return
      const at = now()
      const typed = !draftDiffers({ ...from, value: to.value }, to)
      const grows = to.value.length >= from.value.length
      const goesOn =
        typed &&
        typing !== null &&
        typing.grows === grows &&
        at - typing.at < STEP_PAUSE_MS &&
        sameWord(from.value, to.value)
      const sameDrag = drag !== undefined && drag === dragging
      if (!goesOn && !sameDrag) past = [...past.slice(1 - MAX_STEPS), from]
      typing = typed ? { at, grows } : null
      dragging = drag ?? null
      future = []
    },
    undo(current) {
      const back = past.at(-1)
      if (!back) return null
      past = past.slice(0, -1)
      future = [...future, current]
      typing = null
      dragging = null
      return withUserFields(current, back)
    },
    redo(current) {
      const next = future.at(-1)
      if (!next) return null
      future = future.slice(0, -1)
      past = [...past, current]
      typing = null
      dragging = null
      return withUserFields(current, next)
    },
    canRedo: () => future.length > 0,
  }
}
