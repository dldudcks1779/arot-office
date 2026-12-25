// Owner: track T6. "A newer version is out" from the store that installed the app: Google Play on
// Android (in-app updates), the App Store lookup on iOS. The home tells once per new version when
// Settings > General "New version notice" is on; Help > "Check for a new version" asks at any time.
import { checkAppUpdate, startAppUpdate, type AppUpdateCheck } from '@genoffice/mobile-bridge/home'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { voiceBridge } from '@genoffice/mobile-bridge/voice'
import type { ToastRequest } from '../components/Toast'
import type { MobileLocaleContextValue } from '../i18n/locale'

type Translate = MobileLocaleContextValue['t']

/** Toast id, so a newer answer replaces the older one. */
export const UPDATE_TOAST_ID = 'app-update'

/**
 * What the home remembers as "already told": the App Store version, or Play's version code.
 * Null when the answer names neither (nothing to remember, so the home does not tell).
 */
export function updateNoticeKey(check: AppUpdateCheck): string | null {
  if (check.state !== 'available') return null
  if (check.version) return check.version
  if (check.build !== undefined) return `play-${check.build}`
  return null
}

/** Whether the home should tell about `check` now. */
export function shouldTellOnHome(
  check: AppUpdateCheck,
  prefs: { readonly updateNotice: boolean; readonly updateNoticeShown: string },
): boolean {
  if (!prefs.updateNotice) return false
  const key = updateNoticeKey(check)
  return key !== null && key !== prefs.updateNoticeShown
}

/** The toast for an available update, with [Update]. */
export function updateToast(
  check: AppUpdateCheck,
  t: Translate,
  onUpdate: () => void,
): ToastRequest {
  return {
    id: UPDATE_TOAST_ID,
    message: check.version
      ? t('homeUpdateAvailableVersion', { version: check.version })
      : t('homeUpdateAvailable'),
    action: { label: t('homeUpdateAction'), onPress: onUpdate },
  }
}

/** Installing an update ends the app, and on Android the recorder with it. */
export async function isRecording(client: MobileClient): Promise<boolean> {
  const recorder = await voiceBridge(client.transport)
    .recorder()
    .catch(() => null)
  return recorder !== null && recorder.available && recorder.session !== null
}

/** Shows the store's update; tells when it cannot, or when a recording runs. */
export async function runAppUpdate(
  client: MobileClient,
  t: Translate,
  showToast: (request: ToastRequest) => void,
): Promise<void> {
  if (await isRecording(client)) {
    showToast({ id: UPDATE_TOAST_ID, message: t('homeUpdateAfterRecording') })
    return
  }
  try {
    await startAppUpdate(client)
  } catch {
    showToast({ id: UPDATE_TOAST_ID, message: t('homeUpdateStartFailed'), tone: 'error' })
  }
}

/** Help > "Check for a new version": asks now and answers in a toast. */
export async function checkAppUpdateNow(
  client: MobileClient,
  t: Translate,
  showToast: (request: ToastRequest) => void,
): Promise<AppUpdateCheck> {
  const check = await checkAppUpdate(client)
  if (check.state === 'available') {
    showToast(updateToast(check, t, () => void runAppUpdate(client, t, showToast)))
  } else if (check.state === 'none') {
    showToast({ id: UPDATE_TOAST_ID, message: t('homeUpdateLatest') })
  } else {
    showToast({ id: UPDATE_TOAST_ID, message: t('homeUpdateUnknown') })
  }
  return check
}
