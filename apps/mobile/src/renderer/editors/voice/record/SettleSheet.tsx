/** A recording just ended: save it, keep it for later, or discard it. Closing the question keeps it. */
import { useEffect, useState } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import { Sheet } from '../../../components/Sheet'
import { Button, ListRow } from '../../../ds'
import { HomeConfirmDialog } from '../../../home/actions/HomeConfirmDialog'
import { useMobileLocale } from '../../../i18n'
import type { NoteView, VoiceDocument } from '../document'
import { lengthText } from '../format'
import { noticeText } from './noticeText'

export function SettleSheet({
  doc,
  view,
  saving,
  platform,
  onSave,
}: {
  readonly doc: VoiceDocument
  readonly view: NoteView
  readonly saving: boolean
  readonly platform: AppPlatform
  readonly onSave: () => void
}) {
  const { t } = useMobileLocale()
  const [asking, setAsking] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [failed, setFailed] = useState(false)
  // It comes with the screen it is on, whose place in the order of Back is taken last. Opened a
  // moment later the question is above it, and Back answers the question instead of leaving.
  const [isOnTop, setIsOnTop] = useState(false)
  useEffect(() => setIsOnTop(true), [])
  const added = view.unsavedSound === 'append'
  const busy = saving || discarding

  const discard = async () => {
    setAsking(false)
    setDiscarding(true)
    setFailed(!(await doc.discard()))
    setDiscarding(false)
  }
  return (
    <>
      <Sheet
        open={view.justRecorded && isOnTop}
        title={t('voiceSettleTitle')}
        closeLabel={t('voiceLater')}
        onClose={() => !busy && void doc.keepForLater()}
        initialDetent="auto"
        testId="voice-settle"
      >
        <div className="voice-sheet">
          {view.endedBy && (
            <p className="voice-say" role="alert" data-testid="voice-settle-why">
              {noticeText(view.endedBy, 0, t)}
            </p>
          )}
          <div className="mobile-set-card">
            <ListRow variant="settings" title={t('voiceSettleName')} trailing={view.title} />
            <ListRow
              variant="settings"
              title={t('voiceSettleLength')}
              trailing={lengthText(view.note.manifest.durationMs, t)}
            />
          </div>
          <p className="mobile-muted">{t(added ? 'voiceSettleAdded' : 'voiceSettleNew')}</p>
          {failed && (
            <p className="voice-say voice-danger" role="alert">
              {t('voiceDiscardFailed')}
            </p>
          )}
          <Button
            variant="primary"
            wide
            busy={saving}
            busyLabel={t('voiceSaving')}
            disabled={discarding}
            onClick={onSave}
            data-testid="voice-settle-save"
          >
            {t('voiceSave')}
          </Button>
          <div className="voice-pair">
            <Button
              wide
              disabled={busy}
              onClick={() => void doc.keepForLater()}
              data-testid="voice-settle-later"
            >
              {t('voiceLater')}
            </Button>
            <Button
              variant="danger"
              wide
              disabled={saving}
              busy={discarding}
              onClick={() => setAsking(true)}
              data-testid="voice-settle-discard"
            >
              {t('voiceDiscard')}
            </Button>
          </div>
        </div>
      </Sheet>
      <HomeConfirmDialog
        open={asking}
        title={t('voiceDiscardTitle')}
        message={t(added ? 'voiceDiscardAdded' : 'voiceDiscardNew')}
        confirmLabel={t('voiceDiscard')}
        cancelLabel={t('voiceBack')}
        danger
        platform={platform}
        onConfirm={() => void discard()}
        onCancel={() => setAsking(false)}
        testId="voice-discard"
      />
    </>
  )
}
