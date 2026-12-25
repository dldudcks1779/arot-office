// Where each settings page sits: the first page lists them, a page inside goes back to its parent.

export type SettingsPageId =
  'root' | 'ai' | 'solar' | 'kinds' | 'folders' | 'storage' | 'backups' | 'guide' | 'about'

const PARENTS: Readonly<Partial<Record<SettingsPageId, SettingsPageId>>> = {
  solar: 'ai',
  backups: 'storage',
}

/** The page [‹] and Back show from `page`. */
export function parentPage(page: SettingsPageId): SettingsPageId {
  return PARENTS[page] ?? 'root'
}

/** The row of the first page that stands for `page` (marked while both columns show). */
export function rootRowOf(page: SettingsPageId): SettingsPageId {
  const parent = parentPage(page)
  return parent === 'root' ? page : parent
}

export interface SettingsPageState {
  readonly aiEnabled: boolean
  /** Solar Free is on: its page exists only then. */
  readonly freeSolarOn: boolean
  /** The bridge is there: without it the document folders have nothing to list. */
  readonly hasClient: boolean
}

/** `page`, or the nearest one that exists now (AI turned off, Solar Free turned off). */
export function availablePage(page: SettingsPageId, state: SettingsPageState): SettingsPageId {
  if (page === 'solar' && !state.freeSolarOn) return availablePage('ai', state)
  if ((page === 'ai' || page === 'solar') && !state.aiEnabled) return 'root'
  if (page === 'folders' && !state.hasClient) return 'root'
  return page
}
