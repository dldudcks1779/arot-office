// How many page bitmaps of the viewer are being drawn: the page the person looks at comes before
// the page previews, which wait while one is (thumbs/thumbDrawer.ts).

let running = 0
const listeners = new Set<() => void>()

/**
 * One page bitmap is being drawn until the returned function is called (more calls do nothing).
 * The page calls it when it goes too: a render of a document that was freed may never settle.
 */
export function beginPageRender(): () => void {
  let ended = false
  running += 1
  return () => {
    if (ended) return
    ended = true
    running -= 1
    if (running === 0) for (const listener of [...listeners]) listener()
  }
}

export const pagesRendering = (): boolean => running > 0

/** Calls `listener` whenever the last page bitmap is done. Returns the unsubscribe function. */
export function subscribePagesRendered(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
