/**
 * The text of one turn, written in place. React does not draw what is in it: the
 * browser does while a person types, and it is only put right when the note says
 * something else, as after an undo or a replacement.
 */
import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { joinWithPrevious, replaceTurnText, splitTurn, type Turn } from '@genoffice/voice-note'
import type { NoteBook } from '../note/note-book'
import { afterComposing, isComposing } from './composing'
import { asOneLine, caretAfter, mergeTyped } from './typed'

/** A pause this long begins a new step for undo. */
const BURST_MS = 1_000

let lastTypedAt = -Infinity
let burst = 0
/** When somebody typed last, for what would otherwise move the page under their hands. */
export const typedWithin = (ms: number): boolean => performance.now() - lastTypedAt < ms

export const textOfTurn = (id: string): HTMLElement | null =>
  document.querySelector(`[data-text="${CSS.escape(id)}"]`)

/**
 * Puts the caret into a turn that the edit just now has made. Not with the next
 * picture, which may be late: what is typed until then would go to the old place.
 */
export function focusTurn(id: string, offset: number): void {
  flushSync(() => {})
  const element = textOfTurn(id)
  if (!element) return
  element.focus()
  placeCaret(element, offset)
}

function placeCaret(element: HTMLElement, offset: number): void {
  const text = element.firstChild
  const range = document.createRange()
  if (text) range.setStart(text, Math.min(offset, text.textContent!.length))
  else range.setStart(element, 0)
  range.collapse(true)
  const selection = getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

/** How far the caret is into the text, however many pieces the browser keeps it in. */
function caretIn(element: HTMLElement): { start: number; collapsed: boolean } | null {
  const selection = getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!element.contains(range.startContainer)) return null
  const before = document.createRange()
  before.selectNodeContents(element)
  before.setEnd(range.startContainer, range.startOffset)
  return { start: before.toString().length, collapsed: range.collapsed }
}

const caretRects = (element: HTMLElement): { caret: DOMRect; text: DOMRect } | null => {
  const selection = getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const [caret] = selection.getRangeAt(0).getClientRects()
  const all = document.createRange()
  all.selectNodeContents(element)
  return { caret: caret ?? element.getBoundingClientRect(), text: all.getBoundingClientRect() }
}

/** Whether there is no line of this turn above the caret, or none below it. */
function onEdgeLine(element: HTMLElement, way: 'up' | 'down'): boolean {
  const rects = caretRects(element)
  if (!rects) return false
  const { caret, text } = rects
  const half = caret.height / 2
  return way === 'up' ? caret.top - half < text.top : caret.bottom + half > text.bottom
}

/** Into the nearest line of another turn, at the place above or below the caret. */
function enterLine(from: HTMLElement, to: HTMLElement, way: 'up' | 'down'): void {
  const x = caretRects(from)?.caret.left ?? 0
  to.focus()
  to.scrollIntoView({ block: 'nearest' })
  const all = document.createRange()
  all.selectNodeContents(to)
  const { top, bottom, height } = all.getBoundingClientRect()
  const y = way === 'up' ? bottom - Math.min(4, height / 2) : top + Math.min(4, height / 2)
  // Older phones do not know it.
  const place = document.caretPositionFromPoint?.(x, y)
  const inside = place && to.contains(place.offsetNode) && place.offsetNode !== to
  placeCaret(to, inside ? place.offset : way === 'up' ? (to.textContent?.length ?? 0) : 0)
}

export function TurnText({
  turn,
  open,
  label,
  readOnly,
}: {
  turn: Turn
  open: NoteBook
  /** what a screen reader calls this text */
  label: string
  readOnly: boolean
}): ReactElement {
  const ref = useRef<HTMLParagraphElement>(null)
  /** what was last drawn, by the note or by typing */
  const drawn = useRef('')
  const { id, text } = turn

  useLayoutEffect(() => {
    const element = ref.current!
    const put = () => {
      const before = element.textContent ?? ''
      if (before !== text) {
        const caret = document.activeElement === element ? caretIn(element) : null
        element.textContent = text
        // Words the engine adds at the end leave the caret where it is.
        if (caret)
          placeCaret(element, text.startsWith(before) ? caret.start : caretAfter(before, text))
      }
      drawn.current = text
    }
    // While a letter is put together the page keeps its text, and `take` sorts it out.
    if (isComposing() && document.activeElement === element) return
    put()
  }, [text])

  useEffect(() => {
    const element = ref.current!

    /** Brings what is on the page into the note. */
    const take = () => {
      const turnNow = open.turn(id)
      const typed = element.textContent ?? ''
      if (!turnNow || typed === drawn.current) return
      if (!typedWithin(BURST_MS)) burst++
      lastTypedAt = performance.now()
      const next = mergeTyped(drawn.current, typed, turnNow.text)
      drawn.current = typed
      open.edit(replaceTurnText(open.note, id, next), `typing ${id} ${burst}`)
    }
    const split = () => {
      take()
      const caret = caretIn(element)
      if (!caret) return
      const before = open.note.transcript.turns
      open.edit(splitTurn(open.note, id, caret.start))
      const { turns } = open.note.transcript
      if (turns.length === before.length) return
      burst++
      const made = turns[turns.findIndex((one) => one.id === id) + 1]
      if (made) focusTurn(made.id, 0)
    }

    const onInput = (event: Event) => {
      if (!(event as InputEvent).isComposing) take()
    }
    const onBeforeInput = (event: InputEvent) => {
      switch (event.inputType) {
        // Not the key: an input method uses Enter to finish a letter as well.
        case 'insertParagraph':
        case 'insertLineBreak':
          event.preventDefault()
          return afterComposing(split)
        // The note has one history, and the browser's knows nothing of it.
        case 'historyUndo':
        case 'historyRedo':
          return event.preventDefault()
      }
    }
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault()
      const pasted = asOneLine(event.clipboardData?.getData('text/plain') ?? '')
      if (pasted) document.execCommand('insertText', false, pasted)
    }
    const onDrop = (event: DragEvent) => event.preventDefault()
    /** An arrow key goes on into the turn before or after, as in one text. */
    const onArrow = (event: KeyboardEvent): void => {
      const caret = caretIn(element)
      if (!caret?.collapsed || event.shiftKey || event.metaKey) return
      const rtl = getComputedStyle(element).direction === 'rtl'
      const { key } = event
      const by =
        key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : (key === 'ArrowLeft') !== rtl ? -1 : 1
      const { turns } = open.note.transcript
      const next = turns[turns.findIndex((one) => one.id === id) + by]
      const there = next && textOfTurn(next.id)
      if (!there) return
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const way = key === 'ArrowUp' ? 'up' : 'down'
        if (!onEdgeLine(element, way)) return
        event.preventDefault()
        return enterLine(element, there, way)
      }
      if (caret.start !== (by < 0 ? 0 : (element.textContent?.length ?? 0))) return
      event.preventDefault()
      there.focus()
      there.scrollIntoView({ block: 'nearest' })
      placeCaret(there, by < 0 ? (there.textContent?.length ?? 0) : 0)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.altKey) return
      if (event.key.startsWith('Arrow')) return onArrow(event)
      if (event.key !== 'Backspace') return
      const caret = caretIn(element)
      if (!caret?.collapsed || caret.start > 0) return
      const { turns } = open.note.transcript
      const before = turns[turns.findIndex((one) => one.id === id) - 1]
      const joined = joinWithPrevious(open.note, id)
      if (!before || joined === open.note) return
      event.preventDefault()
      const text = joined.transcript.turns.find((one) => one.id === before.id)!.text
      const own = open.turn(id)?.text.length ?? 0
      burst++
      open.edit(joined)
      focusTurn(before.id, text.length - own)
    }
    // The last letter of an input method may come without an `input` of its own.
    const onEnd = () => afterComposing(take)
    const onBlur = () => {
      take()
      burst++
    }
    const listeners = {
      input: onInput,
      beforeinput: onBeforeInput,
      paste: onPaste,
      drop: onDrop,
      keydown: onKeyDown,
      compositionend: onEnd,
      blur: onBlur,
    }
    for (const [type, run] of Object.entries(listeners)) {
      element.addEventListener(type, run as EventListener)
    }
    return () => {
      for (const [type, run] of Object.entries(listeners)) {
        element.removeEventListener(type, run as EventListener)
      }
    }
  }, [open, id])

  return (
    <p
      ref={ref}
      data-text={id}
      dir="auto"
      contentEditable={readOnly ? undefined : 'plaintext-only'}
      suppressContentEditableWarning
      spellCheck={false}
      role={readOnly ? undefined : 'textbox'}
      aria-label={readOnly ? undefined : label}
    />
  )
}
