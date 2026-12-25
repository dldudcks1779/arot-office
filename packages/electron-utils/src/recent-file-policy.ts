import type { OpenDialogOptions, SaveDialogOptions } from 'electron'

const RECORDING_SOURCE = Symbol.for('genoffice.recentFileRecordingSource')
const processState = globalThis as typeof globalThis & {
  [RECORDING_SOURCE]?: () => boolean
}

export function setRecentFileRecordingSource(source: () => boolean): void {
  processState[RECORDING_SOURCE] = source
}

export function recentFileRecordingEnabled(): boolean {
  return processState[RECORDING_SOURCE]?.() ?? true
}

export function withRecentFileDialogPolicy<T extends OpenDialogOptions | SaveDialogOptions>(
  options: T,
  platform = process.platform,
): T {
  if (
    platform !== 'win32' ||
    recentFileRecordingEnabled() ||
    options.properties?.includes('dontAddToRecent')
  ) {
    return options
  }
  return { ...options, properties: [...(options.properties ?? []), 'dontAddToRecent'] }
}
