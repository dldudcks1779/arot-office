// Owner: track T7 (AI switch, AI connections and AI storage rows).
import { Button, SwitchRow, iconPx } from '../../ds'
import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  AI_PROVIDERS,
  getProviderAdapter,
  SUBSCRIPTION_CHATGPT_USAGE_URL,
} from '@genoffice/ai-provider/browser'
import { aiSubscriptionText } from '@genoffice/ui'
import { openExternalUrl } from '@genoffice/mobile-bridge/home'
import type {
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileAppPrefsPatch,
  MobileChatGptStatus,
} from '@genoffice/mobile-bridge/transport'
import { AiConfirmSheet } from '../../ai/AiConfirmSheet'
import { AiChatsRows } from '../../ai/AiChatsRows'
import { AiResultsRows } from '../../ai/AiResultsRows'
import { AiToolsCard } from '../../ai/AiToolsCard'
import { FreeSolarCard } from '../../ai/FreeSolarParts'
import { OpenRouterFreeSwitch } from '../../ai/OpenRouterFreeSwitch'
import {
  CustomServerRow,
  EMPTY_CUSTOM_DRAFT,
  type CustomServerDraft,
} from '../../ai/CustomServerRow'
import {
  isMobileAiRunning,
  mobileAiQueuedCount,
  mobileAiRunState,
  stopAllMobileAi,
  subscribeMobileAiRunState,
} from '../../ai/runState'
import type { MobileAiSettingsSlot } from '../../ai/settingsSlot'
import { messageKeyOf } from '../../ai/settingsText'
import { useMobileLocale } from '../../i18n'
import { IconChevronDown, IconChevronRight } from '../../components/MobileIcons'
import './AiSection.css'

/**
 * Always shown: OpenRouter and Gemini first (their keys can be had without
 * paying). The others, in PC's order, are folded until the person opens them.
 */
const FIRST_PROVIDERS: readonly string[] = ['openrouter', 'gemini', 'anthropic', 'openai']
const KEY_PROVIDERS = AI_PROVIDERS.filter(
  ({ id }) => id !== 'custom' && getProviderAdapter(id).capabilities.auth === 'api-key',
)
const BYOK_PROVIDERS = [
  ...FIRST_PROVIDERS.flatMap((first) => KEY_PROVIDERS.filter(({ id }) => id === first)),
  ...KEY_PROVIDERS.filter(({ id }) => !FIRST_PROVIDERS.includes(id)),
]

/** Rust's refusal while the device key store cannot be reached (nothing was changed). */
const KEYSTORE_UNAVAILABLE = 'mobile.vault.keystoreUnavailable'

export interface AiEnabledRowProps {
  readonly prefs: MobileAppPrefs
  readonly onUpdatePrefs: (patch: MobileAppPrefsPatch) => void
  readonly leading?: ReactNode
}

/**
 * The AI on/off switch: the first row of the settings, with the one-line hint
 * of design system 6.1 under its label while AI is off. Turning AI on first asks
 * for consent: what is sent and to whom (App Review Guideline 5.1.2(i)); until
 * the user agrees nothing changes. Turning AI off while a
 * run is going or messages wait in the queue asks "stop and turn off?" first;
 * cancelling (or Back) leaves AI on and the work running.
 */
export function AiEnabledRow({ prefs, onUpdatePrefs, leading }: AiEnabledRowProps) {
  const { t } = useMobileLocale()
  const run = useSyncExternalStore(subscribeMobileAiRunState, mobileAiRunState, mobileAiRunState)
  const [askOff, setAskOff] = useState(false)
  const [askOn, setAskOn] = useState(false)

  const onSwitch = (on: boolean) => {
    if (on) {
      setAskOn(true)
      return
    }
    const busy = run.running || run.queued > 0 || isMobileAiRunning() || mobileAiQueuedCount() > 0
    if (busy) {
      setAskOff(true)
      return
    }
    onUpdatePrefs({ aiEnabled: false })
  }

  const stopAndTurnOff = () => {
    setAskOff(false)
    // stop the run and empty the queue, then save off
    stopAllMobileAi()
    onUpdatePrefs({ aiEnabled: false })
  }

  const agreeAndTurnOn = () => {
    setAskOn(false)
    onUpdatePrefs({ aiEnabled: true })
  }

  const keepOn = useCallback(() => setAskOff(false), [])
  const keepOff = useCallback(() => setAskOn(false), [])

  return (
    <>
      <SwitchRow
        leading={leading}
        title={t('settingsAiEnabled')}
        hint={
          prefs.aiEnabled ? undefined : (
            <span data-testid="ai-enabled-hint">{t('aiEnabledHint')}</span>
          )
        }
        checked={prefs.aiEnabled}
        onChange={onSwitch}
        testId="settings-ai-enabled-toggle"
      />
      <AiConfirmSheet
        open={askOn}
        title={t('aiConsentTitle')}
        body={t('aiConsentBody')}
        confirmLabel={t('aiConsentConfirm')}
        cancelLabel={t('cancel')}
        onConfirm={agreeAndTurnOn}
        onCancel={keepOff}
        testId="ai-consent-sheet"
      />
      <AiConfirmSheet
        open={askOff}
        title={t('aiStopOffTitle')}
        body={t('aiStopOffBody')}
        confirmLabel={t('aiStopOffConfirm')}
        cancelLabel={t('cancel')}
        onConfirm={stopAndTurnOff}
        onCancel={keepOn}
        testId="ai-stop-off-sheet"
      />
    </>
  )
}

export interface AiSectionProps {
  readonly prefs: MobileAppPrefs
  readonly aiSettings: MobileAiSettingsSnapshot
  readonly chatgptStatus: MobileChatGptStatus
  readonly onSelectProvider: (provider: string) => void
  readonly onValidateAndSaveKey: (params: {
    readonly provider: string
    readonly apiKey: string
    readonly freeOnly?: boolean
  }) => Promise<void>
  readonly onRemoveKey: (provider: string) => Promise<void>
  readonly onChatgptSignIn: (reconsent?: boolean) => Promise<void>
  readonly onChatgptSignOut: () => Promise<void>
  /** Opens Solar Free's own page (shown as a row once it is on). */
  readonly onOpenFreeSolar: () => void
  readonly slot?: MobileAiSettingsSlot
}

/**
 * The AI connections page. It stays mounted and draws nothing while AI is
 * off, so key drafts and the open provider survive switching AI off and on.
 */
export function AiSection({
  prefs,
  aiSettings,
  chatgptStatus,
  onSelectProvider,
  onValidateAndSaveKey,
  onRemoveKey,
  onChatgptSignIn,
  onChatgptSignOut,
  onOpenFreeSolar,
  slot: aiSlot,
}: AiSectionProps) {
  const { t, lang } = useMobileLocale()
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({})
  const [customDraft, setCustomDraft] = useState<CustomServerDraft>(EMPTY_CUSTOM_DRAFT)
  const [expandedSlot, setExpandedSlot] = useState<string | null>(null)
  const [busyProvider, setBusyProvider] = useState<string | null>(null)
  const [keyError, setKeyError] = useState<string | null>(null)
  // a new OpenRouter key reaches free models only, unless the person turns that off
  const [freeOnlyDraft, setFreeOnlyDraft] = useState(true)
  const [moreOpen, setMoreOpen] = useState(false)
  // the provider whose key is about to be removed, while the question is open
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null)
  const keepKey = useCallback(() => setRemoving(null), [])

  // A provider with a key, or the one in use, is never folded away. Rows take
  // their place only while the list is folded and keep it until the screen is
  // opened again, so saving or removing a key moves no row under the finger.
  const [upFront, setUpFront] = useState<readonly string[]>(FIRST_PROVIDERS)
  const missing = BYOK_PROVIDERS.filter(
    ({ id }) =>
      !upFront.includes(id) &&
      (aiSettings.configuredProviders[id]?.hasKey || aiSettings.selectedProvider === id),
  )
  if (!moreOpen && missing.length > 0) {
    setUpFront([...upFront, ...missing.map(({ id }) => id)])
  }
  const folded = BYOK_PROVIDERS.filter(({ id }) => !upFront.includes(id))

  const setDraft = (slot: string, value: string) => {
    setKeyDrafts((prev) => ({ ...prev, [slot]: value }))
  }

  const toggleSlot = (slot: string) => {
    setExpandedSlot((prev) => (prev === slot ? null : slot))
  }

  const saveKey = async (slot: string, provider: string, freeOnly?: boolean) => {
    const apiKey = (keyDrafts[slot] ?? '').trim()
    if (!apiKey) return
    setBusyProvider(slot)
    setKeyError(null)
    try {
      await onValidateAndSaveKey({ provider, apiKey, freeOnly })
      setDraft(slot, '')
    } catch (err) {
      setKeyError(
        messageKeyOf(err) === KEYSTORE_UNAVAILABLE
          ? t('aiKeyStoreSaveBlocked')
          : err instanceof Error
            ? err.message
            : String(err),
      )
    } finally {
      setBusyProvider(null)
    }
  }

  // the providers with a key, so the AI tools card reads the ready image providers again
  const keysVersion = Object.entries(aiSettings.configuredProviders)
    .filter(([, info]) => info?.hasKey)
    .map(([id]) => id)
    .sort()
    .join(',')

  const renderProviderAccordion = (opts: {
    slot: string
    providerId: string
    label: string
    connected: boolean
    freeOnly?: boolean
  }) => {
    const isExpanded = expandedSlot === opts.slot
    const isSelected = aiSettings.selectedProvider === opts.providerId
    return (
      <div key={opts.slot} className="mobile-accordion-item">
        <button
          type="button"
          className="mobile-accordion-trigger ai-set-provider"
          onClick={() => toggleSlot(opts.slot)}
          aria-expanded={isExpanded}
        >
          <span className="mobile-accordion-left">
            <span
              className={opts.connected ? 'mobile-status-dot connected' : 'mobile-status-dot'}
              aria-hidden="true"
            />
            <span className="mobile-accordion-title">{opts.label}</span>
          </span>
          <span className="mobile-accordion-right">
            {opts.connected && (
              <span className={isSelected ? 'mobile-badge mobile-badge-ok' : 'mobile-badge'}>
                {aiSubscriptionText(
                  lang,
                  isSelected ? 'freeSolarStatusInUse' : 'freeSolarStatusOn',
                )}
              </span>
            )}
            {isExpanded ? (
              <IconChevronDown size={iconPx('m')} className="mobile-chevron" />
            ) : (
              <IconChevronRight size={iconPx('m')} className="mobile-chevron" />
            )}
          </span>
        </button>

        {isExpanded && (
          <div className="mobile-accordion-body">
            {opts.providerId === 'openrouter' && (
              <OpenRouterFreeSwitch
                settings={aiSettings}
                slot={aiSlot}
                draft={opts.connected ? null : { on: freeOnlyDraft, onChange: setFreeOnlyDraft }}
              />
            )}
            {opts.connected && <p className="ai-set-hint">{t('settingsKeyConnected')}</p>}
            {opts.connected ? (
              <div className="mobile-row-actions">
                <Button
                  variant="secondary"
                  disabled={isSelected}
                  onClick={() => onSelectProvider(opts.providerId)}
                >
                  {isSelected ? t('aiCustomInUse') : t('aiCustomUse')}
                </Button>
                <Button
                  variant="ghost"
                  className="mobile-btn-danger-text"
                  onClick={() => setRemoving({ id: opts.providerId, label: opts.label })}
                >
                  {t('settingsKeyRemove')}
                </Button>
              </div>
            ) : (
              <div className="mobile-key-form">
                <input
                  type="password"
                  className="mobile-input"
                  value={keyDrafts[opts.slot] ?? ''}
                  onChange={(e) => setDraft(opts.slot, e.target.value)}
                  placeholder={t('settingsApiKeyPlaceholder')}
                  aria-label={opts.label}
                />
                <Button
                  variant="primary"
                  disabled={busyProvider === opts.slot || !(keyDrafts[opts.slot] ?? '').trim()}
                  onClick={() => void saveKey(opts.slot, opts.providerId, opts.freeOnly)}
                >
                  {t('settingsValidateAndSave')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderKeyProvider = ({ id, label }: (typeof BYOK_PROVIDERS)[number]) =>
    renderProviderAccordion({
      slot: `byok-${id}`,
      providerId: id,
      label,
      connected: Boolean(aiSettings.configuredProviders[id]?.hasKey),
      ...(id === 'openrouter' ? { freeOnly: freeOnlyDraft } : {}),
    })

  if (!prefs.aiEnabled) return null

  // the key store did not answer: key presence and the ChatGPT sign-in are unknown, not missing
  const keyStoreUnavailable = aiSettings.keyStoreUnavailable === true
  const chatgptUnknown = keyStoreUnavailable && chatgptStatus.state === 'error'

  return (
    <>
      {keyStoreUnavailable && (
        <p className="mobile-muted" role="status" data-testid="ai-keystore-unavailable">
          {t('aiKeyStoreUnavailable')}
        </p>
      )}
      {keyError && (
        <div className="mobile-inline-alert" role="alert">
          {keyError}
        </div>
      )}

      {/* free: Solar Free alone; every provider that needs a key of the person's own is below */}
      {aiSlot?.client && (
        <FreeSolarCard
          heading={t('settingsFreeAiSection')}
          inUse={aiSettings.selectedProvider === 'upstage-free'}
          onOpen={onOpenFreeSolar}
        />
      )}

      {aiSettings.chatgptVisible && (
        <div className="mobile-card" data-testid="settings-chatgpt-card">
          <div className="mobile-list-row">
            <strong>{t('settingsChatgptCard')}</strong>
            {!chatgptUnknown && (
              <span
                className={
                  chatgptStatus.state === 'ready' ? 'mobile-badge mobile-badge-ok' : 'mobile-badge'
                }
              >
                {chatgptStatus.state}
              </span>
            )}
          </div>
          {chatgptUnknown ? (
            <p className="mobile-muted">{t('aiKeyStoreUnavailable')}</p>
          ) : chatgptStatus.state === 'ready' ? (
            <>
              <p className="mobile-muted">
                {chatgptStatus.account ? `${chatgptStatus.account} · ` : ''}
                {t('settingsChatgptConnectedPlan')}
              </p>
              <div className="mobile-row-actions">
                <a
                  href={SUBSCRIPTION_CHATGPT_USAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mobile-link-btn"
                  data-testid="chatgpt-manage-usage-link"
                  onClick={
                    aiSlot?.client
                      ? (e) => {
                          e.preventDefault()
                          void openExternalUrl(
                            aiSlot.client!,
                            SUBSCRIPTION_CHATGPT_USAGE_URL,
                          ).catch(() => {})
                        }
                      : undefined
                  }
                >
                  {t('aiManageUsage')}
                </a>
                <Button variant="secondary" onClick={() => onSelectProvider('chatgpt')}>
                  {t('settingsChatgptCard')}
                </Button>
                <Button
                  variant="ghost"
                  className="mobile-btn-danger-text"
                  onClick={() => void onChatgptSignOut()}
                >
                  {t('settingsChatgptDisconnect')}
                </Button>
              </div>
            </>
          ) : (
            <>
              {chatgptStatus.loginFailure?.reason === 'no-plan' && (
                <div className="mobile-inline-alert" role="alert">
                  <strong>{t('aiSharingDeclinedTitle')}</strong>
                  <p className="mobile-alert-text">{t('aiSharingDeclinedDesc')}</p>
                  <Button variant="primary" onClick={() => void onChatgptSignIn(true)}>
                    {t('aiEnableSharing')}
                  </Button>
                </div>
              )}
              <Button variant="primary" onClick={() => void onChatgptSignIn(false)}>
                {t('settingsChatgptContinue')}
              </Button>
            </>
          )}
        </div>
      )}

      <section className="ds-settings-group" data-testid="settings-byok-section">
        <h2 className="mobile-section-heading">{t('settingsByokSection')}</h2>
        <div className="mobile-accordion-group">
          {BYOK_PROVIDERS.filter(({ id }) => upFront.includes(id)).map(renderKeyProvider)}
          {aiSlot?.client && (
            <CustomServerRow
              client={aiSlot.client}
              selectedProvider={aiSettings.selectedProvider}
              applyAiSettings={aiSlot.applyAiSettings}
              draft={customDraft}
              onDraft={(patch) => setCustomDraft((prev) => ({ ...prev, ...patch }))}
              expanded={expandedSlot === 'custom'}
              onToggle={() => toggleSlot('custom')}
            />
          )}
          {folded.length > 0 && (
            <div className="mobile-accordion-item">
              <button
                type="button"
                className="mobile-accordion-trigger ai-set-provider"
                onClick={() => setMoreOpen((open) => !open)}
                aria-expanded={moreOpen}
                data-testid="settings-more-providers"
              >
                <span className="mobile-accordion-title">
                  {moreOpen
                    ? t('settingsFewerProviders')
                    : t('settingsMoreProviders', { count: folded.length })}
                </span>
                {moreOpen ? (
                  <IconChevronDown size={iconPx('m')} className="mobile-chevron" />
                ) : (
                  <IconChevronRight size={iconPx('m')} className="mobile-chevron" />
                )}
              </button>
            </div>
          )}
          {moreOpen && folded.map(renderKeyProvider)}
        </div>
      </section>

      {aiSlot?.client && <AiToolsCard keysVersion={keysVersion} />}

      <AiConfirmSheet
        open={removing !== null}
        title={t('homeSetKeyRemoveTitle', { name: removing?.label ?? '' })}
        body={t('homeSetKeyRemoveBody')}
        confirmLabel={t('settingsKeyRemove')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          const provider = removing?.id
          setRemoving(null)
          if (provider) void onRemoveKey(provider)
        }}
        onCancel={keepKey}
        danger
        testId="ai-key-remove-sheet"
      />
    </>
  )
}

export interface AiStorageRowsProps {
  readonly slot?: MobileAiSettingsSlot
  readonly aiEnabled?: boolean
  /** Told what the store holds each time it is read. */
  readonly onBytes?: (bytes: number) => void
}

/**
 * What the AI leaves on the device: the conversations kept with their documents (shown while
 * there are any) and the result store. The latter is shown when AI is enabled or when stored AI result files remain to
 * clear (hidden on fresh installs with AI off and an empty store).
 */
export function AiStorageRows({ slot, aiEnabled = false, onBytes }: AiStorageRowsProps) {
  if (!slot?.client) return null
  return (
    <>
      <AiChatsRows client={slot.client} />
      <AiResultsRows client={slot.client} aiEnabled={aiEnabled} onBytes={onBytes} />
    </>
  )
}
