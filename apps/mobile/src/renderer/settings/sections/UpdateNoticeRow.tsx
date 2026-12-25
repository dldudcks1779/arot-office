// Owner: track T6. "New version notice" switch: the home tells once when the store has a newer
// version (home/appUpdate.ts).
import { SwitchRow } from '../../ds'
import { useHomeRuntime } from '../../home/homeRuntime'
import { updateHomePrefs } from '../../home/prefsStore'
import { useMobileLocale } from '../../i18n'
import { useSettingsPrefs } from './settingsHooks'

export function UpdateNoticeRow() {
  const { t } = useMobileLocale()
  const runtime = useHomeRuntime()
  const { prefs } = useSettingsPrefs()

  return (
    <SwitchRow
      title={t('homeSetUpdateNotice')}
      hint={t('homeSetUpdateNoticeDesc')}
      checked={prefs.updateNotice}
      onChange={(on) => {
        updateHomePrefs({ updateNotice: on }).catch(() =>
          runtime?.showToast({ message: t('homeSetFailed'), tone: 'error' }),
        )
      }}
      testId="home-set-update-notice"
    />
  )
}
