/** Leave to fetch the speech models. Nothing is fetched before the person says so. */
import { useState } from 'react'
import { Sheet } from '../../../components/Sheet'
import { Button, SwitchRow } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import { sizeText } from '../format'
import { remember, remembered } from '../remembered'

export function ModelsSheet({
  open,
  bytes,
  onClose,
  onGet,
}: {
  readonly open: boolean
  /** what is still missing */
  readonly bytes: number
  readonly onClose: () => void
  readonly onGet: (fetch: { wifiOnly: boolean }) => void
}) {
  const { lang, t } = useMobileLocale()
  const [wifiOnly, setWifiOnly] = useState(() => remembered('wifiOnly') !== 'no')
  return (
    <Sheet
      open={open}
      title={t('voiceModelsTitle')}
      closeLabel={t('voiceLater')}
      onClose={onClose}
      initialDetent="auto"
      testId="voice-models"
    >
      <div className="voice-sheet">
        <p className="mobile-muted">{t('voiceModelsText', { size: sizeText(bytes, lang) })}</p>
        <div className="mobile-set-card">
          <SwitchRow
            title={t('voiceModelsWifi')}
            checked={wifiOnly}
            onChange={(on) => {
              remember('wifiOnly', on ? 'yes' : 'no')
              setWifiOnly(on)
            }}
          />
        </div>
        <p className="voice-caption">{t('voiceModelsLater')}</p>
        <div className="voice-pair">
          <Button wide onClick={onClose}>
            {t('voiceLater')}
          </Button>
          <Button
            variant="primary"
            wide
            onClick={() => onGet({ wifiOnly })}
            data-testid="voice-models-get"
          >
            {t('voiceModelsGet')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
