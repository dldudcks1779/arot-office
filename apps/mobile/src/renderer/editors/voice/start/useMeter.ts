/** The loudness of the microphone while the start screen is seen. Nothing of it is kept. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { VoiceMicrophone } from '@genoffice/mobile-bridge/voice'
import type { VoiceService } from '../host/service'

/** Quieter than this is a room without anybody speaking. */
const SOUND = 0.01
const HEARD_FOR_MS = 3_000

export interface Meter {
  /** Null until the phone has answered. */
  readonly permission: 'granted' | 'prompt' | 'denied' | null
  readonly available: boolean
  readonly microphones: readonly VoiceMicrophone[]
  /** 0 to 1, or null while the microphone is not open. */
  readonly level: number | null
  /** Sound came in a moment ago. */
  readonly heard: boolean
  readonly lowSpace: boolean
}

const isSeen = (): boolean => document.visibilityState !== 'hidden'

export function useMeter(service: VoiceService, microphone: string | null, on: boolean): Meter {
  const { desk, bridge } = service
  const { recorder } = useSyncExternalStore(desk.subscribe, desk.getView, desk.getView)
  const [seen, setSeen] = useState(isSeen)
  const heardAt = useRef(0)
  const permission = recorder?.permission ?? null

  useEffect(() => {
    const look = () => setSeen(isSeen())
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  // The person may come back from the settings, where the microphone was allowed.
  useEffect(() => (seen ? desk.watch() : undefined), [desk, seen])
  useEffect(() => {
    if (permission !== 'granted' || !on || !seen) return
    void bridge.meter(true, microphone).catch(() => {})
    return () => void bridge.meter(false).catch(() => {})
  }, [bridge, permission, microphone, on, seen])

  const level = recorder?.level ?? null
  if (level !== null && level >= SOUND) heardAt.current = Date.now()
  return {
    permission,
    available: recorder?.available ?? true,
    microphones: recorder?.microphones ?? [],
    level,
    heard: Date.now() - heardAt.current < HEARD_FOR_MS,
    lowSpace: recorder?.lowSpace ?? false,
  }
}
