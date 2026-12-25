import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { formatNoteTime } from '@genoffice/voice-note'
import type { LiveRecording, RecordingCommand, RecordingScreen } from '../../shared/ipc'
import { noticeMessage } from '../../shared/notices'
import { Button, IconButton } from '../components/controls'
import { Icon } from '../components/icons'
import { watchComposing } from '../editor/composing'
import { useI18n, type StringKey, type TFunc } from '../i18n/locale'
import { NotePad, type PadParts } from './NotePad'
import { OtherMicrophones } from './OtherMicrophones'
import type { PadDesk } from './pad'
import { Questions } from './Questions'
import { Wave } from './Wave'

const MICROPHONE_SHOWN_MS = 8_000

const DESK: PadDesk = {
  add: (item, after) => window.voiceApi.addItem({ ...item, after }),
  edit: (id, text) => window.voiceApi.editItem(id, text),
  remove: (id) => window.voiceApi.removeItem(id),
}
const padParts = (t: TFunc): PadParts => ({
  write: t('writeMemo'),
  edit: (time) => t('editMemo', { time }),
  hint: t('writeHere'),
  mark: t('mark'),
  markIcon: <Icon name="flag" />,
  remove: (time, onRemove) => (
    <IconButton icon="trash" label={t('removeMemo', { time })} aside onClick={onRemove} />
  ),
})

/** What the recording is doing, for the line beside its time. */
export function stateText({ status, trouble }: Omit<LiveRecording, 'items'>): StringKey {
  if (trouble === 'lost') return 'lost'
  if (trouble) return trouble
  if (status.saving || status.state === 'finished') return 'finishing'
  switch (status.state) {
    case 'recording':
      return 'recording'
    case 'paused':
      return 'paused'
    case 'asking':
      return 'waitingAnswer'
    default:
      return 'waitingMicrophone'
  }
}

/** The recording as the app knows it. A page that was drawn anew is told right away. */
function useLive(screen: RecordingScreen): LiveRecording {
  const [live, setLive] = useState<LiveRecording>(screen)
  useEffect(() => {
    const stops = [
      window.voiceApi.onStatus((next) => setLive((now) => ({ ...now, ...next }))),
      window.voiceApi.onItems((items) => setLive((now) => ({ ...now, items }))),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])
  return live
}

/** The name of the microphone for a while after the recorder took another one. */
function useNewMicrophone({ microphone }: LiveRecording['status']): string | null {
  const last = useRef(microphone)
  const [shown, setShown] = useState<string | null>(null)
  const id = microphone?.id
  useEffect(() => {
    const before = last.current
    if (!microphone || microphone.id === before?.id) return
    last.current = microphone
    if (!before) return
    setShown(microphone.name)
    const timer = setTimeout(() => setShown(null), MICROPHONE_SHOWN_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the id tells one from the other
  }, [id])
  return shown
}

export function RecordScreen({ screen }: { screen: RecordingScreen }): ReactElement {
  const { lang, t } = useI18n()
  const live = useLive(screen)
  const { status, trouble, maySleep, appendFromMs, items } = live
  const newMicrophone = useNewMicrophone(status)
  const [failure, setFailure] = useState<StringKey | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const state = stateText(live)
  const recording = state === 'recording'
  const paused = status.state === 'paused'

  const order = async (command: RecordingCommand, said: StringKey = 'commandFailed') => {
    setFailure(null)
    const taken = await window.voiceApi.command(command).catch(() => false)
    if (!taken) setFailure(said)
    return taken
  }
  const memoFailed = useCallback(() => setFailure('memoFailed'), [])
  const mark = () => void window.voiceApi.addItem({ kind: 'mark', text: '' }).catch(memoFailed)
  const finish = async () => {
    setFinishing(true)
    // When it worked, the note takes the place of this screen.
    if (!(await order({ type: 'finish' }, 'finishFailed'))) setFinishing(false)
  }

  const retry = async () => {
    setRetrying(true)
    await order({ type: 'retry' })
    setRetrying(false)
  }

  const now = useRef(status.durationMs)
  now.current = status.durationMs
  const nowMs = useCallback(() => now.current, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` is a new function each time
  const parts = useMemo(() => padParts(t), [lang])
  useEffect(watchComposing, [])

  const markNow = useRef(mark)
  markNow.current = mark
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const plain = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
      if (!plain || event.code !== 'KeyM' || event.repeat) return
      event.preventDefault()
      markNow.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const notices = status.notices.filter(
    ({ type }) => type !== 'ask-after-break' && type !== 'ask-after-sleep',
  )
  const busy = finishing || retrying || state === 'finishing' || trouble === 'restarting'
  return (
    <main className="vn-mid">
      <div className="vn-record" data-state={state}>
        <div className="vn-group">
          <div className="vn-row vn-clock">
            <span className="vn-dot" aria-hidden="true" />
            <h1 className="vn-num" role="timer">
              {formatNoteTime(appendFromMs + status.durationMs)}
            </h1>
            <span className="vn-dim" role="status">
              {recording && status.microphone ? status.microphone.name : t(state)}
            </span>
            <div className="vn-row vn-actions">
              <Button icon="flag" aside onClick={mark}>
                {t('addMark')}
              </Button>
              {status.state !== 'asking' && trouble !== 'lost' && (
                <Button
                  icon={paused ? 'mic' : 'pause'}
                  disabled={busy}
                  onClick={() => void order({ type: paused ? 'resume' : 'pause' })}
                >
                  {t(paused ? 'resume' : 'pause')}
                </Button>
              )}
              <Button kind="primary" icon="stop" disabled={busy} onClick={() => void finish()}>
                {t('finish')}
              </Button>
            </div>
          </div>
          {appendFromMs > 0 && (
            <p className="vn-cap">{t('goesOnFrom', { time: formatNoteTime(appendFromMs) })}</p>
          )}
        </div>

        {failure && (
          <p className="vn-say danger" role="alert">
            {t(failure)}
          </p>
        )}
        {trouble === 'lost' && (
          <section className="vn-ask danger" role="alert">
            <h2>{t('noticeLost')}</h2>
            <p>{t('lostDetail')}</p>
            <div className="vn-row">
              <Button disabled={busy} onClick={() => void retry()}>
                {t(retrying ? 'restarting' : 'tryAgain')}
              </Button>
            </div>
          </section>
        )}
        {!trouble && (
          <Questions
            status={status}
            finishing={finishing}
            onFinish={() => void finish()}
            order={(command) => void order(command)}
          />
        )}
        {newMicrophone && (
          <p className="vn-say" role="status">
            {t('microphoneNow', { name: newMicrophone })}
          </p>
        )}
        {maySleep && (
          <p className="vn-say" role="status">
            <b>{t('noticeMaySleep')}</b>
            <span>{t('noticeMaySleepBody')}</span>
          </p>
        )}
        {notices.map((notice) => {
          const { title, body } = noticeMessage(notice, t)
          return (
            <section key={notice.type} className="vn-say" role="status">
              <b>{title}</b>
              <span>{body}</span>
              {notice.type === 'microphone-not-allowed' && (
                <Button onClick={() => window.voiceApi.openMicrophoneSettings()}>
                  {t('openSettings')}
                </Button>
              )}
              {notice.type === 'no-sound' && !trouble && (
                <OtherMicrophones
                  status={status}
                  onPick={(device) => void order({ type: 'pick', device })}
                />
              )}
            </section>
          )
        })}

        <Wave at={status.durationMs} level={status.level} />
        {status.power.battery && (
          <p className="vn-cap">
            {t('lidStops')} {status.power.screenKeptOn && t('screenStaysOn')}
          </p>
        )}
        <section className="vn-notes" aria-labelledby="vn-notes">
          <div className="vn-row">
            <h2 id="vn-notes" className="vn-grow">
              {t('notes')}
            </h2>
            <span className="vn-cap">{t('notesHint')}</span>
          </div>
          <NotePad
            items={items}
            fromMs={appendFromMs}
            desk={DESK}
            nowMs={nowMs}
            parts={parts}
            onFailed={memoFailed}
            onMenu={window.voiceApi.onMenuCommand}
          />
          {items.length === 0 && <p className="vn-cap">{t('stays')}</p>}
        </section>
      </div>
    </main>
  )
}
