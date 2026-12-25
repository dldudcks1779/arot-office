import { lazy, Suspense } from 'react'
import type { HomeAppScreen } from '../../../home/HomeAppLayer'
import type { HomeHost } from '../../../home/homeHost'
import { hasVoiceNotes } from '../released'

// Only then: a build without them does not carry them.
const VoiceOnHome = hasVoiceNotes ? lazy(() => import('./VoiceOnHome')) : null
const VoiceNotices = hasVoiceNotes ? lazy(() => import('./VoiceNotices')) : null

/** The home's part of voice notes, which loads behind the home. Nothing without them. */
export function HomeVoiceNotes(props: {
  readonly host: HomeHost
  readonly onLive: (live: boolean) => void
}) {
  if (!VoiceOnHome) return null
  return (
    <Suspense fallback={null}>
      <VoiceOnHome {...props} />
    </Suspense>
  )
}

/** What the recorder has to tell, above every screen of the app. Nothing without voice notes. */
export function AppVoiceNotices(props: {
  readonly host: HomeHost
  readonly screen: HomeAppScreen
}) {
  if (!VoiceNotices) return null
  return (
    <Suspense fallback={null}>
      <VoiceNotices {...props} />
    </Suspense>
  )
}
