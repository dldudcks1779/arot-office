/**
 * An input method that is putting a letter together owns the text it stands in.
 * Anything that would change that text waits until the letter is done.
 */
let composing = false
let waiting: (() => void)[] = []

export const isComposing = (): boolean => composing

export function watchComposing(): () => void {
  const begin = () => void (composing = true)
  const end = () => {
    composing = false
    // The letter itself arrives with an `input` right around this event.
    setTimeout(() => {
      const work = waiting
      waiting = []
      for (const one of work) one()
    }, 0)
  }
  document.addEventListener('compositionstart', begin, true)
  document.addEventListener('compositionend', end, true)
  return () => {
    document.removeEventListener('compositionstart', begin, true)
    document.removeEventListener('compositionend', end, true)
    composing = false
    waiting = []
  }
}

export function afterComposing(work: () => void): void {
  if (composing) waiting.push(work)
  else work()
}
