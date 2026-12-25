// Drawing a page (or a part of it) while the list of annotations to leave out keeps changing: the
// eraser hides one after another as the pen moves. The render under way is finished and shown, then
// the page is drawn again with the list as it is by then. Starting over at each change would leave
// the erased strokes on a slow page until the pen rests.

/**
 * Runs `draw` for the wanted key until the wanted key is the drawn one, one at a time. Call the
 * returned function whenever the key may have changed; `stopped` ends it for good.
 */
export function latestRender(
  wanted: () => string,
  draw: (key: string) => Promise<void>,
  stopped: () => boolean,
): () => void {
  let drawing = false
  let drawn: string | null = null
  const run = async () => {
    if (drawing) return
    drawing = true
    while (!stopped() && drawn !== wanted()) {
      drawn = wanted()
      await draw(drawn).catch(() => {})
    }
    drawing = false
  }
  return () => void run()
}
