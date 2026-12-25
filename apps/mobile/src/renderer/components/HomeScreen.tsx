import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
  type UIEvent,
} from 'react'
import {
  linkFolder,
  openFavorite,
  type AppPlatform,
  type FavoriteEntry,
} from '@genoffice/mobile-bridge/home'
import {
  isMobileCommandError,
  type MobileDocFormat,
  type RecentDocEntry,
  type RecoveryEntry,
} from '@genoffice/mobile-bridge/transport'
import { Button, EmptyState, IconButton, iconPx } from '../ds'
import { HomeVoiceNotes } from '../editors/voice/home/HomeVoiceNotes'
import { EDITOR_KINDS } from '../editors/registry'
import {
  favoriteFileItem,
  HomeFileRow,
  HomeSelectionBar,
  HomeSelectionHeader,
  homeActErrorKeyOf,
  recentFileItem,
  useHomeFileActions,
  useHomeSelection,
  type HomeFileItem,
  type UseHomeFileActionsOptions,
} from '../home/actions'
import {
  chipListsFavorites,
  filterFavorites,
  filterRecent,
  getLastHomeTab,
  homeCardList,
  homeChips,
  rememberHomeTab,
  sortFavoriteEntries,
  sortRecentEntries,
  useHomeListPrefs,
  type HomeContentTabId,
} from '../home/frame/frameModel'
import { HomeConfirmDialog } from '../home/actions'
import { platformOf } from '../home/folders/folderModel'
import { chipLabel, HomeChips } from '../home/frame/HomeChips'
import { HomeCreateSheet, HomeFab } from '../home/frame/HomeCreateSheet'
import { HomeEmpty } from '../home/frame/HomeEmpty'
import { HomeListToolbar } from '../home/frame/HomeListToolbar'
import { HomeTabBar } from '../home/frame/HomeTabBar'
import { HomeToolFlowLayer } from '../home/frame/HomeToolFlowLayer'
import { useHomeListData } from '../home/frame/useHomeListData'
import '../home/frame/homeFrame.css'
import type { HomeHost } from '../home/homeHost'
import { bumpFoldersRevision, useActiveFolderPath } from '../home/homeRuntime'
import { HOME_TABS, visibleHomeTabs, type HomeTabId } from '../home/homeTabs'
import { usePdfToolsLink, type PdfToolStart } from '../home/pdfToolsLink'
import { ensureLoaded, PDF_TOOLS_ID, useHomePrefs } from '../home/prefsStore'
import { useMobileLocale } from '../i18n'
import { useBackLayer } from '../shell/backStack'
import { useViewportLayout } from '../shell/useViewportLayout'
import { ScanFlow } from '../tools/scan'
import { DocSearchScreen, IconDocSearch, openDocSearch, useDocSearchOpen } from '../search'
import { HomeActGroupIcon, HomeActStarIcon } from './icons/home'
import { DocTypeIcon, IconSettings, IeumAppIcon } from './MobileIcons'

const NO_ITEMS: readonly HomeFileItem[] = []

/** The settings drawn inside the home. App owns `open`, so a document can come back to them. */
export interface HomeSettingsTab {
  readonly open: boolean
  readonly onOpen: () => void
  readonly onClose: () => void
  /**
   * Draws the settings with their own header and `<main>`. `goToRecent` shows the recent tab (the
   * welcome guide appears over it).
   */
  readonly render: (goToRecent: () => void) => ReactNode
}

export interface HomeScreenProps {
  readonly recentDocs: readonly RecentDocEntry[]
  readonly recoveryEntries: readonly RecoveryEntry[]
  readonly interruptedSafWrite?: boolean
  readonly permissionDeniedRecentId: string | null
  readonly defaultHwpFormat: 'hwp' | 'hwpx'
  /** Creates an untitled document of a card's format (the HWP card follows `defaultHwpFormat`). */
  readonly onCreateNew: (format: MobileDocFormat) => void
  readonly onOpenFile: () => void
  readonly onOpenRecent: (entry: RecentDocEntry) => void
  readonly onRemoveRecent: (id: string) => void
  readonly onRestoreRecovery: (entry: RecoveryEntry) => void
  readonly onDiscardRecovery: (docKey: string) => void
  /** Opens the settings as a Back screen: the home without tabs has a settings button. */
  readonly onOpenSettings: () => void
  /** Without it the [Settings] tab opens the Back screen through `host`. */
  readonly settingsTab?: HomeSettingsTab
  /**
   * What the tabs, lists and sheets ask of the app. Without it the home draws only the recent tab
   * (cards, recent list, create sheet) and leaves out what needs the bridge.
   */
  readonly host?: HomeHost
}

/**
 * The home (spec 3.1-3.3): [Recent] [Folders] [Tools] [Settings] as bottom tabs on compact windows
 * and as a left rail from medium up, the [+] create sheet, and T3's tools screen above it all.
 */
export function HomeScreen({
  recentDocs,
  recoveryEntries,
  interruptedSafWrite,
  permissionDeniedRecentId,
  defaultHwpFormat,
  onCreateNew,
  onOpenFile,
  onOpenRecent,
  onRemoveRecent,
  onRestoreRecovery,
  onDiscardRecovery,
  onOpenSettings,
  settingsTab,
  host,
}: HomeScreenProps) {
  const { t } = useMobileLocale()
  const { windowClass } = useViewportLayout()
  const { prefs, isEditorOn } = useHomePrefs()
  const link = usePdfToolsLink()
  const client = host?.client ?? null

  useEffect(() => {
    void ensureLoaded(client)
  }, [client])

  const recent = useMemo(() => (Array.isArray(recentDocs) ? recentDocs : []), [recentDocs])
  const { data, reload } = useHomeListData(client, recent)

  // ── Tabs ──
  const tabs = host ? visibleHomeTabs(isEditorOn) : []
  // [Discard] stands next to [Restore] and cannot be undone: it asks first
  const [discarding, setDiscarding] = useState<{
    readonly docKey: string
    readonly title: string
    readonly platform: AppPlatform
  } | null>(null)
  const askDiscard = async (entry: { readonly docKey: string; readonly title: string }) => {
    setDiscarding({
      docKey: entry.docKey,
      title: entry.title,
      platform: await platformOf(client),
    })
  }
  const [tabState, setTabState] = useState<HomeContentTabId>(() =>
    host ? getLastHomeTab() : 'recent',
  )
  const settingsOpen = tabs.length > 0 && settingsTab?.open === true
  const contentTab = tabs.some((def) => def.id === tabState) ? tabState : 'recent'
  const tab: HomeTabId = settingsOpen ? 'settings' : contentTab
  const rail = tabs.length > 0 && windowClass !== 'compact'

  // ── Cards, sheet, tools ──
  const cards = homeCardList(EDITOR_KINDS, prefs, isEditorOn)
  const pdfToolsReady = host !== undefined && link !== null && isEditorOn(PDF_TOOLS_ID)
  const [createOpen, setCreateOpen] = useState(false)
  const [recording, setRecording] = useState(false)
  const [flowStart, setFlowStart] = useState<PdfToolStart | null>(null)
  const [scanOpen, setScanOpen] = useState(false)
  const searchOpen = useDocSearchOpen()
  // A full screen over the home hides it from the eye only: screen readers would still find [+]
  // here, and a tap at its place lands on what is drawn there, such as a search result.
  const covered =
    host !== undefined && (searchOpen || scanOpen || (flowStart !== null && link !== null))
  const [scrolled, setScrolled] = useState(false)
  const activeFolderPath = useActiveFolderPath()
  const listPrefs = useHomeListPrefs()

  useEffect(() => {
    setScrolled(false)
  }, [tab])

  const handleBodyScroll = useCallback((event: UIEvent<HTMLElement>) => {
    const next = event.currentTarget.scrollTop > 8
    setScrolled((prev) => (prev === next ? prev : next))
  }, [])

  // ── Chips and lists ──
  const chips = useMemo(
    () => homeChips(recent, data.groups, EDITOR_KINDS, client !== null),
    [recent, data.groups, client],
  )
  const [chipId, setChipId] = useState('all')
  const chip = chips.find((item) => item.id === chipId) ?? chips[0]
  const showFavorites = chipListsFavorites(chip)

  const favoriteByDocKey = useMemo(
    () => new Map(data.favorites.map((entry) => [entry.docKey, entry])),
    [data.favorites],
  )
  const shownRecent = useMemo(
    () => sortRecentEntries(filterRecent(recent, chip), listPrefs.sortField, listPrefs.sortDir),
    [recent, chip, listPrefs.sortField, listPrefs.sortDir],
  )
  const recentItems = useMemo(
    () =>
      shownRecent.map((entry) => {
        const favorite = favoriteByDocKey.get(entry.docKey)
        const received = data.receivedIds.has(entry.id)
        return recentFileItem(entry, {
          favorite: favorite !== undefined,
          groupId: favorite?.groupId ?? null,
          location: received ? t('homeRecentReceived') : data.recentLocation.get(entry.id),
          received,
        })
      }),
    [shownRecent, favoriteByDocKey, data.recentLocation, data.receivedIds, t],
  )
  const shownFavorites = useMemo(
    () =>
      sortFavoriteEntries(
        filterFavorites(data.favorites, chip),
        listPrefs.sortField,
        listPrefs.sortDir,
      ),
    [data.favorites, chip, listPrefs.sortField, listPrefs.sortDir],
  )
  const favoriteItems = useMemo(
    () =>
      shownFavorites.map((entry) =>
        favoriteFileItem(entry, {
          location: entry.folderId ? data.folderNames.get(entry.folderId) : undefined,
        }),
      ),
    [shownFavorites, data.folderNames],
  )
  const items = showFavorites ? favoriteItems : recentItems
  const selection = useHomeSelection(tab === 'recent' ? items : NO_ITEMS)

  const refreshLists = useCallback(() => {
    void reload()
    void host?.refreshHome()
  }, [host, reload])

  const actionOptions: Omit<UseHomeFileActionsOptions, 'listKind'> = {
    host,
    onChanged: refreshLists,
    onOpenPdfTool: setFlowStart,
    onStartSelect: (item) => selection.start(item.key),
    onOpenFile: (item) => openItem(items.findIndex(({ key }) => key === item.key)),
    onSelectionDone: selection.clear,
  }
  const recentActions = useHomeFileActions({ ...actionOptions, listKind: 'recent' })
  const favoriteActions = useHomeFileActions({ ...actionOptions, listKind: 'favorites' })
  const actions = showFavorites ? favoriteActions : recentActions

  const toastError = (err: unknown, lostKey?: 'homeListFavoriteLost') => {
    if (!host) return
    if (isMobileCommandError(err)) {
      if (err.code === 'USER_CANCELLED') return
      if (
        lostKey &&
        (err.code === 'PERMISSION_DENIED' || err.messageKey === 'mobile.home.notFound')
      ) {
        host.showToast({ message: t(lostKey), tone: 'error' })
        return
      }
    }
    const key = homeActErrorKeyOf(err)
    if (key) host.showToast({ message: t(key), tone: 'error' })
  }

  const openFavoriteEntry = async (entry: FavoriteEntry) => {
    const inRecent = recent.find((doc) => doc.docKey === entry.docKey)
    if (inRecent) {
      onOpenRecent(inRecent)
      return
    }
    if (!host) return
    try {
      const session = await openFavorite(host.client, entry.docKey)
      await host.openSession(session)
    } catch (err) {
      toastError(err, 'homeListFavoriteLost')
    }
  }

  const addLinkedFolder = async () => {
    if (!client) return
    try {
      await linkFolder(client)
      bumpFoldersRevision()
      refreshLists()
    } catch (err) {
      toastError(err)
    }
  }

  const selectTab = (id: HomeTabId) => {
    if (id === 'settings') {
      selection.clear()
      if (!settingsTab) host?.openSettings()
      else if (!settingsOpen) settingsTab.onOpen()
      return
    }
    selection.clear()
    rememberHomeTab(id)
    setTabState(id)
    settingsTab?.onClose()
  }

  // Back from [Settings] shows the tab that was there before it; sheets over it close first.
  useBackLayer(settingsOpen, () => settingsTab?.onClose())

  const selectChip = (id: string) => {
    selection.clear()
    setChipId(id)
  }

  /** Rows follow the shown entries one to one, so a row's index finds its entry. */
  const openItem = (index: number) => {
    if (showFavorites) {
      const entry = shownFavorites[index]
      if (entry) void openFavoriteEntry(entry)
      return
    }
    const entry = shownRecent[index]
    if (entry) onOpenRecent(entry)
  }

  const listTitle = showFavorites ? chipLabel(chip, t) : t('recentDocs')
  const listCount = showFavorites ? shownFavorites.length : recent.length

  const recentBody = (
    <main key="recent" className="mobile-page-body home-frame-body" onScroll={handleBodyScroll}>
      {host && <HomeVoiceNotes host={host} onLive={setRecording} />}
      {!recording && interruptedSafWrite && (
        <p
          className="mobile-card mobile-recovery-banner"
          role="status"
          data-testid="home-saf-recovery"
        >
          {t('homeInterruptedSafWrite')}
        </p>
      )}
      {!recording && recoveryEntries.length > 0 && (
        <section
          className="mobile-card mobile-recovery-banner"
          aria-label={t('recoveryBannerTitle')}
          data-testid="home-recovery-banner"
        >
          <h2 className="mobile-section-title">{t('recoveryBannerTitle')}</h2>
          <ul className="mobile-list">
            {recoveryEntries.map((entry) => (
              <li key={entry.docKey} className="mobile-list-item-col">
                <div className="mobile-list-row">
                  <div className="mobile-list-meta">
                    <DocTypeIcon format={entry.format} size={iconPx('l')} />
                    <span className="mobile-list-name">{entry.title}</span>
                    <span className="mobile-badge">{entry.format.toUpperCase()}</span>
                  </div>
                </div>
                <div className="mobile-row-actions">
                  <Button variant="primary" onClick={() => onRestoreRecovery(entry)}>
                    {t('recoveryRestore')}
                  </Button>
                  <Button variant="ghost" onClick={() => void askDiscard(entry)}>
                    {t('recoveryDiscard')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mobile-section" aria-label={listTitle}>
        <div className="mobile-section-bar">
          <div className="mobile-section-heading-wrap">
            <h2 className="mobile-section-heading">{listTitle}</h2>
            {listCount > 0 && <span className="mobile-section-count">{listCount}</span>}
          </div>
        </div>
        {chips.length > 1 && <HomeChips chips={chips} current={chip.id} onSelect={selectChip} />}
        {items.length > 0 && !selection.selecting && <HomeListToolbar />}

        {!showFavorites && recent.length === 0 ? (
          <HomeEmpty onOpenFile={onOpenFile} onCreate={() => setCreateOpen(true)} />
        ) : items.length === 0 ? (
          <EmptyState
            testId="home-list-empty"
            icon={
              chip.kind === 'group' ? (
                <HomeActGroupIcon size={iconPx('xl')} />
              ) : (
                <HomeActStarIcon size={iconPx('xl')} />
              )
            }
            title={chip.kind === 'group' ? t('homeListGroupEmpty') : t('homeListFavoritesEmpty')}
            body={chip.kind === 'group' ? undefined : t('homeListFavoritesEmptyHow')}
          />
        ) : (
          <ul
            className="mobile-doc-list"
            data-view={listPrefs.viewMode}
            data-testid={showFavorites ? 'home-favorites-list' : 'home-recent-list'}
          >
            {items.map((item, index) => {
              const entry = showFavorites ? undefined : shownRecent[index]
              const expired = entry !== undefined && permissionDeniedRecentId === entry.id
              return (
                <HomeFileRow
                  key={item.key}
                  item={item}
                  client={client}
                  selecting={selection.selecting}
                  selected={selection.isSelected(item.key)}
                  onOpen={() => openItem(index)}
                  onToggleSelect={() => selection.toggle(item.key)}
                  onStartSelect={() => selection.start(item.key)}
                  onOpenMenu={() => actions.openRowMenu(item)}
                  footer={
                    expired && entry ? (
                      <div
                        className="mobile-inline-alert mobile-doc-inline-alert"
                        role="alert"
                        data-testid={`recent-expired-${entry.id}`}
                      >
                        <p className="mobile-alert-text">{t('recentPermissionExpired')}</p>
                        <div className="mobile-row-actions">
                          <Button onClick={onOpenFile}>{t('repickFile')}</Button>
                          <Button variant="ghost" onClick={() => onRemoveRecent(entry.id)}>
                            {t('removeFromRecent')}
                          </Button>
                        </div>
                      </div>
                    ) : undefined
                  }
                />
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )

  const TabContent = tab === 'recent' ? null : HOME_TABS.find((def) => def.id === tab)?.Component
  const selecting = tab === 'recent' && selection.selecting
  // One way in per task (apps/mobile/DESIGN.md): new documents, Open file and Scan sit behind [+];
  // the empty recent tab already shows [Open file] and [Create new], so it has no [+].
  const recentEmpty = tab === 'recent' && !showFavorites && recent.length === 0
  const showFab = (tab === 'recent' || tab === 'folders') && !selecting && !recentEmpty

  const tabBar =
    tabs.length > 0 ? (
      <HomeTabBar
        tabs={tabs}
        current={tab}
        variant={rail ? 'rail' : 'bottom'}
        covered={covered}
        onSelect={selectTab}
      />
    ) : null

  return (
    <div
      className="mobile-page home-frame"
      data-testid="mobile-home-screen"
      data-layout={rail ? 'rail' : 'bottom'}
    >
      {rail && tabBar}
      <div className="home-frame-main" inert={covered || undefined}>
        {settingsOpen ? null : selecting ? (
          <HomeSelectionHeader count={selection.selectedKeys.length} onClose={selection.clear} />
        ) : (
          <header
            className="mobile-appbar home-frame-header"
            data-testid="home-header"
            data-scrolled={scrolled ? 'true' : undefined}
          >
            <div className="mobile-brand-wrap">
              <IeumAppIcon size={iconPx('xl')} />
              <h1 className="mobile-appbar-title">{t('appTitle')}</h1>
            </div>
            {host && (
              <IconButton
                label={t('docSearchOpenBtn')}
                icon={<IconDocSearch size={iconPx('m')} />}
                onClick={() => openDocSearch({ kind: 'allFolders' })}
                data-testid="home-search-btn"
              />
            )}
            {tabs.length === 0 && (
              <IconButton
                label={t('settings')}
                icon={<IconSettings size={iconPx('m')} />}
                onClick={onOpenSettings}
                data-testid="home-settings-btn"
              />
            )}
          </header>
        )}

        {settingsOpen && settingsTab ? (
          <Fragment key="settings">{settingsTab.render(() => selectTab('recent'))}</Fragment>
        ) : TabContent && host ? (
          <main
            key={tab}
            className="home-frame-panel"
            data-testid={`home-panel-${tab}`}
            onScroll={handleBodyScroll}
          >
            <TabContent host={host} />
          </main>
        ) : (
          recentBody
        )}

        {showFab && <HomeFab onPress={() => setCreateOpen(true)} />}

        {selecting ? (
          <HomeSelectionBar
            listKind={showFavorites ? 'favorites' : 'recent'}
            items={selection.selectedItems}
            onAction={(action) => actions.runBulk(action, selection.selectedItems)}
          />
        ) : (
          !rail && tabBar
        )}
      </div>

      {recentActions.element}
      {favoriteActions.element}

      <HomeConfirmDialog
        open={discarding !== null}
        title={t('recoveryDiscardAsk')}
        message={t('recoveryDiscardBody', { name: discarding?.title ?? '' })}
        confirmLabel={t('recoveryDiscard')}
        danger
        platform={discarding?.platform ?? 'other'}
        onConfirm={() => {
          if (discarding) onDiscardRecovery(discarding.docKey)
          setDiscarding(null)
        }}
        onCancel={() => setDiscarding(null)}
        testId="home-recovery-discard"
      />

      <HomeCreateSheet
        open={createOpen}
        cards={cards}
        hwpFormat={defaultHwpFormat}
        pdfToolsReady={pdfToolsReady}
        locationLabel={tab === 'folders' ? activeFolderPath : null}
        onClose={() => setCreateOpen(false)}
        onCreate={onCreateNew}
        onOpenFile={onOpenFile}
        onOpenPdfTools={() => setFlowStart({ kind: 'menu' })}
        onOpenScan={pdfToolsReady ? () => setScanOpen(true) : undefined}
        onAddFolder={client ? () => void addLinkedFolder() : undefined}
      />

      {flowStart && link && host && (
        <HomeToolFlowLayer
          link={link}
          host={host}
          start={flowStart}
          onClose={() => setFlowStart(null)}
        />
      )}

      {scanOpen && host && <ScanFlow host={host} onClose={() => setScanOpen(false)} />}

      {host && <DocSearchScreen host={host} />}
    </div>
  )
}
