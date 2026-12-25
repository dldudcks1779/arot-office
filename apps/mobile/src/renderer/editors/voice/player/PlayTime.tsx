/** The time that is heard, changed in place with every picture. */
import { useEffect, useRef } from 'react'
import { formatNoteTime } from '@genoffice/voice-note'
import type { Player } from '../../../../../../voice/src/renderer/player/player'

export function PlayTime({
  player,
  durationMs,
}: {
  readonly player: Player
  readonly durationMs: number
}) {
  const now = useRef<HTMLSpanElement>(null)
  useEffect(
    () =>
      player.onMove((atMs) => {
        const text = formatNoteTime(atMs)
        if (now.current && now.current.textContent !== text) now.current.textContent = text
      }),
    [player],
  )
  return (
    // The time that is heard stands first in every language.
    <span className="voice-num" dir="ltr">
      <span ref={now} /> / {formatNoteTime(durationMs)}
    </span>
  )
}
