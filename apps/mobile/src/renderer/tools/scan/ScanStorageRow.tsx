/**
 * Settings > Storage row for persistent in-progress scan bundles (spec section 4.2).
 *
 * Shows bundle count + disk usage and provides [Delete all] behind a confirmation dialog.
 * Mirrors `AiResultsRows` so `StorageSection` stays minimal and track-isolated.
 */
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import {
  deleteAllScanDrafts,
  getScanDraftStorageUsage,
  isScanDraftInUseError,
  type ScanDraftStorageUsage,
} from '@genoffice/mobile-bridge/scan'
import { useCallback, useEffect, useState } from 'react'
import { Button } from '../../ds'
import { HomeConfirmDialog } from '../../home/actions/HomeConfirmDialog'
import type { HomeHost } from '../../home/homeHost'
import { useMobileLocale } from '../../i18n'
import { formatBytes } from '../../settings/sections/homeSettingsModel'

function parseUsage(raw: unknown): ScanDraftStorageUsage | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const draftCount = record.draftCount
  const totalBytes = record.totalBytes
  if (
    typeof draftCount !== 'number' ||
    !Number.isFinite(draftCount) ||
    typeof totalBytes !== 'number' ||
    !Number.isFinite(totalBytes)
  ) {
    return null
  }
  return { draftCount, totalBytes }
}

export interface ScanStorageRowProps {
  readonly host: HomeHost
  readonly platform?: AppPlatform
  /** Reports current scan draft bytes to the parent storage summary. */
  readonly onBytes?: (bytes: number) => void
}

export function ScanStorageRow({ host, platform, onBytes }: ScanStorageRowProps) {
  const { t, lang } = useMobileLocale()
  const client = host.client
  const [usage, setUsage] = useState<ScanDraftStorageUsage | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    try {
      const next = parseUsage(await getScanDraftStorageUsage(client))
      setUsage(next)
      onBytes?.(next?.totalBytes ?? 0)
    } catch {
      setUsage(null)
      onBytes?.(0)
    }
  }, [client, onBytes])

  useEffect(() => {
    void reload()
  }, [reload])

  const cancel = useCallback(() => setConfirming(false), [])

  const confirmDeleteAll = async () => {
    if (busy) return
    setBusy(true)
    try {
      const res = await deleteAllScanDrafts(client)
      setConfirming(false)
      const freed = typeof res?.freedBytes === 'number' ? res.freedBytes : 0
      const deleted = typeof res?.deletedCount === 'number' ? res.deletedCount : 0
      const skipped = typeof res?.skippedCount === 'number' ? res.skippedCount : 0
      if (skipped > 0 && deleted === 0) {
        host.showToast({
          message: t('scanStorageDeleteAllBusy', { remaining: skipped }),
          tone: 'error',
        })
      } else if (skipped > 0) {
        host.showToast({
          message: t('scanStorageDeleteAllPartial', {
            size: formatBytes(freed, lang),
            remaining: skipped,
          }),
          tone: 'info',
        })
      } else {
        host.showToast(t('homeSetStorageCleared', { size: formatBytes(freed, lang) }))
      }
      await reload()
    } catch (err) {
      setConfirming(false)
      const msgKey = isScanDraftInUseError(err) ? 'scanHomeDraftDeleteBusy' : 'homeSetFailed'
      host.showToast({ message: t(msgKey), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const hasDrafts = usage !== null && (usage.draftCount > 0 || usage.totalBytes > 0)
  const sizeText = usage ? formatBytes(usage.totalBytes, lang) : ''
  const hint =
    usage === null
      ? null
      : !hasDrafts
        ? t('homeSetStorageEmpty')
        : t('scanStorageSummary', { count: usage.draftCount, size: sizeText })

  return (
    <>
      <div className="mobile-set-row" data-testid="scan-storage-row">
        <span className="ds-row-text">
          <span className="mobile-set-label">{t('scanStorageTitle')}</span>
          {hint !== null && (
            <span className="ds-row-hint" data-testid="scan-storage-hint">
              {hint}
            </span>
          )}
        </span>
        {hasDrafts && (
          <Button
            variant="danger"
            aria-label={t('scanStorageDeleteAllAria')}
            onClick={() => setConfirming(true)}
            disabled={busy}
            data-testid="scan-storage-delete-all"
          >
            {t('scanStorageDeleteAll')}
          </Button>
        )}
      </div>
      <HomeConfirmDialog
        open={confirming}
        title={t('scanStorageDeleteAllTitle')}
        message={t('scanStorageDeleteAllBody', {
          count: usage?.draftCount ?? 0,
          size: sizeText,
        })}
        confirmLabel={t('scanStorageDeleteAll')}
        cancelLabel={t('cancel')}
        danger
        platform={platform ?? 'other'}
        onConfirm={() => void confirmDeleteAll()}
        onCancel={cancel}
        testId="scan-storage-delete-all-confirm"
      />
    </>
  )
}
