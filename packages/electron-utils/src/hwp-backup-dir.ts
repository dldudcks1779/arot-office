import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { SettingsPathProvider } from './hwp-default-format'

/**
 * Optional custom directory where HWP/HWPX first-overwrite `.bak` copies are
 * stored (Settings › General), kept in userData/app-settings.json.
 * When absent or invalid, backups are written beside the original document.
 */
export const HWP_BACKUP_DIR_KEY = 'hwpBackupDir'

/**
 * Accept only a non-empty absolute directory path; anything else means the
 * default ("same folder as the original document").
 */
export function normalizeHwpBackupDir(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || !isAbsolute(trimmed)) return null
  return trimmed
}

/** The configured HWP backup directory from userData/app-settings.json, or null for default. */
export function readHwpBackupDir(app: SettingsPathProvider): string | null {
  try {
    const path = join(app.getPath('userData'), 'app-settings.json')
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    return normalizeHwpBackupDir((raw as Record<string, unknown>)[HWP_BACKUP_DIR_KEY])
  } catch {
    return null
  }
}

/**
 * True only when `dir` already exists, is a directory, and passes a write-access check.
 * Does not create missing directories so a deleted folder or unmounted drive fails fast
 * rather than recreating an unexpected path.
 */
export function isExistingWritableBackupDir(dir: string): boolean {
  try {
    if (!statSync(dir).isDirectory()) return false
    accessSync(dir, constants.W_OK)
    return true
  } catch {
    return false
  }
}
