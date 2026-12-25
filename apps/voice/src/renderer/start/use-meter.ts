/** What the microphone hears before a recording. It is only open while this screen is looked at. */
import { useEffect, useRef, useState } from 'react'
import type { Microphone, PowerStatus } from '@genoffice/voice-recorder'

/** Louder than the noise of a quiet room. */
const HEARD_LEVEL = 0.02
const HEARD_FOR_MS = 2_000

export interface Meter {
  microphones: readonly Microphone[]
  opened: Microphone | null
  /** 0 to 1 */
  level: number
  /** There was sound a moment ago. */
  heard: boolean
  trouble: 'failed' | 'not-allowed' | 'recording' | null
  power: PowerStatus | null
  diskLow: boolean
}
const CLOSED: Meter = {
  microphones: [],
  opened: null,
  level: 0,
  heard: false,
  trouble: null,
  power: null,
  diskLow: false,
}

export function useMeter(microphone: string | null): Meter & { again(): void } {
  const [meter, setMeter] = useState(CLOSED)
  const [round, setRound] = useState(0)
  const heardAt = useRef(-Infinity)
  const wanted = useRef(microphone)

  useEffect(() => {
    const { voiceApi } = window
    const change = (next: Partial<Meter>) => setMeter((now) => ({ ...now, ...next }))
    const stopListening = voiceApi.onMeter((event) => {
      switch (event.type) {
        case 'microphones':
          return change({ microphones: event.microphones })
        case 'opened':
          return change({ opened: event.microphone, trouble: null })
        case 'failed':
          return change({ opened: null, level: 0, heard: false, trouble: event.why })
        case 'level': {
          if (event.level >= HEARD_LEVEL) heardAt.current = performance.now()
          const heard = performance.now() - heardAt.current < HEARD_FOR_MS
          return change({ level: event.level, heard })
        }
        case 'computer':
          return change({ power: event.power, diskLow: event.diskLow })
        case 'ended':
          return change({ opened: null, level: 0, heard: false, trouble: 'failed' })
      }
    })
    const look = () => {
      if (document.visibilityState === 'visible') void voiceApi.startMeter(wanted.current)
      else voiceApi.stopMeter()
    }
    look()
    document.addEventListener('visibilitychange', look)
    return () => {
      document.removeEventListener('visibilitychange', look)
      stopListening()
      voiceApi.stopMeter()
    }
  }, [round])

  useEffect(() => {
    if (wanted.current === microphone) return
    wanted.current = microphone
    window.voiceApi.chooseMicrophone(microphone)
  }, [microphone])

  return {
    ...meter,
    again: () => {
      setMeter(CLOSED)
      setRound((n) => n + 1)
    },
  }
}
