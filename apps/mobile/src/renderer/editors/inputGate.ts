/** Input of a frame that is closed for a while, by one of those that closed it. */
export interface ClosedInput {
  /** Nothing has been let in since it was closed. */
  held(): boolean
  /** Opens when nobody else has it closed. */
  release(): void
  /** Releases when the frame that is built now is loaded. */
  releaseOnLoad(): void
}

/** Keeps input out of an editor's frame while its bytes are made and it is taken down. */
export interface InputGate {
  /** Watches this frame; what is closed stays closed in it. */
  attach(frameWindow: Window): () => void
  /** The frame last built is there. */
  loaded(): void
  isClosed(): boolean
  /** Lets a composition end, then closes; null when it does not end. */
  close(): Promise<ClosedInput | null>
  /** Opens, whoever closed it. */
  open(): void
}

const COMPOSITION_END_MS = 1000

const INPUT_EVENTS = [
  'beforeinput',
  'input',
  'change',
  'keydown',
  'keypress',
  'compositionstart',
  'compositionupdate',
  'compositionend',
  'paste',
  'cut',
  'drop',
  'mousedown',
  'pointerdown',
  'dblclick',
  'contextmenu',
] as const

export function createInputGate(): InputGate {
  /** One for each that closed it; whether it waits for the next frame. */
  const closed = new Map<object, { untilLoad: boolean }>()
  let composing = false
  let compositionWaiters: Array<() => void> = []
  let frame: Window | null = null

  const blur = () => {
    const focused = frame?.document.activeElement as { blur?: () => void } | null | undefined
    focused?.blur?.()
  }
  const onInput = (event: Event) => {
    if (closed.size === 0) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const onFocus = () => {
    if (closed.size > 0) blur()
  }
  const onCompositionStart = () => {
    if (closed.size === 0) composing = true
  }
  const onCompositionEnd = () => {
    composing = false
    const waiters = compositionWaiters
    compositionWaiters = []
    for (const done of waiters) done()
  }

  return {
    attach(frameWindow) {
      frame = frameWindow
      onCompositionEnd()
      // on the window: ahead of the editor's own listeners
      frameWindow.addEventListener('compositionstart', onCompositionStart, true)
      frameWindow.addEventListener('compositionend', onCompositionEnd, true)
      frameWindow.addEventListener('focusin', onFocus, true)
      for (const name of INPUT_EVENTS) frameWindow.addEventListener(name, onInput, true)
      return () => {
        frameWindow.removeEventListener('compositionstart', onCompositionStart, true)
        frameWindow.removeEventListener('compositionend', onCompositionEnd, true)
        frameWindow.removeEventListener('focusin', onFocus, true)
        for (const name of INPUT_EVENTS) frameWindow.removeEventListener(name, onInput, true)
        if (frame !== frameWindow) return
        frame = null
        onCompositionEnd()
      }
    },
    loaded() {
      for (const [own, { untilLoad }] of closed) if (untilLoad) closed.delete(own)
    },
    isClosed: () => closed.size > 0,
    async close() {
      if (composing) {
        let timer: ReturnType<typeof setTimeout> | undefined
        const ended = new Promise<void>((resolve) => {
          compositionWaiters.push(resolve)
          timer = setTimeout(resolve, COMPOSITION_END_MS)
        })
        blur()
        await ended
        clearTimeout(timer)
        // its last input event comes right after it
        await new Promise((resolve) => setTimeout(resolve, 0))
        if (composing) return null
      }
      const own = {}
      const state = { untilLoad: false }
      closed.set(own, state)
      blur()
      return {
        held: () => closed.has(own),
        release: () => {
          closed.delete(own)
        },
        releaseOnLoad: () => {
          state.untilLoad = true
        },
      }
    },
    open() {
      closed.clear()
    },
  }
}
