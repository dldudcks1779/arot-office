/**
 * Finishing a Korean (IME) composition before a keyboard-bar command
 * (design system 5.4). Univer's cell editor ignores input while a
 * composition is open (`_isIMEInputApply`) and reads the committed text at
 * `compositionend`, so a key typed or a confirm sent mid-syllable would lose
 * or split the syllable. The bar's buttons keep the focus (`pointerdown`
 * preventDefault), which also keeps the composition open; this commits it
 * first.
 */

/**
 * If the IME never reports the end, the command still runs after this (ms). The composition goes on:
 * its text is not in the editor. It is over without a report only this long after its input lost
 * the focus by itself (which ends it in every engine), or when its input is gone.
 */
export const COMPOSITION_END_WAIT_MS = 400

export interface CompositionTracker {
  readonly composing: boolean
  /**
   * Runs `action` now when nothing is being composed; otherwise asks the IME
   * to commit (blur and focus the editor input, which ends a composition in
   * every engine and does not close Univer's sheet editor) and runs it at
   * `compositionend`, or after a short wait if none comes (`ended`: false).
   */
  afterComposition(action: (ended: boolean) => void): void
  dispose(): void
}

export function createCompositionTracker(doc: Document = document): CompositionTracker {
  /** What is being composed in. */
  let composing: Node | null = null
  let refocusing = false
  let lost: ReturnType<typeof setTimeout> | null = null
  let pending: ((ended: boolean) => void)[] = []
  let timer: ReturnType<typeof setTimeout> | null = null

  const flush = (ended: boolean) => {
    if (timer) clearTimeout(timer)
    timer = null
    const actions = pending
    pending = []
    for (const action of actions) action(ended)
  }
  const setComposing = (target: Node | null) => {
    if (lost) clearTimeout(lost)
    lost = null
    composing = target
  }
  const isComposing = () => {
    if (composing && !composing.isConnected) setComposing(null)
    return composing !== null
  }
  const onStart = (event: Event) => setComposing(event.target as Node)
  const onBlur = (event: Event) => {
    if (refocusing || lost || event.target !== composing) return
    // the report may come after the blur
    lost = setTimeout(() => setComposing(null), COMPOSITION_END_WAIT_MS)
  }
  const onEnd = () => {
    setComposing(null)
    // Let the editor take the committed text first (its own compositionend).
    if (pending.length > 0) queueMicrotask(() => flush(true))
  }
  doc.addEventListener('compositionstart', onStart, true)
  doc.addEventListener('compositionend', onEnd, true)
  doc.addEventListener('blur', onBlur, true)

  return {
    get composing() {
      return isComposing()
    },
    afterComposition(action) {
      if (!isComposing()) {
        action(true)
        return
      }
      pending.push(action)
      if (timer) return
      timer = setTimeout(() => flush(false), COMPOSITION_END_WAIT_MS)
      const input = doc.activeElement
      if (input instanceof HTMLElement) {
        refocusing = true
        input.blur()
        input.focus({ preventScroll: true })
        refocusing = false
      }
    },
    dispose() {
      if (timer) clearTimeout(timer)
      timer = null
      pending = []
      setComposing(null)
      doc.removeEventListener('compositionstart', onStart, true)
      doc.removeEventListener('compositionend', onEnd, true)
      doc.removeEventListener('blur', onBlur, true)
    },
  }
}
