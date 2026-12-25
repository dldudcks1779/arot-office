export interface RecentFileSettings {
  showOnHome: boolean
  record: boolean
}

export const RECENT_FILE_SETTINGS_KEY = 'recentFiles'

export function normalizeRecentFileSettings(value: unknown): RecentFileSettings {
  const stored = value as Partial<RecentFileSettings> | null | undefined
  return { showOnHome: stored?.showOnHome !== false, record: stored?.record !== false }
}
