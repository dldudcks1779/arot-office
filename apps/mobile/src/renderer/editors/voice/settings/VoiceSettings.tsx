/** Voice notes in the settings: the models this phone has fetched, and their licenses. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { IconChevronRight } from '../../../components/MobileIcons'
import { Sheet } from '../../../components/Sheet'
import { Button, iconPx, ListRow, SettingsGroup } from '../../../ds'
import type { HomeHost } from '../../../home/homeHost'
import { useMobileLocale } from '../../../i18n'
import { SettingsConfirm } from '../../../settings/sections/SettingsConfirm'
import { useAppInfo } from '../../../settings/sections/settingsHooks'
import { sizeText } from '../format'
import { voiceService } from '../host/service'
import '../voice.css'

/** The build puts it there (`config/tracks/voice.ts`). */
const LICENSES = './licenses/voice-notes.txt'

export default function VoiceSettings({ host }: { readonly host: HomeHost }) {
  const { lang, t } = useMobileLocale()
  const { board, bridge } = voiceService(host.client.transport)
  const engine = useSyncExternalStore(board.subscribe, board.getState, board.getState)
  const platform = useAppInfo(host.client)?.platform
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [licenses, setLicenses] = useState<string | null>(null)
  useEffect(() => void board.look(), [board])

  const { have } = engine.models
  const remove = async () => {
    setBusy(true)
    try {
      await bridge.removeModels()
      await board.look()
    } catch {
      host.showToast({ message: t('homeSetFailed'), tone: 'error' })
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }
  const showLicenses = async () => {
    try {
      const answer = await fetch(LICENSES)
      if (!answer.ok) throw new Error(String(answer.status))
      setLicenses(await answer.text())
    } catch {
      host.showToast({ message: t('voiceSetLicensesFailed'), tone: 'error' })
    }
  }
  return (
    <SettingsGroup title={t('voiceSetTitle')} testId="voice-settings">
      {engine.available && (
        <ListRow
          variant="settings"
          title={t('voiceSetModels')}
          subtitle={have > 0 ? sizeText(have, lang) : t('voiceSetModelsNone')}
          trailing={
            have > 0 ? (
              <Button variant="ghost" onClick={() => setAsking(true)}>
                {t('voiceSetModelsDelete')}
              </Button>
            ) : undefined
          }
          testId="voice-settings-models"
        />
      )}
      <ListRow
        variant="settings"
        title={t('voiceSetLicenses')}
        trailing={<IconChevronRight size={iconPx('m')} className="mobile-chevron" />}
        onPress={() => void showLicenses()}
        hasPopup="dialog"
        testId="voice-settings-licenses"
      />
      <SettingsConfirm
        open={asking}
        title={t('voiceSetModelsDeleteTitle')}
        body={t('voiceSetModelsDeleteText')}
        actionLabel={t('voiceSetModelsDelete')}
        busy={busy}
        platform={platform}
        onConfirm={() => void remove()}
        onCancel={() => setAsking(false)}
      />
      <Sheet
        open={licenses !== null}
        title={t('voiceSetLicenses')}
        closeLabel={t('voiceClose')}
        onClose={() => setLicenses(null)}
        initialDetent="large"
        testId="voice-licenses"
      >
        <pre className="voice-licenses">{licenses}</pre>
      </Sheet>
    </SettingsGroup>
  )
}
