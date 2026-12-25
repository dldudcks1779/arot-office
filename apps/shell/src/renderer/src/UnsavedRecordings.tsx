import { useEffect, useState } from 'react'
import type { UnsavedRecordingEntry, VoiceShellApi } from '../../shared/voice-api'
import { formatStoreSize } from './SettingsResultStore'
import { voiceText } from './i18n/strings-voice'
import { useI18n } from './locale'
import './unsaved-recordings.css'

declare global {
  interface Window {
    aiOfficeVoice?: VoiceShellApi
  }
}

const ENDED = {
  disk: 'endedDisk',
  'app-absent': 'endedAppAbsent',
  system: 'endedSystem',
  broken: 'endedBroken',
} as const satisfies Record<NonNullable<UnsavedRecordingEntry['ended']>, string>

/** `4:05`, or `1:04:05` */
export function formatLength(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const two = (n: number): string => String(n).padStart(2, '0')
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

/**
 * Recordings that are in no file yet. They stay until the person saves or deletes
 * them, however old they are, so home shows them for as long as there are any.
 */
export function UnsavedRecordings() {
  const { lang, dateLocale } = useI18n()
  const [entries, setEntries] = useState<UnsavedRecordingEntry[]>([])

  useEffect(() => {
    const api = window.aiOfficeVoice
    if (!api) return
    let latest = 0
    const refresh = () => {
      const mine = ++latest
      void api.unsaved().then(
        (found) => mine === latest && setEntries(found),
        () => {},
      )
    }
    refresh()
    const stop = api.onUnsavedChanged(refresh)
    return () => {
      latest = -1
      stop()
    }
  }, [])

  if (entries.length === 0) return null
  return (
    <section className="unsaved-recordings" aria-label={voiceText(lang, 'unsavedTitle')}>
      <div className="quick-group-label">{voiceText(lang, 'unsavedTitle')}</div>
      <ul className="unsaved-recordings-list">
        {entries.map(
          ({ session, createdAt, durationMs, bytes, addedTo, unread, ended, name: fileName }) => {
            const when = new Date(createdAt).toLocaleString(dateLocale, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })
            const name = fileName ?? voiceText(lang, 'recordedOn', { when })
            const length =
              durationMs === null ? voiceText(lang, 'checking') : formatLength(durationMs)
            return (
              <li key={session} className="unsaved-recording">
                <div className="unsaved-recording-text">
                  <div className="unsaved-recording-name">{name}</div>
                  <div className="unsaved-recording-meta">
                    <span>{length}</span>
                    <span>{formatStoreSize(bytes, dateLocale)}</span>
                    {addedTo && <span>{voiceText(lang, 'addedTo', { name: addedTo })}</span>}
                    {unread && <span>{voiceText(lang, 'unread')}</span>}
                    {ended && <span>{voiceText(lang, ENDED[ended])}</span>}
                  </div>
                </div>
                <button
                  className="selection-action"
                  aria-label={voiceText(lang, 'openOne', { name })}
                  onClick={() => window.aiOfficeVoice?.openUnsaved(session)}
                >
                  {voiceText(lang, 'open')}
                </button>
                {durationMs !== null && (
                  <button
                    className="selection-action danger"
                    aria-label={voiceText(lang, 'deleteOne', { name })}
                    onClick={() => void window.aiOfficeVoice?.deleteUnsaved(session)}
                  >
                    {voiceText(lang, 'delete')}
                  </button>
                )}
              </li>
            )
          },
        )}
      </ul>
    </section>
  )
}
