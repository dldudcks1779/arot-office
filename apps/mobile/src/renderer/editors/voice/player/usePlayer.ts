/** The player of a note, with what the person chose for all notes. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Player, SPEEDS } from '../../../../../../voice/src/renderer/player/player'
import type { NoteView, VoiceDocument } from '../document'
import { remember, remembered } from '../remembered'
import { SoundPieces } from './pieces'

export interface Listening {
  readonly player: Player
  readonly playing: boolean
  readonly failed: boolean
  /** Why nothing can be heard now, or null. */
  readonly cannot: 'no-sound' | 'recording' | null
  readonly speed: number
  readonly setSpeed: (speed: number) => void
  readonly skipQuiet: boolean
  readonly setSkipQuiet: (skip: boolean) => void
}

export function usePlayer(doc: VoiceDocument, view: NoteView): Listening {
  const { manifest, transcript } = view.note
  const { audio, durationMs } = manifest
  const { lanes } = transcript
  // The sounds of a note stay the same when it is saved, and while it is written down.
  const { player, pieces } = useMemo(() => {
    const pieces = new SoundPieces(audio, lanes, doc.readableSounds, (file, fromMs, toMs) =>
      doc.soundPiece(file, fromMs, toMs),
    )
    return { player: new Player(pieces.sounds, durationMs), pieces }
    // Not for other lanes: they only say where a cut is not heard.
  }, [doc, audio, durationMs])
  useEffect(
    () => () => {
      player.close()
      pieces.close()
    },
    [player, pieces],
  )
  const { playing, failed } = useSyncExternalStore(
    player.subscribe,
    player.getState,
    player.getState,
  )

  // The microphone would hear it, and on an iPhone it could take the microphone away.
  const { desk } = doc.service
  const isRecorded = useSyncExternalStore(desk.subscribe, () => desk.view.live !== null)
  useEffect(() => {
    if (isRecorded) player.pause()
  }, [isRecorded, player])

  const [speed, setSpeed] = useState(() => {
    const kept = Number(remembered('speed'))
    return (SPEEDS as readonly number[]).includes(kept) ? kept : 1
  })
  const [skipQuiet, setSkipQuiet] = useState(() => remembered('skipQuiet') !== '0')
  useEffect(() => void (player.lanes = lanes), [player, lanes])
  useEffect(() => {
    player.speed = speed
    remember('speed', String(speed))
  }, [player, speed])
  useEffect(() => {
    player.skipQuiet = skipQuiet
    remember('skipQuiet', skipQuiet ? '1' : '0')
  }, [player, skipQuiet])

  const cannot = !player.canPlay ? 'no-sound' : isRecorded ? 'recording' : null
  return { player, playing, failed, cannot, speed, setSpeed, skipQuiet, setSkipQuiet }
}
