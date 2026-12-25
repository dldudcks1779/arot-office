import { createRoot } from 'react-dom/client'
import { htmlDir, htmlLang, type Lang } from '@genoffice/i18n'
import { applyAiPanelPrefs, installScreenTips } from '@genoffice/ui'
import '@genoffice/ui/tokens.css'
import '@genoffice/ui/screentip.css'
import '@genoffice/ui/dropdown.css'
import type { UiTheme } from '../shared/ipc'
import App from './App'
import { LocaleProvider } from './i18n/locale'
import './styles.css'

function applyTheme(theme: UiTheme): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', theme)
}

installScreenTips()
window.imageApi.onThemeChanged(applyTheme)
window.imageApi.ai.onPanelPrefsChanged(applyAiPanelPrefs)
void Promise.all([
  window.imageApi.getLanguage().catch((): Lang => 'zh'),
  window.imageApi.getTheme().catch((): UiTheme => 'system'),
  window.imageApi.ai.getPanelPrefs().then(applyAiPanelPrefs, () => {}),
]).then(([lang, theme]) => {
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
  applyTheme(theme)
  createRoot(document.getElementById('root')!).render(
    <LocaleProvider initial={lang}>
      <App />
    </LocaleProvider>,
  )
})
