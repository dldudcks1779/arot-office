// Arot Office imports HWP and always writes editable Hangul documents as HWPX.
import type { SettingsPathProvider } from '@genoffice/electron-utils'
export { HWP_DEFAULT_FORMAT_KEY, type SettingsPathProvider } from '@genoffice/electron-utils'

export function normalizeHwpDefaultFormat(_value: unknown): 'hwpx' {
  return 'hwpx'
}

export function readHwpDefaultFormat(_app: SettingsPathProvider): 'hwpx' {
  return 'hwpx'
}
