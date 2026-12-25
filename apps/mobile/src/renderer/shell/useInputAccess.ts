import { useEffect, useState } from 'react'
import {
  INPUT_ACCESS_EVENT,
  readInputAccess,
  UNKNOWN_INPUT_ACCESS,
  type InputAccess,
} from '@genoffice/mobile-bridge/input-access'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'

/**
 * Whether a screen reader is on and an external keyboard is attached (`null`: unknown). Read on
 * mount, when the app comes back to the front, and when the native side announces a change.
 * Without a client nothing is asked.
 */
export function useInputAccess(client: Pick<MobileClient, 'transport'> | undefined): InputAccess {
  const [access, setAccess] = useState<InputAccess>(UNKNOWN_INPUT_ACCESS)

  useEffect(() => {
    if (!client) return
    // Only the newest read counts; cleanup moves the number on so late answers are dropped.
    let latest = 0
    const refresh = () => {
      latest += 1
      const read = latest
      void readInputAccess(client).then((next) => {
        if (read !== latest) return
        setAccess((current) =>
          current.screenReader === next.screenReader &&
          current.hardwareKeyboard === next.hardwareKeyboard
            ? current
            : next,
        )
      })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener(INPUT_ACCESS_EVENT, refresh)
    document.addEventListener('visibilitychange', onVisibility)
    refresh()
    return () => {
      latest += 1
      window.removeEventListener(INPUT_ACCESS_EVENT, refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [client])

  return access
}
