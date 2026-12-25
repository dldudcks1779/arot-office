import { type ReactElement } from 'react'
import type { SpeechErrorCode } from '@genoffice/speech'
import { Button, Dialog } from '../components/controls'
import { sizeOfAll, sizeText } from '../format'
import { useI18n, type StringKey } from '../i18n/locale'
import type { Models } from '../progress/use-models'

const WHY: Partial<Record<SpeechErrorCode, StringKey>> = {
  connection: 'modelConnection',
  'wrong-file': 'modelWrongFile',
  'no-space': 'modelNoSpace',
}
export const modelFailure = (code: SpeechErrorCode): StringKey => WHY[code] ?? 'modelStorage'

export function ModelsDialog({
  models,
  onClose,
}: {
  models: Models
  onClose(): void
}): ReactElement {
  const { lang, t } = useI18n()
  const { missing, failure } = models
  return (
    <Dialog
      title={t('modelsTitle')}
      onClose={onClose}
      buttons={
        <>
          <Button kind="link" onClick={() => void models.pick()}>
            {t('pickFile')}
          </Button>
          <span className="vn-grow" />
          <Button onClick={onClose}>{t('later')}</Button>
          <Button
            kind="primary"
            first
            onClick={() => {
              void models.get()
              onClose()
            }}
          >
            {t('get')}
          </Button>
        </>
      }
    >
      <p>{t('modelsText', { size: sizeOfAll(missing, lang) })}</p>
      <ul className="vn-box">
        {missing.map((model) => (
          <li key={model.file}>
            {t(/diar/i.test(model.file) ? 'modelDiarize' : 'modelTranscribe')}
            <span className="vn-dim">{sizeText(model.bytes, lang)}</span>
          </li>
        ))}
      </ul>
      {failure && (
        <p className="vn-error" role="alert">
          {t(modelFailure(failure))}
        </p>
      )}
      <p className="vn-cap">{t('modelsLater')}</p>
    </Dialog>
  )
}
