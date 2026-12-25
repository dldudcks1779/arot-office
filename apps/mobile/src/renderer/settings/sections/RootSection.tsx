// Owner: track T6 (the settings' first page: what is set once in a while stays one row with how it
// stands now; the AI switch comes first because AI starts off).
import type { ReactNode } from 'react'
import { LANGS, type Lang } from '@genoffice/i18n'
import {
  AI_PROVIDERS,
  FREE_SOLAR_NAME,
  type FreePartnerStatus,
} from '@genoffice/ai-provider/browser'
import { aiSubscriptionText } from '@genoffice/ui'
import type {
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileAppPrefsPatch,
  MobileChatGptStatus,
  MobileTheme,
} from '@genoffice/mobile-bridge/transport'
import {
  SetAboutIcon,
  SetAiIcon,
  SetHelpIcon,
  SetKindsIcon,
  SetLanguageIcon,
  SetLinkIcon,
  SetStorageIcon,
  SetThemeIcon,
} from '../../components/icons/settings'
import {
  IconChevronDown,
  IconChevronRight,
  IconFileText,
  IconFolderOpen,
} from '../../components/MobileIcons'
import { iconPx, ListRow, SettingsGroup } from '../../ds'
import { EDITOR_KINDS } from '../../editors/registry'
import { PDF_TOOLS_ID } from '../../home/prefsStore'
import { useMobileLocale } from '../../i18n'
import type { SettingsPageId } from '../settingsPages'
import { AiEnabledRow } from './AiSection'
import { FeedbackRow } from './HelpSection'
import { formatBytes } from './homeSettingsModel'
import { KeepScreenOnRow } from './KeepScreenOnRow'
import { useSettingsPrefs } from './settingsHooks'

const LANG_NATIVE_LABELS: Record<Lang, string> = {
  ar: 'العربية',
  cs: 'Čeština',
  de: 'Deutsch',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  he: 'עברית',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  ms: 'Bahasa Melayu',
  nl: 'Nederlands',
  pl: 'Polski',
  pt: 'Português',
  ru: 'Русский',
  th: 'ไทย',
  tr: 'Türkçe',
  vi: 'Tiếng Việt',
  zh: '简体中文',
  'zh-TW': '繁體中文',
}

export interface RootSectionProps {
  readonly prefs: MobileAppPrefs
  readonly aiSettings: MobileAiSettingsSnapshot
  readonly chatgptStatus: MobileChatGptStatus
  readonly freeSolar: FreePartnerStatus
  readonly hasClient: boolean
  /** Linked folders; null until they were read. */
  readonly folderCount: number | null
  /** What the app keeps besides the documents; null until it was read. */
  readonly usedBytes: number | null
  readonly version: string | null
  /** The row whose page stands beside this one. */
  readonly current: SettingsPageId | null
  readonly onUpdatePrefs: (patch: MobileAppPrefsPatch) => void
  readonly onOpen: (page: SettingsPageId) => void
}

/** The AI in use by name, or null when requests have nowhere to go yet. */
export function aiInUse(
  settings: MobileAiSettingsSnapshot,
  chatgpt: MobileChatGptStatus,
  freeSolarOn: boolean,
): { readonly id: string; readonly label: string } | null {
  const id = settings.selectedProvider
  if (id === 'upstage-free') return freeSolarOn ? { id, label: FREE_SOLAR_NAME } : null
  if (id === 'chatgpt') return chatgpt.state === 'ready' ? { id, label: 'ChatGPT' } : null
  // the self-hosted server is listed once it has an address, with or without a key
  const saved = settings.configuredProviders[id]
  if (!saved || (id !== 'custom' && !saved.hasKey)) return null
  return { id, label: AI_PROVIDERS.find((provider) => provider.id === id)?.label ?? id }
}

export function RootSection({
  prefs,
  aiSettings,
  chatgptStatus,
  freeSolar,
  hasClient,
  folderCount,
  usedBytes,
  version,
  current,
  onUpdatePrefs,
  onOpen,
}: RootSectionProps) {
  const { t, lang } = useMobileLocale()
  const { isEditorOn } = useSettingsPrefs()

  const aiStatus = (): string | undefined => {
    if (aiSettings.keyStoreUnavailable === true) return undefined
    const used = aiInUse(aiSettings, chatgptStatus, freeSolar.on)
    if (!used) return t('homeSetAiNone')
    if (used.id === 'custom') return t('aiModelCustomServer')
    if (used.id !== 'upstage-free' || !freeSolar.quota) return used.label
    const left = aiSubscriptionText(lang, 'freeSolarQuotaTip', {
      remaining: freeSolar.quota.remaining,
    })
    return `${used.label} · ${left}`
  }

  const kindIds = [...EDITOR_KINDS.map((kind) => kind.id), PDF_TOOLS_ID]
  const kindsOn = kindIds.filter((id) => isEditorOn(id)).length

  const row = (
    page: SettingsPageId,
    icon: ReactNode,
    title: string,
    status?: string | undefined,
  ) => (
    <ListRow
      variant="settings"
      leading={icon}
      title={title}
      subtitle={status}
      trailing={<IconChevronRight size={iconPx('m')} className="mobile-chevron" />}
      current={current === page}
      onPress={() => onOpen(page)}
      testId={`settings-open-${page}`}
    />
  )

  return (
    <>
      <SettingsGroup title={t('homeSetAiGroup')} testId="settings-group-ai">
        <AiEnabledRow
          prefs={prefs}
          onUpdatePrefs={onUpdatePrefs}
          leading={<SetAiIcon size={iconPx('m')} />}
        />
        {prefs.aiEnabled &&
          row('ai', <SetLinkIcon size={iconPx('m')} />, t('settingsAiSection'), aiStatus())}
      </SettingsGroup>

      <SettingsGroup title={t('homeSetScreenGroup')}>
        <SelectRow
          icon={<SetLanguageIcon size={iconPx('m')} />}
          title={t('settingsLanguage')}
          value={prefs.lang}
          options={LANGS.map((code) => [code, LANG_NATIVE_LABELS[code] ?? code])}
          onChange={(value) => onUpdatePrefs({ lang: value as Lang })}
          testId="settings-lang-select"
        />
        <SelectRow
          icon={<SetThemeIcon size={iconPx('m')} />}
          title={t('settingsTheme')}
          value={prefs.theme}
          options={[
            ['system', t('themeSystem')],
            ['light', t('themeLight')],
            ['dark', t('themeDark')],
          ]}
          onChange={(value) => onUpdatePrefs({ theme: value as MobileTheme })}
          testId="settings-theme-select"
        />
        <KeepScreenOnRow />
      </SettingsGroup>

      <SettingsGroup title={t('homeSetDocsGroup')}>
        {row(
          'kinds',
          <SetKindsIcon size={iconPx('m')} />,
          t('homeSetKindsTitle'),
          kindsOn === kindIds.length
            ? t('homeSetKindsAll')
            : t('homeSetKindsSome', { count: kindsOn, total: kindIds.length }),
        )}
        <SelectRow
          icon={<IconFileText size={iconPx('m')} />}
          title={t('settingsHwpFormat')}
          value={prefs.hwpDefaultFormat}
          options={[
            ['hwp', '.hwp'],
            ['hwpx', '.hwpx'],
          ]}
          onChange={(value) => onUpdatePrefs({ hwpDefaultFormat: value as 'hwp' | 'hwpx' })}
          testId="settings-hwp-format-select"
        />
        {hasClient &&
          row(
            'folders',
            <IconFolderOpen size={iconPx('m')} />,
            t('homeSetFoldersTitle'),
            folderCount === null
              ? undefined
              : folderCount === 0
                ? t('homeSetFoldersNone')
                : t('homeSetFoldersCount', { count: folderCount }),
          )}
        {row(
          'storage',
          <SetStorageIcon size={iconPx('m')} />,
          t('homeSetStoragePage'),
          usedBytes === null
            ? undefined
            : t('homeSetStorageUsed', { size: formatBytes(usedBytes, lang) }),
        )}
      </SettingsGroup>

      <SettingsGroup title={t('homeSetHelpGroup')}>
        {row(
          'guide',
          <SetHelpIcon size={iconPx('m')} />,
          t('homeSetGuideTitle'),
          t('homeSetGuideDesc'),
        )}
        <FeedbackRow />
        {row(
          'about',
          <SetAboutIcon size={iconPx('m')} />,
          t('homeSetAboutTitle'),
          version ? t('homeHelpWhatsNewVersion', { version }) : undefined,
        )}
      </SettingsGroup>
    </>
  )
}

interface SelectRowProps {
  readonly icon: ReactNode
  readonly title: string
  readonly value: string
  readonly options: ReadonlyArray<readonly [value: string, label: string]>
  readonly onChange: (value: string) => void
  readonly testId: string
}

/** A row that opens the system's own list: the choice stands under the title, the whole row presses. */
function SelectRow({ icon, title, value, options, onChange, testId }: SelectRowProps) {
  return (
    <label className="mobile-set-row m-set-select">
      <span className="ds-list-row-leading">{icon}</span>
      <span className="ds-row-text">
        <span className="mobile-set-label">{title}</span>
        <span className="ds-row-hint">{options.find(([id]) => id === value)?.[1] ?? value}</span>
      </span>
      <IconChevronDown size={iconPx('m')} className="mobile-chevron" />
      <select
        className="mobile-set-select-native"
        value={value}
        aria-label={title}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
      >
        {options.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}
