/** A recording just ended: save it, keep it for later, or discard it. Closing the question keeps it. */
import { useState, type ReactElement } from 'react'
import { Button, Dialog } from '../components/controls'
import { exactLength } from '../format'
import { useI18n } from '../i18n/locale'

export function SettleDialog({
  added,
  lengthMs,
  saving,
  discarding,
  error,
  onSave,
  onLater,
  onDiscard,
}: {
  /** It was recorded onto a note that was there before. */
  added: boolean
  /** of what was just recorded */
  lengthMs: number
  saving: boolean
  discarding: boolean
  /** why it could not be saved or discarded */
  error: string | null
  onSave(): void
  onLater(): void
  onDiscard(): void
}): ReactElement {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  const said = error && (
    <p className="vn-error" role="alert">
      {error}
    </p>
  )
  if (asking) {
    return (
      <Dialog
        key="discard"
        title={t('discardTitle')}
        onClose={() => !discarding && setAsking(false)}
        buttons={
          <>
            <Button first disabled={discarding} onClick={() => setAsking(false)}>
              {t('back')}
            </Button>
            <Button kind="danger" disabled={discarding} onClick={onDiscard}>
              {t(discarding ? 'discarding' : 'discard')}
            </Button>
          </>
        }
      >
        <p>{t(added ? 'discardAdded' : 'discardNew')}</p>
        {said}
      </Dialog>
    )
  }
  return (
    <Dialog
      key="settle"
      title={t('settleTitle')}
      onClose={() => !saving && onLater()}
      buttons={
        <>
          <Button kind="danger" disabled={saving} onClick={() => setAsking(true)}>
            {t('discard')}
          </Button>
          <span className="vn-grow" />
          <Button disabled={saving} onClick={onLater}>
            {t('later')}
          </Button>
          <Button kind="primary" first disabled={saving} onClick={onSave}>
            {t(saving ? 'saving' : 'save')}
          </Button>
        </>
      }
    >
      <p>
        <b>{t('recordedLength', { length: exactLength(lengthMs, t) })}</b>
        <br />
        {t(added ? 'settleAdded' : 'settleNew')}
      </p>
      {said}
    </Dialog>
  )
}
