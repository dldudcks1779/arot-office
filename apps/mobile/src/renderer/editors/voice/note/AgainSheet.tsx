/** [Write it down again]: which language is spoken, and what happens to what was corrected. */
import { useState } from 'react'
import { IconChevronDown } from '../../../components/MobileIcons'
import { Sheet } from '../../../components/Sheet'
import { Button, ChoiceGroup, iconPx, ListRow } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { VoiceDocument } from '../document'
import { languageName } from '../format'
import { AUTO, languageChoices } from '../start/languages'

export function AgainSheet({
  open,
  doc,
  onClose,
}: {
  readonly open: boolean
  readonly doc: VoiceDocument
  readonly onClose: () => void
}) {
  const { lang, t } = useMobileLocale()
  const [chosen, setChosen] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const language = chosen ?? doc.language
  const close = () => {
    setChosen(null)
    setPicking(false)
    onClose()
  }
  return (
    <Sheet
      open={open}
      title={t('voiceAgainTitle')}
      closeLabel={t('voiceClose')}
      onClose={close}
      initialDetent="auto"
      returnFocus={false}
      testId="voice-again"
    >
      <div className="voice-sheet">
        <p className="mobile-muted">{t('voiceAgainText')}</p>
        {picking ? (
          <ChoiceGroup
            label={t('voiceLanguage')}
            tiles="list"
            activation="manual"
            value={language}
            onChange={(value) => {
              setChosen(value)
              setPicking(false)
            }}
            options={[{ value: AUTO, label: t('voiceLanguageAuto') }, ...languageChoices(lang)]}
          />
        ) : (
          <div className="mobile-set-card">
            <ListRow
              variant="settings"
              title={t('voiceLanguage')}
              trailing={
                <span className="voice-value">
                  {language === AUTO ? t('voiceLanguageAuto') : languageName(language, lang)}
                  <IconChevronDown size={iconPx('s')} />
                </span>
              }
              onPress={() => setPicking(true)}
              testId="voice-again-language"
            />
          </div>
        )}
        <Button
          variant="primary"
          wide
          onClick={() => {
            void doc.hearAgain(language).catch(() => {
              doc.host.showToast({ message: t('voiceCommandFailed'), tone: 'error' })
            })
            close()
          }}
          data-testid="voice-again-ok"
        >
          {t('voiceAgainNow')}
        </Button>
      </div>
    </Sheet>
  )
}
