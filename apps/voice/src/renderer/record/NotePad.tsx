/**
 * The page a person writes on during a recording: see `pad.ts` for what its lines do.
 * The window and the phone app share it. Each gives its own words, icons and desk,
 * and the look of the `vn-pad` classes.
 */
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { formatNoteTime, type NoteItem } from '@genoffice/voice-note'
import { TextBox } from '../components/TextBox'
import { afterComposing } from '../editor/composing'
import { Pad, type Caret, type PadDesk, type PadLine } from './pad'

export interface PadParts {
  /** what a screen reader calls an empty line, and one with something in it */
  write: string
  edit(time: string): string
  /** stands in the first line until something is written */
  hint: string
  mark: string
  markIcon: ReactNode
  /** a button that deletes the line of this time */
  remove(time: string, onRemove: () => void): ReactNode
}

const fieldOf = (id: string): HTMLTextAreaElement | null =>
  document.querySelector(`[data-pad-line="${CSS.escape(id)}"]`)

/**
 * Whether the caret is in the first line of a paragraph, or in the last: from there an arrow key
 * leaves it. Where lines break only a layout knows, so the text is laid out once more.
 */
function isAtEdge({ value, parentElement }: HTMLTextAreaElement, at: number, by: -1 | 1): boolean {
  const copy = document.createElement('span')
  // The last line may be empty.
  copy.textContent = `${value}\u200b`
  parentElement!.append(copy)
  const letter = document.createRange()
  const [here, edge] = [at, by < 0 ? 0 : value.length].map((i) => {
    letter.setStart(copy.firstChild!, i)
    letter.setEnd(copy.firstChild!, i + 1)
    return letter.getBoundingClientRect()
  })
  copy.remove()
  return Math.abs(here!.top - edge!.top) < edge!.height / 2
}

/** The line may have been made just now, and what is typed next belongs into it. */
function goTo(caret: Caret | null): void {
  flushSync(() => {})
  const field = caret && fieldOf(caret.id)
  field?.focus()
  field?.setSelectionRange(caret!.at, caret!.at)
}

/** Not the browser's own: each paragraph is a field, and one step may change several. */
const goBack = (pad: Pad, isUndo: boolean): void =>
  afterComposing(() => goTo(isUndo ? pad.undo() : pad.redo()))

const Line = memo(function Line({
  pad,
  line,
  fromMs,
  hint,
  parts,
}: {
  pad: Pad
  line: PadLine
  fromMs: number
  hint: string | undefined
  parts: PadParts
}): ReactElement {
  const { id, kind, atMs, text } = line
  const row = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  /** Shift was held with the last Enter: a new line in this paragraph. */
  const breaks = useRef(false)
  const time = atMs === null ? '' : formatNoteTime(atMs + fromMs)

  useEffect(() => {
    const element = field.current!
    const split = () => {
      pad.type(id, element.value)
      goTo(pad.split(id, element.selectionStart, element.selectionEnd))
    }
    // Not the key: an input method uses Enter to finish a letter as well.
    const onBeforeInput = (event: InputEvent) => {
      const { inputType } = event
      const isUndo = inputType === 'historyUndo'
      const isEnter = inputType === 'insertLineBreak' || inputType === 'insertParagraph'
      if (isUndo || inputType === 'historyRedo') goBack(pad, isUndo)
      else if (isEnter && !breaks.current) afterComposing(split)
      else return
      event.preventDefault()
    }
    element.addEventListener('beforeinput', onBeforeInput)
    return () => element.removeEventListener('beforeinput', onBeforeInput)
  }, [pad, id])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, nativeEvent, currentTarget: element } = event
    if (key === 'Enter') breaks.current = shiftKey
    if (nativeEvent.isComposing || nativeEvent.keyCode === 229) return
    if (shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    const { selectionStart: at, selectionEnd, value } = element
    if (at !== selectionEnd) return
    const go = (caret: Caret | null) => {
      if (!caret) return
      event.preventDefault()
      goTo(caret)
    }
    const isAtEnd = at === value.length
    switch (key) {
      case 'Backspace':
        return at === 0 ? go(pad.joinAbove(id)) : undefined
      case 'Delete':
        return isAtEnd ? go(pad.joinBelow(id)) : undefined
      case 'ArrowLeft':
      case 'ArrowRight': {
        const isBack = (key === 'ArrowLeft') !== (getComputedStyle(element).direction === 'rtl')
        return (isBack ? at === 0 : isAtEnd) ? go(pad.beside(id, isBack ? -1 : 1)) : undefined
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        const by = key === 'ArrowUp' ? -1 : 1
        return isAtEdge(element, at, by) ? go(pad.beside(id, by)) : undefined
      }
    }
  }

  return (
    <div ref={row} className="vn-pad-line" data-kind={kind}>
      <span className="vn-time">{time}</span>
      {kind === 'mark' && parts.markIcon}
      <TextBox
        ref={field}
        data-pad-line={id}
        aria-label={atMs === null ? parts.write : parts.edit(time)}
        placeholder={kind === 'mark' ? parts.mark : hint}
        value={text}
        onChange={(event) => pad.type(id, event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => pad.enter(id)}
        onBlur={() => {
          // Another window is in front now, and the person comes back to this line.
          if (document.activeElement !== field.current) pad.leave(id)
        }}
      />
      {atMs !== null &&
        parts.remove(time, () => {
          const wasHere = row.current?.contains(document.activeElement)
          const caret = pad.remove(id)
          if (wasHere) goTo(caret)
        })}
    </div>
  )
})

export const NotePad = memo(function NotePad({
  items,
  fromMs,
  desk,
  nowMs,
  parts,
  onFailed,
  onMenu,
}: {
  items: readonly NoteItem[]
  /** where this recording begins in its note */
  fromMs: number
  /** The desk, `nowMs` and `onFailed` are those of the first picture. */
  desk: PadDesk
  /** how long this recording is by now */
  nowMs(): number
  parts: PadParts
  /** a line could not be kept */
  onFailed(): void
  /** Hears the menu of the window, which on a Mac takes the keys first. */
  onMenu?(listener: (command: string) => void): () => void
}): ReactElement {
  const [pad] = useState(() => new Pad(items, desk, nowMs, onFailed))
  useLayoutEffect(() => pad.take(items), [pad, items])
  const lines = useSyncExternalStore(pad.subscribe, pad.getLines)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { code, shiftKey, altKey } = event
      const isUndo = code === 'KeyZ' && !shiftKey
      const isRedo = shiftKey ? code === 'KeyZ' : code === 'KeyY'
      if (!(event.ctrlKey || event.metaKey) || altKey || !(isUndo || isRedo)) return
      event.preventDefault()
      goBack(pad, isUndo)
    }
    window.addEventListener('keydown', onKey)
    const deafen = onMenu?.((command) => {
      if (command === 'undo' || command === 'redo') goBack(pad, command === 'undo')
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      deafen?.()
    }
  }, [pad, onMenu])
  return (
    <div
      className="vn-pad"
      onClick={(event) => {
        // Below the last line, as on paper.
        if (event.target === event.currentTarget) goTo(pad.last)
      }}
    >
      {lines.map((line) => (
        <Line
          key={line.id}
          pad={pad}
          line={line}
          fromMs={fromMs}
          hint={lines.length === 1 ? parts.hint : undefined}
          parts={parts}
        />
      ))}
    </div>
  )
})
