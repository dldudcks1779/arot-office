import { useCallback, useEffect, useState } from 'react'
import { formatStoreSize } from './SettingsResultStore'
import { voiceText } from './i18n/strings-voice'
import { useI18n } from './locale'

/** Settings → General: what the models for writing down recordings take, and deleting them. */
export function SpeechModelsField() {
  const { lang, t, dateLocale } = useI18n()
  const [size, setSize] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const refresh = useCallback(
    async () => setSize((await window.aiOfficeVoice?.modelsSize().catch(() => null)) ?? null),
    [],
  )
  useEffect(() => void refresh(), [refresh])

  const remove = async () => {
    setAsking(false)
    setBusy(true)
    setFailed(false)
    await window.aiOfficeVoice?.removeModels().catch(() => setFailed(true))
    await refresh()
    setBusy(false)
  }

  const sizeText = size === null ? '—' : formatStoreSize(size, dateLocale)
  return (
    <>
      <div className="set-field" data-testid="speech-models">
        <div className="set-field-text">
          <div className="set-field-stack">
            <div className="set-field-label">{voiceText(lang, 'models')}</div>
            <div className="set-field-desc">
              {voiceText(lang, 'modelsDesc', { size: sizeText })}
            </div>
          </div>
        </div>
        <button
          className="set-btn danger"
          disabled={busy || asking || !size}
          onClick={() => setAsking(true)}
        >
          {voiceText(lang, 'modelsDelete')}
        </button>
      </div>
      {asking && (
        <div
          className="set-adv-confirm"
          role="alertdialog"
          aria-label={voiceText(lang, 'modelsDelete')}
        >
          <div className="set-field-desc set-adv-warning">{voiceText(lang, 'modelsConfirm')}</div>
          <div className="set-btn-row">
            <button className="set-btn" onClick={() => setAsking(false)}>
              {t('cancel')}
            </button>
            <button className="set-btn danger" onClick={() => void remove()}>
              {voiceText(lang, 'modelsDelete')}
            </button>
          </div>
        </div>
      )}
      {failed && (
        <div className="set-field-desc set-adv-warning" role="alert">
          {voiceText(lang, 'modelsFailed')}
        </div>
      )}
    </>
  )
}
