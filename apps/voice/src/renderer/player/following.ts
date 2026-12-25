/** Marks the turn and the word that are heard, and keeps them in sight. Changes the page in place. */
import type { Turn } from '@genoffice/voice-note'
import { textOfTurn, typedWithin } from '../editor/TurnText'
import { heardPlace, turnAt } from './heard-word'
import type { Player } from './player'

const HIGHLIGHT = 'vn-heard'
/** Somebody who typed or scrolled a moment ago is looking at that place. */
const LEAVE_ALONE_MS = 5_000

export function followPlayer(
  player: Player,
  turns: () => readonly Turn[],
  view: HTMLElement,
): () => void {
  let shown: HTMLElement | null = null
  let last = ''
  let scrolledAt = -Infinity
  const onScroll = () => void (scrolledAt = performance.now())

  const clear = () => {
    shown?.closest('.vn-turn')?.removeAttribute('data-now')
    shown = null
    last = ''
    CSS.highlights?.delete(HIGHLIGHT)
  }
  const look = (atMs: number) => {
    const turn = turnAt(turns(), atMs)
    // Nothing was listened to yet: no turn is special.
    if (!turn || (atMs === 0 && !player.getState().playing)) return clear()
    const place = heardPlace(turn, atMs)
    const key = `${turn.id} ${place?.start ?? -1} ${place?.end ?? -1} ${turn.text.length}`
    if (key === last && shown?.isConnected) return
    last = key
    const text = textOfTurn(turn.id)
    if (text !== shown) {
      shown?.closest('.vn-turn')?.removeAttribute('data-now')
      shown = text
      const row = text?.closest('.vn-turn')
      row?.setAttribute('data-now', '')
      const busy = typedWithin(LEAVE_ALONE_MS) || performance.now() - scrolledAt < LEAVE_ALONE_MS
      if (row && !busy && player.getState().playing) keepInSight(row, view)
    }
    if (!CSS.highlights) return
    const node = text?.firstChild
    if (!place || !node || place.end > (node.textContent?.length ?? 0)) {
      return void CSS.highlights.delete(HIGHLIGHT)
    }
    const range = new Range()
    range.setStart(node, place.start)
    range.setEnd(node, place.end)
    CSS.highlights.set(HIGHLIGHT, new Highlight(range))
  }

  view.addEventListener('wheel', onScroll, { passive: true })
  view.addEventListener('touchmove', onScroll, { passive: true })
  const stop = player.onMove(look)
  return () => {
    view.removeEventListener('wheel', onScroll)
    view.removeEventListener('touchmove', onScroll)
    stop()
    clear()
  }
}

function keepInSight(row: Element, view: HTMLElement): void {
  const [one, all] = [row.getBoundingClientRect(), view.getBoundingClientRect()]
  if (one.top >= all.top && one.bottom <= all.bottom) return
  view.scrollTop += one.top - all.top - all.height / 3
}
