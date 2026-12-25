// Whole-device document access (Android 11+, decision 0218) as the access guide shows it.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deviceDocsAccess,
  requestDeviceDocsAccess,
  type DeviceDocsAccess,
} from '@genoffice/mobile-bridge/home'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'

export interface DeviceDocsControl {
  /** False until the state is known, on iOS, and on Android before 11: the guide leaves it out. */
  readonly supported: boolean
  readonly granted: boolean
  /** The system settings page is open. */
  readonly busy: boolean
  readonly allow: () => void
}

const UNKNOWN: DeviceDocsAccess = { supported: false, granted: false }

/**
 * Reads the state once on mount; `allow` opens the system page and takes the state it answers
 * with. `onGranted` runs when the person allowed it there; `onError` when the call failed.
 */
export function useDeviceDocsAccess(
  client: MobileClient | null,
  options: { readonly onGranted?: () => void; readonly onError?: () => void } = {},
): DeviceDocsControl {
  const [state, setState] = useState<DeviceDocsAccess>(UNKNOWN)
  const [busy, setBusy] = useState(false)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    if (!client) return
    void deviceDocsAccess(client).then(
      (next) => {
        if (mountedRef.current) setState(next)
      },
      () => {},
    )
    return () => {
      mountedRef.current = false
    }
  }, [client])

  const allow = useCallback(() => {
    if (!client || busy) return
    setBusy(true)
    void requestDeviceDocsAccess(client)
      .then(
        (next) => {
          if (!mountedRef.current) return
          setState(next)
          if (next.granted) optionsRef.current.onGranted?.()
        },
        () => {
          if (mountedRef.current) optionsRef.current.onError?.()
        },
      )
      .finally(() => {
        if (mountedRef.current) setBusy(false)
      })
  }, [client, busy])

  return { supported: state.supported, granted: state.granted, busy, allow }
}
