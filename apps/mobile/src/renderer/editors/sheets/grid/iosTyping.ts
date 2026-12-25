/**
 * Typing Korean into a cell on an iPhone or iPad.
 *
 * The iOS Korean keyboard reports no composition events. It rewrites the syllable in the input as it
 * grows: ㅇ, then delete it and insert 어, then delete that and insert 엄, and a consonant that moves
 * on is one delete and two inserts (엄 → 어, 머). Univer empties its hidden input after every key and
 * every input event and puts what it found there at the caret, so the delete finds nothing to delete
 * and every step stays in the cell; and two inserts of one key both go in at the caret from before
 * the first (어머니 came out as "ㅇ어엄머먼니머어" or "ㅇㅓㅁㅓㄴㅣ").
 *
 * Here the input keeps its text while it is being typed into, and what changed in it since the last
 * event is put into the editor's document through Univer's own input pipeline, at a place counted here
 * and not read from Univer's caret, which follows a moment later. That stretch of typing (`Typed`) ends,
 * and the input is emptied, when the caret may go elsewhere: a key that is not text, a touch, a paste, a
 * composition, the focus going, the edit ending, or a document that no longer holds what was typed.
 *
 * Only on iOS: everywhere else Korean arrives as composition events, which Univer handles.
 */
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY, ICommandService } from '@univerjs/core'
import { DocSelectionRenderService, MoveCursorOperation } from '@univerjs/docs-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

/** docs-ui puts `__editor_<unit id>` on each editor's hidden input. */
const EDITOR_ID_PREFIX = '__editor_'

/**
 * The delete half of a rewritten syllable waits this long (ms) for its insert (about 26 ms on an
 * iPhone): the cell would lose the character's style with the character, and flicker.
 */
export const REWRITE_WAIT_MS = 100

/** The same test the HWP editor uses; an iPad calls itself a Mac. */
export function isIos(nav: Navigator = navigator): boolean {
  return (
    /iPad|iPhone|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1)
  )
}

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff

/** What turns `before` into `after`: at `at`, `removed` code units go and `inserted` comes. */
export function textChange(
  before: string,
  after: string,
): { at: number; removed: number; inserted: string } {
  const shorter = Math.min(before.length, after.length)
  let at = 0
  while (at < shorter && before.charCodeAt(at) === after.charCodeAt(at)) at += 1
  if (at > 0 && isHigh(before.charCodeAt(at - 1))) at -= 1
  let tail = 0
  while (
    tail < shorter - at &&
    before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
  ) {
    tail += 1
  }
  if (tail > 0 && isLow(before.charCodeAt(before.length - tail))) tail -= 1
  return {
    at,
    removed: before.length - tail - at,
    inserted: after.slice(at, after.length - tail),
  }
}

interface TextRange {
  startOffset: number
  endOffset: number
  collapsed: boolean
  segmentId?: string
}

/** What Univer's input pipeline takes (docs-ui `IEditorInputConfig`). */
interface InputConfig {
  event: Event
  content: string
  activeRange: TextRange | null
  rangeList: TextRange[]
}

/** The parts of docs-ui's DocSelectionRenderService (0.25.1) this feeds. */
interface EditorService {
  _onInputBefore$: { next(config: InputConfig): void }
  _onInput$: { next(config: InputConfig): void }
  _getActiveRange(): TextRange | null
  _getAllTextRanges(): TextRange[]
  _context: { unit: { getBody(): { dataStream: string } | undefined } }
}

/** One stretch of typing: `text` is in the input, and in the document from `start` on. */
interface Typed {
  readonly input: HTMLElement
  readonly unitId: string
  readonly start: number
  text: string
}

export interface IosTyping {
  /** Univer is up; until then nothing is taken over. */
  attach(runtime: UniverRuntime): void
  /** Text is being typed: refocusing the input would cut the keyboard's syllable off. */
  typing(): boolean
  /** The caret or the text is about to change from elsewhere. */
  finish(): void
  dispose(): void
}

const NONE: IosTyping = {
  attach: () => {},
  typing: () => false,
  finish: () => {},
  dispose: () => {},
}

/**
 * Create it before Univer: Univer's shortcuts listen on the window too, and a Backspace inside the
 * typed text must not reach them.
 */
export function installIosTyping(enabled: boolean = isIos()): IosTyping {
  if (!enabled) return NONE
  let runtime: UniverRuntime | null = null
  let typed: Typed | null = null
  /** The document is being written; what Univer does to the focus meanwhile is not the person's. */
  let writing = false
  let composing = false
  let caretMoves: { dispose(): void } | null = null
  let lastKey = ''
  let rewrite: ReturnType<typeof setTimeout> | null = null

  const editorInput = (target: EventTarget | null): HTMLElement | null =>
    target instanceof HTMLElement &&
    target.dataset.uComp === 'editor' &&
    target.id.startsWith(EDITOR_ID_PREFIX)
      ? target
      : null

  const serviceOf = (unitId: string): EditorService | null => {
    const render = runtime?.univer.__getInjector().get(IRenderManagerService).getRenderById(unitId)
    return (render?.with(DocSelectionRenderService) as unknown as EditorService | undefined) ?? null
  }
  const editorIsOpen = () =>
    runtime?.univer.__getInjector().get(IEditorBridgeService).isVisible().visible === true

  // a contenteditable may hold a space at its end as a no-break space
  const textOf = (input: HTMLElement) => (input.textContent ?? '').replaceAll('\u00a0', ' ')

  /** Puts what changed in the input into the document. False: it could not go in. */
  const write = (input: HTMLElement): boolean => {
    const unitId = input.id.slice(EDITOR_ID_PREFIX.length)
    const service = serviceOf(unitId)
    if (!service) return false
    const text = textOf(input)
    const before = typed?.text ?? ''
    const { at, removed, inserted } = textChange(before, text)
    if (removed === 0 && inserted === '') return true

    const event = new InputEvent('input', { inputType: 'insertText', data: inserted })
    const config: InputConfig = {
      event,
      content: inserted,
      activeRange: service._getActiveRange(),
      rangeList: service._getAllTextRanges(),
    }
    // A selected cell that is typed over opens here, emptied.
    service._onInputBefore$.next(config)
    if (unitId === DOCS_NORMAL_EDITOR_UNIT_ID_KEY && !editorIsOpen()) return false

    const stream = () => service._context.unit.getBody()?.dataStream ?? ''
    const end = Math.max(0, stream().length - 2)
    if (!typed) {
      const caret = service._getActiveRange() ?? config.activeRange
      const startOffset = Math.min(caret?.startOffset ?? 0, end)
      const endOffset = Math.min(caret?.endOffset ?? 0, end)
      config.activeRange = {
        ...caret,
        startOffset,
        endOffset,
        collapsed: startOffset === endOffset,
      }
      typed = { input, unitId, start: startOffset, text: '' }
    } else {
      const { start } = typed
      if (stream().slice(start, start + before.length) !== before) return false
      config.activeRange = {
        segmentId: '',
        ...service._getActiveRange(),
        startOffset: start + at,
        endOffset: start + at + removed,
        collapsed: removed === 0,
      }
    }
    config.rangeList = [config.activeRange]
    typed.text = text
    // docs-ui's input controller changes the document before this returns; only the caret is late
    service._onInput$.next(config)
    const { start } = typed
    return textOf(input) === text && stream().slice(start, start + text.length) === text
  }

  const flush = (input: HTMLElement) => {
    if (rewrite) clearTimeout(rewrite)
    rewrite = null
    if (writing) return
    writing = true
    let written = false
    try {
      written = write(input)
    } finally {
      writing = false
      if (!written) {
        typed = null
        input.textContent = ''
      }
    }
  }

  const finish = () => {
    if (!typed || writing) return
    if (rewrite) flush(typed.input)
    if (typed) typed.input.textContent = ''
    typed = null
  }

  /** On the window, before Univer's shortcuts. */
  const onKeyFirst = (event: KeyboardEvent) => {
    const input = editorInput(event.target)
    if (!input || composing || event.isComposing) return
    lastKey = event.key
    if (isTextKey(event) || MODIFIER_KEYS.has(event.key)) return
    if (
      event.key === 'Backspace' &&
      !(event.ctrlKey || event.metaKey || event.altKey) &&
      typed?.input === input &&
      typed.text !== ''
    ) {
      // the input's own: its input event takes the character out of the document
      event.stopImmediatePropagation()
      return
    }
    finish()
  }
  /** On the document, after Univer's shortcuts and before the input, which Univer would empty. */
  const onKeyLast = (event: KeyboardEvent) => {
    if (!editorInput(event.target) || composing || event.isComposing) return
    if (event.defaultPrevented) finish()
    else if (isTextKey(event) || MODIFIER_KEYS.has(event.key)) event.stopPropagation()
  }

  const onInput = (raw: Event) => {
    const event = raw as InputEvent
    const input = editorInput(event.target)
    if (!input || !runtime || composing || event.isComposing) return
    const type = event.inputType
    if (type.startsWith('history') || type === 'insertParagraph' || type === 'insertLineBreak') {
      finish()
      return
    }
    event.stopImmediatePropagation()
    if (typed && typed.input !== input) finish()
    if (typed && type.startsWith('delete') && lastKey !== 'Backspace') {
      if (rewrite) clearTimeout(rewrite)
      rewrite = setTimeout(() => flush(input), REWRITE_WAIT_MS)
      return
    }
    flush(input)
  }

  const onCompositionStart = (event: Event) => {
    if (!editorInput(event.target)) return
    finish()
    composing = true
  }
  const onCompositionEnd = () => {
    composing = false
  }
  const onFocusChange = (event: Event) => {
    const input = editorInput(event.target)
    if (!input) return
    // the keyboard sees whole words now: it must not correct a formula or its quotes
    if (event.type === 'focus') {
      input.setAttribute('autocorrect', 'off')
      input.setAttribute('autocapitalize', 'off')
      input.setAttribute('spellcheck', 'false')
    }
    composing = false
    finish()
  }

  window.addEventListener('keydown', onKeyFirst, true)
  window.addEventListener('pointerdown', finish, true)
  document.addEventListener('keydown', onKeyLast, true)
  document.addEventListener('input', onInput, true)
  document.addEventListener('compositionstart', onCompositionStart, true)
  document.addEventListener('compositionend', onCompositionEnd, true)
  document.addEventListener('focus', onFocusChange, true)
  document.addEventListener('blur', onFocusChange, true)
  document.addEventListener('paste', finish, true)
  document.addEventListener('cut', finish, true)

  return {
    attach(started) {
      runtime = started
      // the keyboard bar steps the caret back into the brackets it typed
      caretMoves = started.univer
        .__getInjector()
        .get(ICommandService)
        .beforeCommandExecuted((command) => {
          if (command.id === MoveCursorOperation.id) finish()
        })
    },
    typing: () => writing || typed !== null,
    finish,
    dispose() {
      finish()
      caretMoves?.dispose()
      runtime = null
      window.removeEventListener('keydown', onKeyFirst, true)
      window.removeEventListener('pointerdown', finish, true)
      document.removeEventListener('keydown', onKeyLast, true)
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('compositionstart', onCompositionStart, true)
      document.removeEventListener('compositionend', onCompositionEnd, true)
      document.removeEventListener('focus', onFocusChange, true)
      document.removeEventListener('blur', onFocusChange, true)
      document.removeEventListener('paste', finish, true)
      document.removeEventListener('cut', finish, true)
    },
  }
}

const MODIFIER_KEYS = new Set(['Shift', 'CapsLock', 'Alt', 'Control', 'Meta', 'HangulMode'])

/** A key that puts text in. The iOS keyboard may not name it (`Unidentified`, or keyCode 229). */
function isTextKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey) return false
  if (event.key === 'Unidentified' || event.key === 'Process') return true
  return [...event.key].length === 1
}
