import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type UIEvent,
} from 'react'
import type {
  HwpBackupEntry,
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileAppPrefsPatch,
  MobileChatGptStatus,
  MobileRestoreTarget,
} from '@genoffice/mobile-bridge/transport'
import { FREE_SOLAR_NAME } from '@genoffice/ai-provider/browser'
import { FreeSolarDetail, useFreeSolarStatus } from '../ai/FreeSolarParts'
import type { MobileAiSettingsSlot } from '../ai/settingsSlot'
import { useMobileLocale, type MobileStringKey } from '../i18n'
import { useBackLayer } from '../shell/backStack'
import { useViewportLayout } from '../shell/useViewportLayout'
import { IconBack } from '../components/MobileIcons'
import { Button, IconButton, iconPx } from '../ds'
import { useHomeRuntime } from '../home/homeRuntime'
import { AiSection } from './sections/AiSection'
import { BackupsSection } from './sections/BackupsSection'
import { FoldersSection } from './sections/FoldersSection'
import { AboutSection, GuideSection } from './sections/HelpSection'
import { KindsSection } from './sections/KindsSection'
import { RootSection } from './sections/RootSection'
import { StorageSection } from './sections/StorageSection'
import { useAppInfo } from './sections/settingsHooks'
import { availablePage, parentPage, rootRowOf, type SettingsPageId } from './settingsPages'

const PAGE_TITLES: Readonly<Record<Exclude<SettingsPageId, 'solar'>, MobileStringKey>> = {
  root: 'settingsTitle',
  ai: 'settingsAiSection',
  kinds: 'homeSetKindsTitle',
  folders: 'homeSetFoldersTitle',
  storage: 'homeSetStoragePage',
  backups: 'homeSetStorageBackups',
  guide: 'homeSetGuideTitle',
  about: 'homeSetAboutTitle',
}

export interface SettingsContentProps {
  readonly prefs: MobileAppPrefs
  readonly aiSettings: MobileAiSettingsSnapshot
  readonly chatgptStatus: MobileChatGptStatus
  readonly backups: readonly HwpBackupEntry[]
  readonly onUpdatePrefs: (patch: MobileAppPrefsPatch) => void
  readonly onSelectProvider: (provider: string) => void
  readonly onValidateAndSaveKey: (params: {
    readonly provider: string
    readonly apiKey: string
    readonly freeOnly?: boolean
  }) => Promise<void>
  readonly onRemoveKey: (provider: string) => Promise<void>
  readonly onChatgptSignIn: (reconsent?: boolean) => Promise<void>
  readonly onChatgptSignOut: () => Promise<void>
  readonly onRestoreBackup: (backupId: string, target: MobileRestoreTarget) => Promise<void>
  readonly onDeleteBackup: (backupId: string) => Promise<void>
  readonly aiSlot?: MobileAiSettingsSlot
  /** Leaves the settings so the welcome guide can show. */
  readonly onReplayGuide: () => void
  /** The page shown first; leaving it leaves the settings (opened from the AI panel, a menu). */
  readonly initialPage?: SettingsPageId
  /** Leaves the settings: the Back screen has [‹] on its first page, the home's tab has none. */
  readonly onBack?: () => void
}

/**
 * The settings, headers included: a short first page whose rows say how things stand now, and one
 * page for each thing with more to set. Every page stays mounted, so a key being typed or an open
 * provider survives going back. From 840px up the first page and the open one stand side by side.
 */
export function SettingsContent({
  prefs,
  aiSettings,
  chatgptStatus,
  backups,
  onUpdatePrefs,
  onSelectProvider,
  onValidateAndSaveKey,
  onRemoveKey,
  onChatgptSignIn,
  onChatgptSignOut,
  onRestoreBackup,
  onDeleteBackup,
  aiSlot,
  onReplayGuide,
  initialPage = 'root',
  onBack,
}: SettingsContentProps) {
  const { t } = useMobileLocale()
  const { windowClass } = useViewportLayout()
  const split = windowClass === 'expanded' || windowClass === 'large'
  // Sections that need a client are drawn only when the app layer put a runtime host in.
  const runtime = useHomeRuntime()
  const info = useAppInfo(runtime?.client ?? null)
  const freeSolar = useFreeSolarStatus(false)

  const [asked, setAsked] = useState<SettingsPageId>(initialPage)
  const state = {
    aiEnabled: prefs.aiEnabled,
    freeSolarOn: freeSolar.on,
    hasClient: runtime !== null,
  }
  const page = availablePage(asked, state)
  // side by side, the second column is never empty
  const inner = page === 'root' && split ? (prefs.aiEnabled ? 'ai' : 'kinds') : page
  const open = useCallback((next: SettingsPageId) => setAsked(next), [])
  const up = () => setAsked(parentPage(inner))
  // one step in from the first page, or two while both columns show
  const nested = split ? parentPage(inner) !== 'root' : inner !== 'root'
  const entry = !split && inner === initialPage
  useBackLayer(nested && !entry, up)

  const [ordering, setOrdering] = useState(false)
  useEffect(() => {
    if (inner !== 'kinds') setOrdering(false)
  }, [inner])

  const [storageBytes, setStorageBytes] = useState<number | null>(null)
  const [aiResultBytes, setAiResultBytes] = useState<number | null>(null)
  const [folderCount, setFolderCount] = useState<number | null>(null)
  const usedBytes = storageBytes === null ? null : storageBytes + (aiResultBytes ?? 0)

  // ── Where the reader stands after a page change ──
  const rootRef = useRef<HTMLDivElement | null>(null)
  const innerRef = useRef<HTMLDivElement | null>(null)
  const shownRef = useRef(inner)
  useLayoutEffect(() => {
    const before = shownRef.current
    if (before === inner) return
    shownRef.current = inner
    const body = innerRef.current?.querySelector('.mobile-settings-body')
    if (body) body.scrollTop = 0
    if (split) return
    // back on the list: the row that was opened; inside: the page's title
    const target =
      inner === 'root'
        ? rootRef.current?.querySelector<HTMLElement>(
            `[data-testid="settings-open-${rootRowOf(before)}"]`,
          )
        : innerRef.current?.querySelector<HTMLElement>('.mobile-appbar-title')
    target?.focus({ preventScroll: true })
  }, [inner, split])

  const title = inner === 'solar' ? FREE_SOLAR_NAME : t(PAGE_TITLES[inner])
  const backOf = !nested ? undefined : entry ? onBack : up

  const panel = (id: SettingsPageId, children: ReactNode) => (
    <div className="m-set-page" data-page-id={id} hidden={inner !== id}>
      {children}
    </div>
  )

  return (
    <main
      className="m-set"
      data-testid="mobile-settings-screen"
      data-split={split || undefined}
      aria-label={t('settingsTitle')}
    >
      <div
        ref={rootRef}
        className="m-set-column m-set-root"
        hidden={!split && inner !== 'root'}
        data-testid="settings-root"
      >
        <SettingsBar title={t('settingsTitle')} large onBack={onBack}>
          <RootSection
            prefs={prefs}
            aiSettings={aiSettings}
            chatgptStatus={chatgptStatus}
            freeSolar={freeSolar}
            hasClient={runtime !== null}
            folderCount={folderCount}
            usedBytes={usedBytes}
            version={info?.version ?? null}
            current={split ? rootRowOf(inner) : null}
            onUpdatePrefs={onUpdatePrefs}
            onOpen={open}
          />
        </SettingsBar>
      </div>

      <div
        ref={innerRef}
        className="m-set-column m-set-inner"
        hidden={inner === 'root'}
        data-testid="settings-inner"
      >
        <SettingsBar
          title={title}
          second={split}
          onBack={backOf}
          action={
            inner === 'kinds' ? (
              <Button
                variant="ghost"
                className="m-set-bar-action"
                onClick={() => setOrdering((on) => !on)}
                data-testid="settings-kinds-order"
              >
                {ordering ? t('switchToView') : t('homeSetKindsReorder')}
              </Button>
            ) : undefined
          }
        >
          {panel(
            'ai',
            <AiSection
              prefs={prefs}
              aiSettings={aiSettings}
              chatgptStatus={chatgptStatus}
              onSelectProvider={onSelectProvider}
              onValidateAndSaveKey={onValidateAndSaveKey}
              onRemoveKey={onRemoveKey}
              onChatgptSignIn={onChatgptSignIn}
              onChatgptSignOut={onChatgptSignOut}
              onOpenFreeSolar={() => open('solar')}
              slot={aiSlot}
            />,
          )}
          {panel(
            'solar',
            prefs.aiEnabled && (
              <FreeSolarDetail
                inUse={aiSettings.selectedProvider === 'upstage-free'}
                onUse={() => onSelectProvider('upstage-free')}
              />
            ),
          )}
          {panel('kinds', <KindsSection ordering={ordering} />)}
          {panel(
            'folders',
            runtime && (
              <FoldersSection host={runtime} platform={info?.platform} onCount={setFolderCount} />
            ),
          )}
          {panel(
            'storage',
            <StorageSection
              aiSlot={aiSlot}
              aiEnabled={prefs.aiEnabled}
              platform={info?.platform}
              backups={backups}
              usedBytes={usedBytes}
              onUsage={setStorageBytes}
              onAiResults={setAiResultBytes}
              onOpenBackups={() => open('backups')}
            />,
          )}
          {panel(
            'backups',
            <BackupsSection
              backups={backups}
              platform={info?.platform}
              onRestoreBackup={onRestoreBackup}
              onDeleteBackup={onDeleteBackup}
            />,
          )}
          {panel('guide', <GuideSection onClose={onReplayGuide} />)}
          {panel('about', <AboutSection />)}
        </SettingsBar>
      </div>
    </main>
  )
}

interface SettingsBarProps {
  readonly title: string
  /** The settings' own title, in the size of the home's title. */
  readonly large?: boolean
  /** The second column's title, under the first one's. */
  readonly second?: boolean
  readonly onBack?: (() => void) | undefined
  readonly action?: ReactNode
  readonly children: ReactNode
}

/** A column of the settings: its bar, and the part below that scrolls. */
function SettingsBar({ title, large, second, onBack, action, children }: SettingsBarProps) {
  const { t } = useMobileLocale()
  const [scrolled, setScrolled] = useState(false)
  const onScroll = useCallback((event: UIEvent<HTMLElement>) => {
    setScrolled(event.currentTarget.scrollTop > 8)
  }, [])
  const Heading = second ? 'h2' : 'h1'
  return (
    <>
      <header
        className="mobile-appbar m-set-bar"
        data-large={large || undefined}
        data-back={onBack ? true : undefined}
        data-scrolled={scrolled || undefined}
      >
        {onBack && (
          <IconButton label={t('back')} icon={<IconBack size={iconPx('m')} />} onClick={onBack} />
        )}
        <Heading className="mobile-appbar-title" tabIndex={-1}>
          {title}
        </Heading>
        {action}
      </header>
      <div className="mobile-settings-body" onScroll={onScroll}>
        {children}
      </div>
    </>
  )
}

export interface SettingsScreenProps extends Omit<
  SettingsContentProps,
  'onReplayGuide' | 'onBack'
> {
  readonly onBack: () => void
}

/** The settings as a Back screen: opened over a document, or from a home without tabs. */
export function SettingsScreen({ onBack, ...content }: SettingsScreenProps) {
  useBackLayer(true, onBack)
  return (
    <div className="mobile-page">
      <SettingsContent {...content} onBack={onBack} onReplayGuide={onBack} />
    </div>
  )
}
