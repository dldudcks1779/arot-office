/**
 * Captions from speech, as they are made: the question before the model is
 * fetched the first time, and how far fetching and hearing are. The editing
 * page or the AI asked for them; what goes wrong is said where it was asked.
 */
import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import type { VideoSpeechState } from '../shared/ipc'
import { useI18n } from './i18n/locale'

export function SpeechStatus(): ReactElement | null {
  const { t } = useI18n()
  const [state, setState] = useState<VideoSpeechState>({ kind: 'idle' })
  useEffect(() => window.videoApi.onSpeechState(setState), [])

  if (state.kind === 'idle') return null
  if (state.kind === 'ask') {
    return (
      <div className="vd-export vd-question" role="alertdialog" aria-label={t('speechAskTitle')}>
        <strong>{t('speechAskTitle')}</strong>
        <span>{t('speechAsk', { size: state.megabytes })}</span>
        <div className="vd-answers">
          <button
            type="button"
            className="vd-button"
            onClick={() => window.videoApi.answerSpeech(false)}
          >
            {t('btnCancel')}
          </button>
          <button
            type="button"
            className="vd-button vd-primary"
            autoFocus
            onClick={() => window.videoApi.answerSpeech(true)}
          >
            {t('speechGet')}
          </button>
        </div>
      </div>
    )
  }
  if (state.kind === 'note') {
    return (
      <div className="vd-export" role="status">
        <span>{state.text}</span>
        <button type="button" className="vd-button" onClick={() => setState({ kind: 'idle' })}>
          {t('btnClose')}
        </button>
      </div>
    )
  }
  const percent = Math.floor(state.done * 100)
  return (
    <div className="vd-export" role="status">
      <span>{t(state.kind === 'getting' ? 'speechGetting' : 'speechHearing', { percent })}</span>
      <progress value={state.done} max={1} />
      <button type="button" className="vd-button" onClick={() => window.videoApi.stopSpeech()}>
        {t('btnCancel')}
      </button>
    </div>
  )
}
