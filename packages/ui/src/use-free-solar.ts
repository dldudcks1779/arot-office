/**
 * Where Solar Free stands, for the screens of any editor: read once and kept
 * up to date through the window's Solar Free bridge (`window.ieumFreeSolar`,
 * installed by every preload). Null while unknown or in a host without the
 * bridge. The install token never passes here.
 */
import { useEffect, useState } from 'react'
import { freeSolarBridge, type FreePartnerStatus } from '@genoffice/ai-provider/browser'

export function useFreeSolarStatus(enabled = true): FreePartnerStatus | null {
  const [status, setStatus] = useState<FreePartnerStatus | null>(null)
  useEffect(() => {
    const bridge = enabled ? freeSolarBridge() : undefined
    if (!bridge) return
    let alive = true
    void bridge.status().then((next) => {
      if (alive) setStatus(next)
    })
    const off = bridge.onChanged((next) => {
      if (alive) setStatus(next)
    })
    return () => {
      alive = false
      off()
    }
  }, [enabled])
  return status
}

/** Under this many conversations left the model chip shows the count (design: "Solar Free · 18") */
export const FREE_SOLAR_LOW_QUOTA = 20

/** The count the chip shows, when it is low enough to show */
export function freeSolarLowRemaining(status: FreePartnerStatus | null): number | undefined {
  const remaining = status?.on ? status.quota?.remaining : undefined
  return remaining !== undefined && remaining <= FREE_SOLAR_LOW_QUOTA ? remaining : undefined
}
