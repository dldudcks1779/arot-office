import { useEffect, useState } from 'react'
import {
  normalizeRecentFileSettings,
  type RecentFileSettings,
} from '../../shared/recent-file-settings'
import { useI18n } from './locale'

export function useRecentFileSettings(): RecentFileSettings | null {
  const [settings, setSettings] = useState<RecentFileSettings | null>(null)
  useEffect(() => {
    const api = window.aiOffice
    let active = true
    let changed = false
    const unsubscribe = api.onRecentFilesChanged?.((next) => {
      changed = true
      setSettings(next)
    })
    if (api.recentFileSettings) {
      void api.recentFileSettings().then(
        (next) => {
          if (active && !changed) setSettings(normalizeRecentFileSettings(next))
        },
        () => undefined,
      )
    } else {
      setSettings(normalizeRecentFileSettings(undefined))
    }
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])
  return settings
}

export function ClearRecentFilesButton({ inSettings = false }: { inSettings?: boolean }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const clear = async () => {
    if (!window.confirm(t('recentFilesClearConfirm'))) return
    setBusy(true)
    setFailed(false)
    try {
      await window.aiOffice.clearRecentFiles()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className={inSettings ? 'set-btn danger' : 'selection-action danger'}
        disabled={busy}
        onClick={() => void clear()}
      >
        {t('recentFilesClear')}
      </button>
      {failed && <span role="alert">{t('recentFilesClearFailed')}</span>}
    </>
  )
}

const TOGGLES = [
  { key: 'showOnHome', label: 'setShowRecentFiles', description: 'setShowRecentFilesDesc' },
  { key: 'record', label: 'setRecordRecentFiles', description: 'setRecordRecentFilesDesc' },
] as const

export function RecentFilesSettingsField() {
  const { t } = useI18n()
  const settings = useRecentFileSettings()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!settings) return null

  const change = async (key: keyof RecentFileSettings) => {
    setBusy(true)
    setFailed(false)
    try {
      await window.aiOffice.setRecentFileSetting(key, !settings[key])
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {TOGGLES.map(({ key, label, description }) => (
        <div className="set-field" key={key}>
          <div className="set-field-text">
            <div className="set-field-stack">
              <div className="set-field-label">{t(label)}</div>
              <div className="set-field-desc">{t(description)}</div>
            </div>
          </div>
          <button
            className="set-switch"
            role="switch"
            aria-checked={settings[key]}
            aria-label={t(label)}
            disabled={busy}
            onClick={() => void change(key)}
          />
        </div>
      ))}
      <div className="set-field">
        <ClearRecentFilesButton inSettings />
      </div>
      {failed && (
        <div role="alert" className="set-sub-failed">
          {t('recentFilesSettingsFailed')}
        </div>
      )}
    </>
  )
}
