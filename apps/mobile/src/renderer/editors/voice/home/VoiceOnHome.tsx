/**
 * Voice notes on the home: the recording that runs, as a line at the top, and the recordings that
 * are in no file yet.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatNoteTime, type NoteKey, type UnsavedRecording } from '@genoffice/voice-note'
import { DocTypeIcon } from '../../../components/MobileIcons'
import { Button, iconPx } from '../../../ds'
import { HomeConfirmDialog } from '../../../home/actions/HomeConfirmDialog'
import type { HomeHost } from '../../../home/homeHost'
import { useMobileLocale } from '../../../i18n'
import { useAppInfo } from '../../../settings/sections/settingsHooks'
import { recordingWhen, whyNotRecording } from '../document'
import { lengthText, sizeText } from '../format'
import { withoutExtension } from '../host/files'
import { voiceService, type VoiceService } from '../host/service'
import { isRecording, stateText } from '../record/RecordScreen'
import { noticeText } from '../record/noticeText'
import '../voice.css'

const useDesk = ({ desk }: VoiceService) =>
  useSyncExternalStore(desk.subscribe, desk.getView, desk.getView)

/** `onLive`: other notices of the home rest while a recording runs. */
export default function VoiceOnHome({
  host,
  onLive,
}: {
  readonly host: HomeHost
  readonly onLive: (live: boolean) => void
}) {
  const service = voiceService(host.client.transport)
  const { live } = useDesk(service)
  const isLive = live !== null
  useEffect(() => {
    onLive(isLive)
    return () => onLive(false)
  }, [isLive, onLive])
  // It may have ended, or begun again, while another screen was there.
  useEffect(() => void service.desk.look(), [service])
  return (
    <>
      {isLive && <RecordingLine service={service} host={host} />}
      <Unsaved service={service} host={host} />
    </>
  )
}

function RecordingLine({
  service,
  host,
}: {
  readonly service: VoiceService
  readonly host: HomeHost
}) {
  const { t } = useMobileLocale()
  const { live } = useDesk(service)
  if (!live) return null
  const { status, appendFromMs } = live
  const state = stateText(status)
  return (
    <div className="voice-home-line" data-testid="voice-home-recording">
      <span className="voice-state" data-live={state === 'voiceRecording' || undefined}>
        {t(state)}
      </span>
      <span className="voice-grow voice-num">
        {formatNoteTime(appendFromMs + (status?.durationMs ?? 0))}
      </span>
      {status && !isRecording(status) && !status.saving && (
        <p className="voice-not-now">{t('voiceNotNow')}</p>
      )}
      {status?.notices.map((notice) => (
        <p key={notice.type} className="voice-home-notice">
          {noticeText(notice, appendFromMs, t)}
        </p>
      ))}
      <Button onClick={() => void host.createNew('voicenote')}>{t('voiceHomeShow')}</Button>
    </div>
  )
}

interface Asked {
  readonly recording: UnsavedRecording
  /** The person was told that changes of the note go as well. */
  readonly changes: boolean
}

function Unsaved({ service, host }: { readonly service: VoiceService; readonly host: HomeHost }) {
  const { lang, t } = useMobileLocale()
  const platform = useAppInfo(host.client)?.platform ?? 'other'
  const [list, setList] = useState<readonly UnsavedRecording[]>([])
  const [behind, setBehind] = useState<readonly (readonly [string, string])[]>([])
  const [asked, setAsked] = useState<Asked | null>(null)
  const [busy, setBusy] = useState(false)
  const broken = useDesk(service).recorder?.interrupted ?? null

  // An answer may come after that to a later question, and then it is out of date.
  const asks = useRef(0)
  const look = useCallback(() => {
    const ask = ++asks.current
    setBehind([...service.files.behind])
    service.unsavedRecordings().then(
      (found) => ask === asks.current && setList(found),
      () => {},
    )
  }, [service])
  useEffect(() => {
    look()
    return service.subscribe(look)
  }, [service, look, broken])

  const open = async (key: NoteKey) => {
    service.next = key
    try {
      await host.createNew('voicenote')
    } catch {
      host.showToast({ message: t('voiceCannotOpen'), tone: 'error' })
    } finally {
      // The person thought better of it: the next new note is not this one.
      if (service.next === key) service.next = null
    }
  }
  const remove = async ({ recording, changes }: Asked) => {
    setAsked(null)
    const deleted = await service.deleteUnsaved(recording.session, changes).catch(() => null)
    if (deleted === 'has-changes') setAsked({ recording, changes: true })
    else if (deleted !== 'deleted') {
      host.showToast({
        message: t(deleted === 'held' ? 'voiceHomeDeleteHeld' : 'voiceHomeDeleteFailed'),
        tone: 'error',
      })
    }
  }
  const goOn = async () => {
    if (!broken) return
    setBusy(true)
    try {
      if (await service.desk.resume(broken)) await host.createNew('voicenote')
      else await open({ session: broken })
    } catch (error) {
      host.showToast({ message: t(whyNotRecording(error)), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const finish = async () => {
    if (!broken) return
    setBusy(true)
    try {
      await service.desk.finishBroken(broken)
      await open({ session: broken })
    } catch {
      host.showToast({ message: t('voiceFinishFailed'), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  if (list.length === 0 && behind.length === 0 && !broken) return null
  return (
    <section
      className="mobile-card mobile-recovery-banner voice-home"
      aria-label={t('voiceHomeUnsaved')}
      data-testid="voice-home-unsaved"
    >
      <h2 className="mobile-section-title">{t('voiceHomeUnsaved')}</h2>
      <ul className="mobile-list">
        {broken && (
          <li className="mobile-list-item-col">
            <div className="mobile-list-row">
              <div className="mobile-list-meta">
                <DocTypeIcon format="voicenote" size={iconPx('l')} />
                <span className="voice-home-what">
                  <span className="mobile-list-name">{t('voiceBrokeOffTitle')}</span>
                  <span className="voice-caption">{t('voiceBrokeOffText')}</span>
                </span>
              </div>
            </div>
            <div className="mobile-row-actions">
              <Button variant="primary" disabled={busy} onClick={() => void goOn()}>
                {t('voiceResumeRecording')}
              </Button>
              <Button disabled={busy} onClick={() => void finish()}>
                {t('voiceFinish')}
              </Button>
            </div>
          </li>
        )}
        {behind.map(([path, name]) => (
          <li key={path} className="mobile-list-item-col" data-testid="voice-home-behind">
            <div className="mobile-list-row">
              <div className="mobile-list-meta">
                <DocTypeIcon format="voicenote" size={iconPx('l')} />
                <span className="voice-home-what">
                  <span className="mobile-list-name">{withoutExtension(name)}</span>
                  <span className="voice-caption">{t('voiceBehind')}</span>
                </span>
              </div>
            </div>
            <div className="mobile-row-actions">
              <Button variant="primary" onClick={() => void open({ path })}>
                {t('voiceHomeOpen')}
              </Button>
            </div>
          </li>
        ))}
        {list.map((recording) => {
          const { session, createdAt, durationMs, bytes, parts, addedTo, unread, name } = recording
          const { ended } = recording
          const about = [
            durationMs === null ? t('voiceHomeBeingLooked') : lengthText(durationMs, t),
            sizeText(bytes, lang),
            ...(parts > 1 ? [t('voiceHomeParts', { count: parts })] : []),
            ...(addedTo ? [t('voiceHomeAddedTo', { name: addedTo })] : []),
            ...(unread ? [t('voiceHomeUnread')] : []),
            ...(ended ? [t(ended === 'disk' ? 'voiceEndedDisk' : 'voiceBrokeOffTitle')] : []),
          ]
          return (
            <li key={session} className="mobile-list-item-col">
              <div className="mobile-list-row">
                <div className="mobile-list-meta">
                  <DocTypeIcon format="voicenote" size={iconPx('l')} />
                  <span className="voice-home-what">
                    <span className="mobile-list-name">
                      {name ?? t('voiceRecordingName', { when: recordingWhen(createdAt) })}
                    </span>
                    <span className="voice-caption">{about.join(' · ')}</span>
                  </span>
                </div>
              </div>
              <div className="mobile-row-actions">
                <Button variant="primary" onClick={() => void open({ session })}>
                  {t('voiceHomeOpen')}
                </Button>
                <Button
                  variant="ghost"
                  disabled={durationMs === null}
                  onClick={() => setAsked({ recording, changes: false })}
                >
                  {t('voiceHomeDelete')}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      <HomeConfirmDialog
        open={asked !== null}
        title={t('voiceHomeDeleteTitle')}
        message={
          asked?.changes
            ? t('voiceHomeDeleteChanges')
            : asked && asked.recording.parts > 1
              ? t('voiceHomeDeleteMany', { count: asked.recording.parts })
              : t('voiceHomeDeleteText')
        }
        confirmLabel={t('voiceHomeDelete')}
        cancelLabel={t('voiceBack')}
        danger
        platform={platform}
        onConfirm={() => asked && void remove(asked)}
        onCancel={() => setAsked(null)}
        testId="voice-home-delete"
      />
    </section>
  )
}
