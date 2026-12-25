import { lazy, Suspense } from 'react'
import type { HomeHost } from '../../../home/homeHost'
import { hasVoiceNotes } from '../released'

// Only then: a build without them does not carry them.
const VoiceSettings = hasVoiceNotes ? lazy(() => import('./VoiceSettings')) : null

/** The settings' part of voice notes. Nothing without them. */
export function SettingsVoiceNotes({ host }: { readonly host: HomeHost }) {
  if (!VoiceSettings) return null
  return (
    <Suspense fallback={null}>
      <VoiceSettings host={host} />
    </Suspense>
  )
}
