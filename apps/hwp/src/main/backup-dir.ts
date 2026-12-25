/**
 * Optional custom directory where HWP/HWPX first-overwrite `.bak` copies live
 * (Settings › General). Shared with the shell settings screen via electron-utils.
 */
export {
  HWP_BACKUP_DIR_KEY,
  isExistingWritableBackupDir,
  normalizeHwpBackupDir,
  readHwpBackupDir,
} from '@genoffice/electron-utils'
