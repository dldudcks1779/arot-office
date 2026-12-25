/** The two things in the menu of a note that have to be thought about. */
import { useState, type ReactElement } from 'react'
import { Button, Dialog } from '../components/controls'
import { useI18n } from '../i18n/locale'
import { LanguageChoice } from '../start/LanguageChoice'

export function HearAgainDialog({
  language,
  languages,
  onAgain,
  onClose,
}: {
  language: string
  languages: readonly string[]
  onAgain(language: string): void
  onClose(): void
}): ReactElement {
  const { t } = useI18n()
  const [chosen, setChosen] = useState(language)
  return (
    <Dialog
      title={t('hearAgainTitle')}
      onClose={onClose}
      buttons={
        <>
          <Button first onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button kind="primary" onClick={() => onAgain(chosen)}>
            {t('hearAgainNow')}
          </Button>
        </>
      }
    >
      <p>{t('hearAgainText')}</p>
      <LanguageChoice value={chosen} languages={languages} onPick={setChosen} />
    </Dialog>
  )
}

export function DeleteSoundDialog({
  deleting,
  error,
  onDelete,
  onClose,
}: {
  deleting: boolean
  error: string | null
  onDelete(): void
  onClose(): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <Dialog
      title={t('deleteSoundTitle')}
      onClose={() => !deleting && onClose()}
      buttons={
        <>
          <Button first disabled={deleting} onClick={onClose}>
            {t('back')}
          </Button>
          <Button kind="danger" disabled={deleting} onClick={onDelete}>
            {t(deleting ? 'deletingSound' : 'deleteSoundNow')}
          </Button>
        </>
      }
    >
      <p>{t('deleteSoundText')}</p>
      {error && (
        <p className="vn-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
