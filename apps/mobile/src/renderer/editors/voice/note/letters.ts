/**
 * Keyboards of phones may keep a word open until it is left. What a button does to the
 * text then would wait for that, so the word is closed first and the caret put back.
 */
import { afterComposing, isComposing } from '../../../../../../voice/src/renderer/editor/composing'

export function finishLetters(run: () => void): void {
  const element = document.activeElement
  if (!isComposing() || !(element instanceof HTMLElement)) return run()
  const selection = getSelection()
  const caret = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null
  element.blur()
  // The letters arrive with an `input` right around the end.
  setTimeout(
    () =>
      afterComposing(() => {
        element.focus({ preventScroll: true })
        if (caret?.startContainer.isConnected) {
          selection!.removeAllRanges()
          selection!.addRange(caret)
        }
        run()
      }),
    0,
  )
}

/** Makes two turns of the one with the caret, as Enter does. False: the caret is in none. */
export function splitAtCaret(): boolean {
  const element = document.activeElement
  if (!(element instanceof HTMLElement) || element.dataset.text === undefined) return false
  const inputType = 'insertParagraph'
  finishLetters(() =>
    element.dispatchEvent(
      new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }),
    ),
  )
  return true
}
