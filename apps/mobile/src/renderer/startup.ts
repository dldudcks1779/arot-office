import type { Lang } from '@genoffice/i18n'
import type { MobileTheme } from '@genoffice/mobile-bridge/transport'

export const STARTUP_TIMEOUT_MS = 2500
export const STARTUP_THEME_KEY = 'ieum-mobile:startup-theme'
export const STARTUP_LANG_KEY = 'ieum-mobile:startup-lang'
/**
 * The splash stays at least this long, counted from the start of the page load (decision 0212):
 * longer on the first launch after install (no startup prefs remembered yet) than later.
 * index.html writes the one that applies to `<html data-launch-min-ms>`.
 */
export const SPLASH_MIN_FIRST_MS = 1500
export const SPLASH_MIN_MS = 1000

export function readStartupValue<T>(read: Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), STARTUP_TIMEOUT_MS)
    const finish = (value: T | null) => {
      clearTimeout(timer)
      resolve(value)
    }
    read.then(finish, () => finish(null))
  })
}

export function rememberStartupPrefs(theme: MobileTheme, lang: Lang): void {
  try {
    localStorage.setItem(STARTUP_THEME_KEY, theme)
    localStorage.setItem(STARTUP_LANG_KEY, lang)
  } catch {
    // A blocked WebView cache must not interfere with the saved settings.
  }
}

export function dismissStartupSplash(doc: Document): void {
  const splash = doc.getElementById('launch-splash')
  if (!splash || splash.classList.contains('is-leaving') || splash.dataset.leaveAt) return
  // the home is ready; the splash still keeps its minimum time, never longer
  const minimum = Number(doc.documentElement.dataset.launchMinMs)
  const now = doc.defaultView?.performance?.now()
  const wait = Number.isFinite(minimum) && now !== undefined ? minimum - now : 0
  if (wait > 0) {
    splash.dataset.leaveAt = String(minimum)
    setTimeout(() => leaveStartupSplash(doc, splash), wait)
    return
  }
  leaveStartupSplash(doc, splash)
}

function leaveStartupSplash(doc: Document, splash: HTMLElement): void {
  if (!splash.isConnected || splash.classList.contains('is-leaving')) return
  const remove = () => {
    splash.remove()
    delete doc.documentElement.dataset.launching
    delete doc.documentElement.dataset.launchTheme
    delete doc.documentElement.dataset.launchMinMs
  }
  if (doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    remove()
    return
  }
  const timer = setTimeout(remove, 250)
  splash.addEventListener('transitionend', (event) => {
    // only the splash's own fade; it is removed with the splash
    if (event.target !== splash) return
    clearTimeout(timer)
    remove()
  })
  splash.setAttribute('aria-hidden', 'true')
  splash.classList.add('is-leaving')
}
