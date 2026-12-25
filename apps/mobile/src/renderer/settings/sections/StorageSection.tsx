// Owner: track T6 (storage: sizes, clearing temp files, recovery copies, received copies). Draws the AI result
// store row that T7 owns among its own.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  clearStorage,
  storageUsage,
  type AppPlatform,
  type ClearStorageKind,
  type StorageUsage,
} from '@genoffice/mobile-bridge/home'
import {
  clearSearchIndex,
  getSearchIndexStats,
  type SearchIndexStats,
} from '@genoffice/mobile-bridge/search'
import type { HwpBackupEntry } from '@genoffice/mobile-bridge/transport'
import { IconChevronRight } from '../../components/MobileIcons'
import type { MobileAiSettingsSlot } from '../../ai/settingsSlot'
import { useActiveDocKey, useHomeRuntime } from '../../home/homeRuntime'
import { Button, iconPx, ListRow, SettingsGroup } from '../../ds'
import { SettingsVoiceNotes } from '../../editors/voice/settings/SettingsVoiceNotes'
import type { HomeHost } from '../../home/homeHost'
import { useMobileLocale } from '../../i18n'
import { ScanStorageRow } from '../../tools/scan/ScanStorageRow'
import { AiStorageRows } from './AiSection'
import { formatBytes } from './homeSettingsModel'
import { SettingsConfirm } from './SettingsConfirm'
import './homeSettings.css'

export interface StorageSectionProps {
  readonly aiSlot?: MobileAiSettingsSlot
  readonly aiEnabled?: boolean
  readonly platform?: AppPlatform
  readonly backups?: readonly HwpBackupEntry[]
  /** Everything below together; null until it was read. */
  readonly usedBytes?: number | null
  /** Told what the app keeps besides the AI results, each time it is read. */
  readonly onUsage?: (bytes: number) => void
  readonly onAiResults?: (bytes: number) => void
  readonly onOpenBackups?: () => void
}

/**
 * What the app keeps besides the person's documents: the size of each kind with its own [Clear]
 * beside it (none when there is nothing to clear), then the copies one goes back to.
 */
export function StorageSection({
  aiSlot,
  aiEnabled = false,
  platform,
  backups = [],
  usedBytes = null,
  onUsage,
  onAiResults,
  onOpenBackups,
}: StorageSectionProps) {
  const { t, lang } = useMobileLocale()
  const runtime = useHomeRuntime()
  // the document the app layer reports as open keeps its recovery copy when clearing
  const keepDocKey = useActiveDocKey() ?? undefined
  const aiRow = <AiStorageRows slot={aiSlot} aiEnabled={aiEnabled} onBytes={onAiResults} />
  const backupBytes = backups.reduce(
    (sum, item) => sum + (Number.isFinite(item.sizeBytes) ? item.sizeBytes : 0),
    0,
  )
  const backupsRow = (
    <ListRow
      variant="settings"
      title={t('homeSetStorageBackups')}
      subtitle={backups.length > 0 ? formatBytes(backupBytes, lang) : t('homeSetStorageEmpty')}
      trailing={<IconChevronRight size={iconPx('m')} className="mobile-chevron" />}
      onPress={onOpenBackups}
      testId="settings-open-backups"
    />
  )
  return (
    <>
      <div className="home-set-total">
        {usedBytes !== null && (
          <p className="home-set-total-size">
            {t('homeSetStorageUsed', { size: formatBytes(usedBytes, lang) })}
          </p>
        )}
        <p className="home-set-desc">{t('homeSetStorageLead')}</p>
      </div>
      {runtime ? (
        <>
          <StorageCards
            host={runtime}
            activeDocKey={keepDocKey}
            platform={platform}
            aiRow={aiRow}
            backupsRow={backupsRow}
            backupBytes={backupBytes}
            onUsage={onUsage}
          />
          <SettingsVoiceNotes host={runtime} />
        </>
      ) : (
        <>
          {aiRow}
          <SettingsGroup title={t('homeSetStorageKeep')}>{backupsRow}</SettingsGroup>
        </>
      )}
    </>
  )
}

function readUsage(raw: unknown): StorageUsage | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const num = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : null
  const recoveryBytes = num(record.recoveryBytes)
  const tempBytes = num(record.tempBytes)
  const backupBytes = num(record.backupBytes)
  if (recoveryBytes === null || tempBytes === null || backupBytes === null) return null
  const receivedBytes = num(record.receivedBytes)
  return receivedBytes === null
    ? { recoveryBytes, tempBytes, backupBytes }
    : { recoveryBytes, tempBytes, backupBytes, receivedBytes }
}

interface StorageCardProps {
  readonly host: HomeHost
  readonly activeDocKey?: string
  readonly platform?: AppPlatform
  readonly aiRow: ReactNode
  readonly backupsRow: ReactNode
  /** The listed backups together: the sizes are read again when one was deleted. */
  readonly backupBytes: number
  readonly onUsage?: ((bytes: number) => void) | undefined
}

function StorageCards({
  host,
  activeDocKey,
  platform,
  aiRow,
  backupsRow,
  backupBytes,
  onUsage,
}: StorageCardProps) {
  const { t, lang } = useMobileLocale()
  const client = host.client
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [indexStats, setIndexStats] = useState<SearchIndexStats | null>(null)
  const [scanDraftBytes, setScanDraftBytes] = useState(0)
  const [pending, setPending] = useState<ClearStorageKind | 'searchIndex' | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    try {
      setUsage(readUsage(await storageUsage(client)))
    } catch {
      setUsage(null)
    }
    try {
      setIndexStats(await getSearchIndexStats(client))
    } catch {
      setIndexStats(null)
    }
  }, [client])

  useEffect(() => {
    void reload()
  }, [reload, backupBytes])

  useEffect(() => {
    if (!usage) return
    const { recoveryBytes, tempBytes, receivedBytes = 0 } = usage
    onUsage?.(
      recoveryBytes +
        tempBytes +
        usage.backupBytes +
        receivedBytes +
        (indexStats?.bytes ?? 0) +
        scanDraftBytes,
    )
  }, [usage, indexStats, scanDraftBytes, onUsage])

  const confirmClear = async () => {
    if (!pending || busy) return
    const kind = pending
    setBusy(true)
    try {
      const res: unknown =
        kind === 'searchIndex'
          ? await clearSearchIndex(client)
          : await clearStorage(
              client,
              kind,
              kind === 'recovery' || kind === 'received' ? activeDocKey : undefined,
            )
      setPending(null)
      const freed =
        res && typeof res === 'object' ? (res as { freedBytes?: unknown }).freedBytes : undefined
      if (typeof freed === 'number') {
        host.showToast(t('homeSetStorageCleared', { size: formatBytes(freed, lang) }))
      }
      await reload()
      // the home's recovery notice and recent list show what was just cleared
      if (kind === 'recovery' || kind === 'received') void host.refreshHome()
    } catch {
      setPending(null)
      host.showToast({ message: t('homeSetFailed'), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const cancel = useCallback(() => setPending(null), [])

  const clearRow = (
    kind: ClearStorageKind | 'searchIndex',
    label: string,
    clearLabel: string,
    bytes: number | undefined,
    note?: string,
  ) => {
    const size = bytes === undefined ? undefined : formatBytes(bytes, lang)
    return (
      <div className="mobile-set-row">
        <span className="ds-row-text">
          <span className="mobile-set-label">{label}</span>
          {size !== undefined && (
            <span className="ds-row-hint">
              {bytes === 0 ? t('homeSetStorageEmpty') : note ? `${size} · ${note}` : size}
            </span>
          )}
        </span>
        {bytes !== undefined && bytes > 0 && (
          <Button
            variant={kind === 'recovery' ? 'danger' : 'secondary'}
            aria-label={clearLabel}
            onClick={() => setPending(kind)}
            disabled={busy}
            data-testid={`home-set-storage-clear-${kind === 'searchIndex' ? 'search-index' : kind}`}
          >
            {t('homeSetStorageClearAction')}
          </Button>
        )}
      </div>
    )
  }

  return (
    <>
      <SettingsGroup title={t('homeSetStorageClearable')} testId="home-set-storage">
        {usage?.receivedBytes !== undefined &&
          clearRow(
            'received',
            t('homeSetStorageReceived'),
            t('homeSetStorageClearReceived'),
            usage.receivedBytes,
            t('homeSetStorageReceivedNote'),
          )}
        {clearRow('temp', t('homeSetStorageTemp'), t('homeSetStorageClearTemp'), usage?.tempBytes)}
        {clearRow(
          'searchIndex',
          t('docSearchStorageIndex'),
          t('docSearchStorageClearIndex'),
          indexStats?.bytes,
        )}
        {aiRow}
      </SettingsGroup>
      <SettingsGroup title={t('homeSetStorageKeep')}>
        {clearRow(
          'recovery',
          t('homeSetStorageRecovery'),
          t('homeSetStorageClearRecovery'),
          usage?.recoveryBytes,
          t('homeSetStorageRecoveryNote'),
        )}
        <ScanStorageRow host={host} platform={platform} onBytes={setScanDraftBytes} />
        {backupsRow}
      </SettingsGroup>
      <SettingsConfirm
        open={pending !== null}
        title={
          pending === 'recovery'
            ? t('homeSetStorageClearRecoveryTitle')
            : pending === 'received'
              ? t('homeSetStorageClearReceivedTitle')
              : pending === 'searchIndex'
                ? t('docSearchStorageClearIndexTitle')
                : t('homeSetStorageClearTempTitle')
        }
        body={
          pending === 'recovery'
            ? t('homeSetStorageClearRecoveryBody')
            : pending === 'received'
              ? t('homeSetStorageClearReceivedBody')
              : pending === 'searchIndex'
                ? t('docSearchStorageClearIndexBody')
                : t('homeSetStorageClearTempBody')
        }
        actionLabel={t('homeSetStorageClearAction')}
        busy={busy}
        platform={platform}
        onConfirm={() => void confirmClear()}
        onCancel={cancel}
      />
    </>
  )
}
