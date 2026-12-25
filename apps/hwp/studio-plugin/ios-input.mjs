/**
 * Typing on an iPhone or iPad (iOS WebKit, the mobile app's page view).
 *
 * On iOS the studio types through a hidden contenteditable div instead of a textarea, and mirrors
 * it: on every input it replaces the text it put in the document since the first keystroke
 * (`_iosAnchor`, `_iosLength`) with the div's whole text. The div is never emptied while typing,
 * because the iOS keyboard reads the text before the caret from it to compose Hangul syllables
 * (ㅇ → 우 → 워 → 월 rewrites the last character). The mirror only holds while the document range
 * and the div say the same thing, and three things broke that (2026-12-14 report from an iPhone:
 * "월 10일" typed into a table cell came out as "1210 10 워월 10:"(월월월월 10일"):
 *
 * - Backspace. The studio's keydown deletes the character before the caret in the document and
 *   cancels the key, so the div keeps it. The document range now reaches one character past the
 *   typed text, and the next keystroke puts the whole div back: what was erased comes back, once
 *   for every erase-and-retype ("월월월월", " 10 10"). The keyboard, told the key was taken, also
 *   loses its place in the syllable ("워월").
 * - Composition events. When WebKit reports a composition, the studio's IME path takes the
 *   div's whole text as the composed text and inserts it again at the caret, then empties the div
 *   at compositionend in the middle of the keyboard's syllable. Both repeat text.
 * - A caret moved elsewhere. The mirror's start is kept until the document closes; a tap (the
 *   app moves the caret through the plugin, not a click), a toolbar button or Enter leave it
 *   where the typing began, and the next keystroke rewrites that old range with the div's text.
 *
 * Here the mirror is the only way text goes in on iOS: composition events leave it alone, a
 * Backspace inside the typed text is the div's own (the input event then shortens the document),
 * and the mirror starts over, with an empty div, whenever the caret is somewhere the mirror did
 * not put it. Text the div held from before such a move is never written again.
 *
 * The text of one mirror is one undo step. rhwp-studio v0.9.3 records its own iOS typing where that
 * typing ends (`finishIOSInput`: a click, a key that is not typing, an edit, undo); the mirror ends
 * there too and hands over what it typed (iosMirrorEnds). The studio's fallback does not know of a
 * caret the plugin moved, so the mirror also ends itself when the caret has left it.
 *
 * Everything here runs only where the studio itself decided it is on iOS (`_isIOS`, the same
 * test that made the div); PC and Android keep the studio's textarea and its paths untouched.
 */

/** Module specifier the studio-ios-input patches import; build-studio.mjs aliases it. */
export const IOS_INPUT_MODULE = '@ieum/ios-input'

/** Characters the engine counts: one per code point. */
const charCount = (s) => [...s].length

/** Code units the two strings share from the start, never splitting a surrogate pair. */
function sharedStart(a, b) {
  let n = 0
  while (n < a.length && n < b.length && a.charCodeAt(n) === b.charCodeAt(n)) n += 1
  if (n > 0 && n < a.length && a.charCodeAt(n - 1) >= 0xd800 && a.charCodeAt(n - 1) <= 0xdbff) {
    n -= 1
  }
  return n
}

const onIOS = (ih) => ih?._isIOS === true

/** Where the caret is, in the studio's own terms; the drawing rectangle is left out. */
export function caretKey(ih) {
  const cursor = ih.cursor
  if (cursor.isInHeaderFooter?.()) return `hf:${cursor.hfParaIdx}:${cursor.hfCharOffset}`
  if (cursor.isInFootnote?.()) return `fn:${cursor.fnInnerParaIdx}:${cursor.fnCharOffset}`
  const p = cursor.getPosition()
  const path = (p.cellPath ?? [])
    .map((e) => `${e.controlIndex}.${e.cellIndex}.${e.cellParaIndex}`)
    .join('/')
  return [
    p.sectionIndex,
    p.paragraphIndex,
    p.charOffset,
    p.parentParaIndex ?? '',
    p.controlIndex ?? '',
    p.cellIndex ?? '',
    p.cellParaIndex ?? '',
    p.isTextBox ? 'tb' : '',
    path,
  ].join(':')
}

/**
 * Ends the mirror: the typed text stays in the document and the start is forgotten. The div is
 * emptied too, so the keyboard drops the syllable it was building, unless `keepDiv` (the keyboard
 * has just typed into it, and its text is the base of the next mirror).
 */
export function endIosMirror(ih, keepDiv = false) {
  if (ih._iosInputTimer) {
    clearTimeout(ih._iosInputTimer)
    ih._iosInputTimer = null
  }
  ih._iosAnchor = null
  ih._iosBeforePageIndex = undefined
  ih._iosLength = 0
  ih._iosPrevText = ''
  ih._iosRequiresFullRefresh = false
  ih._ieumIosBase = ''
  ih._ieumIosTyped = ''
  ih._ieumIosCaret = null
  if (!keepDiv && ih.textarea && ih.textarea.value !== '') ih.textarea.value = ''
}

/**
 * The studio ends its iOS typing (finishIOSInput): it is about to put `_iosPrevText` in the history
 * as inserted at `_iosAnchor` and to empty the div. That text is what the mirror typed, without
 * what the div held from before.
 */
export function iosMirrorEnds(ih) {
  ih._iosPrevText = ih._ieumIosTyped ?? ''
  ih._ieumIosBase = ''
  ih._ieumIosTyped = ''
  ih._ieumIosCaret = null
}

/** Ends the mirror with its text as an undo step; without one, the div's leftovers just go. */
function finishMirror(ih) {
  try {
    ih.finishIOSInput?.()
  } catch (err) {
    console.warn('[ios-input] the typed text was not recorded for undo:', err)
  }
  endIosMirror(ih)
}

/**
 * True when the studio should leave a composition event alone: on iOS the mirror takes the
 * composed text from the input events, and the div must not be emptied under the keyboard.
 */
export function iosOwnsComposition(ih) {
  return onIOS(ih)
}

/**
 * A key the div should handle itself: Backspace inside the text the mirror typed. Its input
 * event then takes the character out of the document. Any other key goes to the studio, and so does
 * a Backspace that is not the mirror's (over a selection, or away from the typed text): the mirror
 * ends first, because the studio would take it for one inside its own typing.
 */
export function iosOwnsKey(ih, e) {
  if (!onIOS(ih) || e.key !== 'Backspace') return false
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  if (!ih._iosAnchor || !(ih._iosLength > 0)) return false
  if (!ih.cursor.hasSelection?.() && ih._ieumIosCaret === caretKey(ih)) return true
  finishMirror(ih)
  return false
}

/**
 * The studio is about to draw the caret: when it is no longer where the mirror left it (a tap,
 * Enter, a Backspace the studio took, undo, a selection), the mirror starts over there.
 */
export function iosCaretMoved(ih) {
  if (!onIOS(ih) || ih._ieumIosBusy) return
  const idle = !ih._iosAnchor && !ih._ieumIosBase && !ih.textarea?.value
  if (idle) return
  if (!ih.cursor.hasSelection?.() && ih._ieumIosCaret === caretKey(ih)) return
  ih._ieumIosBusy = true
  try {
    finishMirror(ih)
  } finally {
    ih._ieumIosBusy = false
  }
}

/**
 * One input event of the hidden div on iOS, given the div's text (as the studio read it). Puts
 * the part typed since the mirror started at the mirror's start, in place of what it put there
 * before.
 */
export function iosTextInput(ih, text) {
  ih._ieumIosBusy = true
  try {
    // a contenteditable div holds a space at the end of its text as a no-break space
    mirror(ih, text.replaceAll('\u00a0', ' '))
  } finally {
    ih._ieumIosBusy = false
  }
}

function mirror(ih, text) {
  const cursor = ih.cursor
  // the caret went elsewhere and nothing told the mirror: what the div held is not typed here
  if (ih._iosAnchor && ih._ieumIosCaret !== caretKey(ih)) {
    const before = ih._iosPrevText ?? ''
    endIosMirror(ih, true)
    ih._ieumIosBase = text.slice(0, sharedStart(before, text))
  }
  let base = ih._ieumIosBase ?? ''
  if (!text.startsWith(base)) {
    // the keyboard erased into text from before the move; that text belongs to the old place
    base = text.slice(0, sharedStart(base, text))
    ih._ieumIosBase = base
  }
  const typed = text.slice(base.length)

  if (!ih._iosAnchor) {
    ih._iosPrevText = text
    ih._ieumIosCaret = caretKey(ih)
    if (!typed) return
    ih._iosRequiresFullRefresh = false
    ih._iosBeforePageIndex = cursor.getRect()?.pageIndex
    if (cursor.isInHeaderFooter()) {
      ih._iosAnchor = { ...cursor.getPosition(), charOffset: cursor.hfCharOffset }
    } else if (cursor.isInFootnote()) {
      ih._iosAnchor = { ...cursor.getPosition(), charOffset: cursor.fnCharOffset }
    } else {
      ih._iosAnchor = ih.prepareClickHereInputPosition?.() ?? cursor.getPosition()
    }
    ih._iosRequestedOffset = ih._iosAnchor.charOffset
    ih._iosLength = 0
  }
  let anchor = ih._iosAnchor
  if (!ih.canInsertTextInFormMode?.(anchor)) {
    endIosMirror(ih)
    return
  }
  ih.resetRawTextMutationEffects()
  try {
    ih.replaceTextAtRaw(anchor, ih._iosLength, typed)
  } catch (err) {
    console.warn('[ios-input] replace refused; typing starts over at the caret:', err)
    endIosMirror(ih)
    ih._ieumIosCaret = caretKey(ih)
    return
  }
  // in a header or a note the text may go in past the asked place, and the studio moves the anchor
  anchor = ih._iosAnchor ?? anchor
  ih._iosLength = charCount(typed)
  ih._iosPrevText = text
  ih._ieumIosTyped = typed

  const boundaryHandled = ih.consumeRawTextMutationBeforeCursor()
  ih._iosRequiresFullRefresh = ih._iosRequiresFullRefresh || boundaryHandled

  const newOffset = anchor.charOffset + charCount(typed)
  if (cursor.isInHeaderFooter()) {
    cursor.setHfCursorPosition(cursor.hfParaIdx, newOffset)
  } else if (cursor.isInFootnote()) {
    cursor.setFnCursorPosition(cursor.fnInnerParaIdx, newOffset)
  } else {
    cursor.moveTo({ ...anchor, charOffset: newOffset })
  }
  // the caret the next keystroke and the next drawing compare with
  ih._ieumIosCaret = caretKey(ih)

  clearTimeout(ih._iosInputTimer)
  const afterPos = cursor.getPosition()
  const beforePageIndex = ih._iosBeforePageIndex
  const afterPageIndex = cursor.getRect()?.pageIndex
  const requiresFullRefresh = ih._iosRequiresFullRefresh
  ih._iosRequiresFullRefresh = false
  ih.afterTextInputEdit(
    anchor,
    afterPos,
    { insertedText: typed, beforePageIndex, afterPageIndex },
    requiresFullRefresh,
  )
  ih.textarea.focus()
}
