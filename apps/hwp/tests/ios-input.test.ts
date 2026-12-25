import { describe, expect, it } from 'vitest'
import {
  caretKey,
  iosCaretMoved,
  iosMirrorEnds,
  iosOwnsComposition,
  iosOwnsKey,
  iosTextInput,
} from '../studio-plugin/ios-input.mjs'

/*
 * A studio stand-in: one table-cell paragraph, a caret, the hidden input, and the event handlers
 * as the studio-ios-input-* patches leave them (input-handler-text.ts onInput and the
 * composition handlers, input-handler-keyboard.ts onKeyDown, input-handler.ts updateCaret).
 * `ios: false` is the PC and Android studio, whose textarea the patches do not touch.
 *
 * The keyboard is played as iOS WebKit delivers it to the hidden contenteditable div: a key the
 * page does not cancel changes the div's text and fires `input`; a Hangul syllable that grows
 * (ㅇ → 우 → 워 → 월) is a deleteContentBackward and an insertText of the new syllable, or, when
 * WebKit reports a composition, compositionstart, input with the div's text, compositionend.
 */

type Pos = {
  sectionIndex: number
  paragraphIndex: number
  charOffset: number
  parentParaIndex?: number
  controlIndex?: number
  cellIndex?: number
  cellParaIndex?: number
}

const cell = (charOffset: number): Pos => ({
  sectionIndex: 0,
  paragraphIndex: 3,
  charOffset,
  parentParaIndex: 3,
  controlIndex: 0,
  cellIndex: 5,
  cellParaIndex: 0,
})

/** What the studio did before the patches, on iOS: its fallback and its IME path, as written. */
const UPSTREAM = 'upstream'

function makeStudio(text: string, caret: number, ios: boolean | typeof UPSTREAM) {
  const isIOS = ios !== false
  const textarea = {
    value: '',
    focus() {},
  }
  let selection = false
  const cursor = {
    pos: cell(caret),
    getPosition: () => ({ ...cursor.pos }),
    getRect: () => ({ pageIndex: 0 }),
    moveTo(p: Pos) {
      cursor.pos = { ...p }
      selection = false
    },
    hasSelection: () => selection,
    isInHeaderFooter: () => false,
    isInFootnote: () => false,
  }
  const ih: any = {
    _isIOS: isIOS,
    isComposing: false,
    compositionAnchor: null as Pos | null,
    compositionLength: 0,
    _iosAnchor: null,
    _iosLength: 0,
    _iosPrevText: '',
    _iosInputTimer: null,
    textarea,
    cursor,
    doc: text,
    edits: 0,
    /** The history: each record is one undo step. */
    records: [] as { at: number; text: string }[],
    /** The studio's end of its iOS typing (input-handler-text.ts v0.9.3), with the hook in it. */
    finishIOSInput() {
      const anchor = ih._iosAnchor
      if (!anchor) return
      iosMirrorEnds(ih)
      const typed = ih._iosPrevText
      ih._iosAnchor = null
      ih._iosLength = 0
      ih._iosPrevText = ''
      textarea.value = ''
      if (typed) ih.records.push({ at: anchor.charOffset, text: typed })
    },
    canInsertTextInFormMode: () => true,
    prepareClickHereInputPosition: () => null,
    resetRawTextMutationEffects() {},
    consumeRawTextMutationBeforeCursor: () => false,
    afterTextInputEdit() {
      // the studio draws the caret again after an edit
      ih.updateCaret()
    },
    replaceTextAtRaw(p: Pos, count: number, s: string) {
      const chars = [...ih.doc]
      chars.splice(p.charOffset, count, ...s)
      ih.doc = chars.join('')
      ih.edits += 1
    },
    updateCaret() {
      if (ios !== UPSTREAM) iosCaretMoved(ih)
    },
  }
  const patched = ios !== UPSTREAM

  const onInput = () => {
    const value = textarea.value
    if (ih.isComposing && ih.compositionAnchor) {
      ih.replaceTextAtRaw(ih.compositionAnchor, ih.compositionLength, value)
      ih.compositionLength = [...value].length
      cursor.moveTo({
        ...ih.compositionAnchor,
        charOffset: ih.compositionAnchor.charOffset + ih.compositionLength,
      })
      ih.updateCaret()
      return
    }
    if (isIOS) {
      if (patched) {
        iosTextInput(ih, value)
        return
      }
      // rhwp-studio v0.9.1 input-handler-text.ts, the iOS fallback
      if (!ih._iosAnchor) {
        ih._iosAnchor = cursor.getPosition()
        ih._iosLength = 0
      }
      ih.replaceTextAtRaw(ih._iosAnchor, ih._iosLength, value)
      ih._iosLength = [...value].length
      cursor.moveTo({ ...ih._iosAnchor, charOffset: ih._iosAnchor.charOffset + value.length })
      ih.afterTextInputEdit()
      return
    }
    if (!value) return
    textarea.value = ''
    ih.replaceTextAtRaw(cursor.getPosition(), 0, value)
    cursor.moveTo({ ...cursor.pos, charOffset: cursor.pos.charOffset + [...value].length })
    ih.updateCaret()
  }

  /** The studio's keydown for Backspace with no selection; true when it cancelled the key. */
  const onKeyDown = (key: string, keyCode: number): boolean => {
    if (patched && iosOwnsKey(ih, { key })) return false
    if (keyCode === 229) return false
    if (key !== 'Backspace') return false
    const at = cursor.pos.charOffset
    if (at > 0) {
      ih.replaceTextAtRaw(cell(at - 1), 1, '')
      cursor.moveTo(cell(at - 1))
    }
    ih.updateCaret()
    return true
  }

  const compositionStart = () => {
    if (patched && iosOwnsComposition(ih)) return
    ih.isComposing = true
    ih.compositionAnchor = cursor.getPosition()
    ih.compositionLength = 0
  }
  const compositionEnd = () => {
    if (!(patched && iosOwnsComposition(ih))) {
      ih.isComposing = false
      ih.compositionAnchor = null
      ih.compositionLength = 0
    }
    if (!(patched && iosOwnsComposition(ih))) textarea.value = ''
    ih.updateCaret()
  }

  // ── the keyboard ──
  const setValue = (v: string) => {
    textarea.value = v
    onInput()
  }
  /** A key that adds a character (a digit, a space, a first jamo). */
  const add = (ch: string, keyCode = 229) => {
    onKeyDown(ch, keyCode)
    setValue(textarea.value + ch)
  }
  /** A jamo that rewrites the last syllable: deleteContentBackward, then insertText. */
  const rewrite = (syllable: string) => {
    onKeyDown('ㄹ', 229)
    setValue(textarea.value.slice(0, -1))
    setValue(textarea.value + syllable)
  }
  /** 월 typed as iOS's Korean keyboard writes it. */
  const typeWol = () => {
    add('ㅇ')
    rewrite('우')
    rewrite('워')
    rewrite('월')
  }
  /** The keyboard's Backspace key: the div loses its last character unless the page took the key. */
  const backspace = () => {
    if (!onKeyDown('Backspace', 8)) setValue(textarea.value.slice(0, -1))
  }
  /** The same syllable reported as a composition (WebKit with marked text). */
  const composeWol = () => {
    const before = textarea.value
    compositionStart()
    for (const step of ['ㅇ', '우', '워', '월']) setValue(before + step)
    compositionEnd()
  }
  /** A tap that puts the caret elsewhere through the plugin, as the mobile page view does. */
  const tap = (offset: number) => {
    cursor.moveTo(cell(offset))
    ih.updateCaret()
  }
  /** A selection made by the handles, which the studio draws. */
  const select = () => {
    selection = true
    ih.updateCaret()
  }

  return {
    ih,
    textarea,
    get doc(): string {
      return ih.doc
    },
    add,
    typeWol,
    backspace,
    composeWol,
    tap,
    select,
    compositionStart,
    compositionEnd,
    setValue,
  }
}

const START = '2026년 12'

describe('typing on iOS before the fix (rhwp-studio v0.9.1), replayed', () => {
  it('brings back what Backspace erased, once for every erase and retype', () => {
    const s = makeStudio(START, START.length, UPSTREAM)
    s.typeWol()
    s.backspace()
    s.typeWol()
    s.backspace()
    s.typeWol()
    expect(s.doc).toBe(`${START}월월월`)
  })

  it('types the digits again when the next syllable comes as a composition', () => {
    const s = makeStudio(START, START.length, UPSTREAM)
    s.add(' ', 32)
    s.add('1', 49)
    s.add('0', 48)
    s.composeWol()
    expect(s.doc.startsWith(`${START} 10 10`)).toBe(true)
  })
})

describe('typing on iOS', () => {
  it('puts 월 10일 in once', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    s.add(' ', 32)
    s.add('1', 49)
    s.add('0', 48)
    s.add('ㅇ')
    s.setValue(s.textarea.value.slice(0, -1))
    s.setValue(`${s.textarea.value}이`)
    s.setValue(s.textarea.value.slice(0, -1))
    s.setValue(`${s.textarea.value}일`)
    expect(s.doc).toBe(`${START}월 10일`)
    expect(s.ih.cursor.pos.charOffset).toBe([...`${START}월 10일`].length)
  })

  it('erases with Backspace and does not bring the character back', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    s.backspace()
    expect(s.doc).toBe(START)
    s.typeWol()
    s.backspace()
    s.typeWol()
    s.add(' ', 32)
    s.add('1', 49)
    s.add('0', 48)
    s.backspace()
    s.backspace()
    s.add('1', 49)
    s.add('0', 48)
    expect(s.doc).toBe(`${START}월 10`)
  })

  it('lets Backspace past the typed text erase the document, as the studio does', () => {
    const s = makeStudio(START, START.length, true)
    s.add('1', 49)
    s.backspace()
    s.backspace()
    expect(s.doc).toBe('2026년 1')
    expect(s.textarea.value).toBe('')
    s.add('0', 48)
    expect(s.doc).toBe('2026년 10')
  })

  it('takes a syllable reported as a composition once, without emptying the div under it', () => {
    const s = makeStudio(START, START.length, true)
    s.add(' ', 32)
    s.add('1', 49)
    s.add('0', 48)
    s.composeWol()
    expect(s.doc).toBe(`${START} 10월`)
    expect(s.textarea.value).toBe(' 10월')
    expect(s.ih.isComposing).toBe(false)
  })

  it('starts over at a tapped caret and leaves the earlier text where it was typed', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    s.tap(0)
    expect(s.textarea.value).toBe('')
    s.add('1', 49)
    expect(s.doc).toBe(`1${START}월`)
    s.tap([...s.doc].length)
    s.add('!', 49)
    expect(s.doc).toBe(`1${START}월!`)
  })

  it('does not write old text again when the caret moved without a redraw', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    // the caret moved, the studio has not drawn it yet, the keyboard adds to the old div text
    s.ih.cursor.moveTo(cell(0))
    s.add('1', 49)
    expect(s.doc).toBe(`1${START}월`)
    s.add('2', 50)
    s.backspace()
    s.add('3', 51)
    expect(s.doc).toBe(`13${START}월`)
  })

  it('ends the typing at a selection', () => {
    const s = makeStudio(START, START.length, true)
    s.add('1', 49)
    s.select()
    expect(s.ih._iosAnchor).toBeNull()
    expect(s.textarea.value).toBe('')
  })

  it('keeps the typing going while the caret is drawn where it left it', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    s.ih.updateCaret()
    s.ih.updateCaret()
    expect(s.textarea.value).toBe('월')
    s.add(' ', 32)
    expect(s.doc).toBe(`${START}월 `)
  })

  it('keys the caret by its place in the cell, not its drawing', () => {
    const s = makeStudio(START, 2, true)
    const before = caretKey(s.ih)
    s.ih.cursor.pos = { ...cell(2), cursorRect: { x: 1 } } as Pos
    expect(caretKey(s.ih)).toBe(before)
    s.ih.cursor.pos = { ...cell(2), cellIndex: 6 }
    expect(caretKey(s.ih)).not.toBe(before)
  })
})

describe('undo of what was typed on iOS', () => {
  it('records the text of one place as one step when the caret leaves it', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    s.add(' ', 32)
    s.add('1', 49)
    expect(s.ih.records).toEqual([])
    s.tap(0)
    expect(s.ih.records).toEqual([{ at: START.length, text: '월 1' }])
    s.add('2', 50)
    // a toolbar button or undo: the studio ends the typing itself
    s.ih.finishIOSInput()
    expect(s.ih.records.at(-1)).toEqual({ at: 0, text: '2' })
    expect(s.textarea.value).toBe('')
    // and what comes next is new text, not the old div's
    s.add('3', 51)
    expect(s.doc).toBe(`23${START}월 1`)
  })

  it('leaves out what the div held from before the caret moved', () => {
    const s = makeStudio(START, START.length, true)
    s.typeWol()
    s.ih.cursor.moveTo(cell(0))
    s.add('1', 49)
    s.ih.finishIOSInput()
    expect(s.ih.records).toEqual([{ at: 0, text: '1' }])
    s.add('월', 49)
    expect(s.doc).toBe(`1월${START}월`)
  })

  it('records nothing for text that was typed and erased again', () => {
    const s = makeStudio(START, START.length, true)
    s.add('1', 49)
    s.backspace()
    s.tap(0)
    expect(s.ih.records).toEqual([])
  })

  it('ends the typing before a Backspace over a selection goes to the studio', () => {
    const s = makeStudio(START, START.length, true)
    s.add('1', 49)
    // selected, and not drawn yet
    s.ih.cursor.hasSelection = () => true
    expect(iosOwnsKey(s.ih, { key: 'Backspace' })).toBe(false)
    expect(s.ih._iosAnchor).toBeNull()
    expect(s.ih.records).toEqual([{ at: START.length, text: '1' }])
  })

  it('takes a space the div holds as a no-break space for a space', () => {
    const s = makeStudio(START, START.length, true)
    s.setValue('1\u00a0')
    expect(s.doc).toBe(`${START}1 `)
  })
})

describe('typing on PC and Android (no iOS)', () => {
  it('goes through the studio as before: the textarea is emptied after each commit', () => {
    const s = makeStudio(START, START.length, false)
    s.composeWol()
    s.add(' ', 32)
    s.add('1', 49)
    s.add('0', 48)
    s.backspace()
    s.add('0', 48)
    expect(s.doc).toBe(`${START}월 10`)
    expect(s.textarea.value).toBe('')
  })

  it('is left alone by every iOS hook', () => {
    const s = makeStudio(START, START.length, false)
    s.textarea.value = 'kept'
    s.ih._iosAnchor = cell(0)
    s.ih._iosLength = 2
    expect(iosOwnsComposition(s.ih)).toBe(false)
    expect(iosOwnsKey(s.ih, { key: 'Backspace' })).toBe(false)
    iosCaretMoved(s.ih)
    expect(s.textarea.value).toBe('kept')
    expect(s.ih._iosAnchor).toEqual(cell(0))
    expect(s.ih.edits).toBe(0)
  })
})
