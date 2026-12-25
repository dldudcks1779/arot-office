import type { UiTheme } from '../shared/ipc'

/** The page's own colors follow the app theme (tokens in @genoffice/ui). */
export function applyTheme(theme: UiTheme): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', theme)
}
