// Owner: track T6 (HWP original backups and their total size).
import { useCallback, useState } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import type { HwpBackupEntry, MobileRestoreTarget } from '@genoffice/mobile-bridge/transport'
import { useMobileLocale } from '../../i18n'
import { DocTypeIcon } from '../../components/MobileIcons'
import { Button, SettingsGroup, iconPx } from '../../ds'
import { formatBytes } from './homeSettingsModel'
import { SettingsConfirm } from './SettingsConfirm'
import './homeSettings.css'

export interface BackupsSectionProps {
  readonly backups: readonly HwpBackupEntry[]
  readonly platform?: AppPlatform
  readonly onRestoreBackup: (backupId: string, target: MobileRestoreTarget) => Promise<void>
  readonly onDeleteBackup: (backupId: string) => Promise<void>
}

export function BackupsSection({
  backups,
  platform,
  onRestoreBackup,
  onDeleteBackup,
}: BackupsSectionProps) {
  const { t, lang } = useMobileLocale()
  // a deleted backup cannot be had back, so the question names it first
  const [pending, setPending] = useState<HwpBackupEntry | null>(null)
  const [busy, setBusy] = useState(false)
  const keep = useCallback(() => setPending(null), [])
  const confirmDelete = async () => {
    if (!pending || busy) return
    setBusy(true)
    try {
      await onDeleteBackup(pending.backupId)
    } finally {
      setPending(null)
      setBusy(false)
    }
  }
  const totalBytes = backups.reduce(
    (sum, item) => sum + (Number.isFinite(item.sizeBytes) ? item.sizeBytes : 0),
    0,
  )
  return (
    <>
      <SettingsGroup
        title={t('settingsBackupsSection')}
        titleHidden
        note={
          backups.length > 0 ? (
            <span data-testid="home-set-backups-total">
              {t('homeSetBackupsTotal', { size: formatBytes(totalBytes, lang) })}
            </span>
          ) : undefined
        }
      >
        {backups.length === 0 ? (
          <p className="mobile-muted home-set-block">{t('settingsBackupsEmpty')}</p>
        ) : (
          <ul className="home-set-list" data-testid="settings-backup-list">
            {backups.map((item) => (
              <li key={item.backupId} className="mobile-list-item-col home-set-block">
                <div className="mobile-list-row">
                  <div className="mobile-list-meta">
                    <DocTypeIcon format={item.format} size={iconPx('l')} />
                    <span className="mobile-list-name">{item.originalName}</span>
                  </div>
                  <span className="mobile-badge">{item.format.toUpperCase()}</span>
                </div>
                <div className="mobile-row-actions">
                  <Button onClick={() => void onRestoreBackup(item.backupId, 'in-place')}>
                    {t('backupRestoreInPlace')}
                  </Button>
                  <Button onClick={() => void onRestoreBackup(item.backupId, 'save-as')}>
                    {t('backupRestoreSaveAs')}
                  </Button>
                  <Button variant="danger" onClick={() => setPending(item)}>
                    {t('backupDelete')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SettingsGroup>
      <SettingsConfirm
        open={pending !== null}
        title={t('homeSetBackupDeleteTitle', { name: pending?.originalName ?? '' })}
        body={t('homeSetBackupDeleteBody')}
        actionLabel={t('backupDelete')}
        busy={busy}
        platform={platform}
        onConfirm={() => void confirmDelete()}
        onCancel={keep}
      />
    </>
  )
}
