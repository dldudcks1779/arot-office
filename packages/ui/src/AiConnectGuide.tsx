import React, { useEffect, useRef, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import {
  AI_AUTO_SUBSCRIPTION_PROVIDERS,
  freeSolarBridge,
  type AiSubscriptionProviderId,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import {
  aiSubscriptionStatusOf,
  aiSubscriptionVendorName,
  aiSubscriptionProviderName,
} from './ai-subscription'
import { AiSubscriptionCard, type AiSubscriptionCardActions } from './AiSubscriptionCard'
import { AiCodexNotice } from './AiSubscriptionNotices'
import { IconCheck, IconChevronRight } from './icons'
import {
  AI_CONNECT_STEP_KEYS,
  aiConnectAlternatePath,
  aiConnectGuideView,
  aiConnectInfoText,
  aiConnectPathText,
  aiConnectStepsView,
  type AiConnectChoice,
  type AiConnectPath,
} from './connect-guide'
import { aiSubscriptionText } from './strings-ai-subscription'
import { FreeSolarStartTerms } from './FreeSolarTerms'
import './ai-subscription.css'

/** How long "copied" stays on the copy button */
const COPIED_MS = 2500

/**
 * The connect guide: while nothing is connected it asks which AI the user
 * already has, then lays open that one path. A subscription path shows where
 * the user stands on install → sign in → connected, above the card that acts
 * on it. API keys are managed in Settings. Below, a way to copy what a helper
 * needs to know.
 *
 * The choice lives in this component only: closing the view forgets it, and a
 * login under way or a working connection opens its path again by itself.
 */
export function AiConnectGuide({
  statuses,
  lang,
  disabled,
  onChooseFree,
  freeConnected = false,
  codexNotice = false,
  renderAfterCard,
  onOpenConnectHelp,
  solar,
  ...actions
}: AiSubscriptionCardActions & {
  readonly statuses: AiSubscriptionStatuses
  readonly lang: Lang
  readonly disabled?: boolean | undefined
  /** opens Advanced model settings for an API key */
  readonly onChooseFree?: (() => void) | undefined
  /** the host found a saved API key connection */
  readonly freeConnected?: boolean | undefined
  /** the line about Codex, wherever Codex can be picked: the question and its own path */
  readonly codexNotice?: boolean | undefined
  /** anything the host shows under a provider's card (a launch that failed) */
  readonly renderAfterCard?: ((provider: AiSubscriptionProviderId) => React.ReactNode) | undefined
  /**
   * open the website's step-by-step connect help at the open path (null while
   * the question is asked); a host without it gets no link
   */
  readonly onOpenConnectHelp?: ((path: AiConnectPath | null) => void) | undefined
  /**
   * Solar Free as the first answer (the first-run guide, design 1): the card
   * turns it on when pressed (the person's own choice), and says connected
   * once it is. With it, the other free connections become the last answer.
   */
  readonly solar?: AiConnectGuideSolar | undefined
}): React.JSX.Element {
  const [chosen, setChosen] = useState<AiConnectChoice>(null)
  const view = aiConnectGuideView(statuses, chosen, freeConnected)
  const connected =
    freeConnected ||
    AI_AUTO_SUBSCRIPTION_PROVIDERS.some(
      (provider) => aiSubscriptionStatusOf(statuses, provider).state === 'ready',
    )
  const t = (key: Parameters<typeof aiSubscriptionText>[1], params?: Record<string, string>) =>
    aiSubscriptionText(lang, key, params)

  return (
    <div className="ai-sub-guide" data-open={view.open ?? 'ask'}>
      {view.open === null ? (
        <>
          <p className="ai-sub-guide-question">{t('guideQuestion')}</p>
          <div className="ai-sub-guide-paths">
            {solar && <SolarAnswer solar={solar} lang={lang} disabled={disabled} />}
            {view.options
              .filter(({ path }) => path !== 'free')
              .map((option) => (
                <button
                  key={option.path}
                  type="button"
                  className="ai-sub-guide-path"
                  data-path={option.path}
                  onClick={() => setChosen(option.path)}
                >
                  <span className="ai-sub-guide-path-text">
                    <span className="ai-sub-guide-path-head">
                      <span className="ai-sub-guide-path-title">{t(option.titleKey)}</span>
                      {option.badgeKey && (
                        <span className="ai-sub-guide-badge" data-badge={option.badgeKey}>
                          {t(option.badgeKey)}
                        </span>
                      )}
                    </span>
                    <span className="ai-sub-guide-path-body">{t(option.bodyKey)}</span>
                  </span>
                  <span className="ai-sub-guide-path-chevron" aria-hidden="true">
                    <IconChevronRight size={16} />
                  </span>
                </button>
              ))}
            {solar && onChooseFree && (
              <button
                type="button"
                className="ai-sub-guide-path"
                data-path="free"
                disabled={disabled}
                onClick={onChooseFree}
              >
                <span className="ai-sub-guide-path-text">
                  <span className="ai-sub-guide-path-head">
                    <span className="ai-sub-guide-path-title">{t('guideOtherFreeTitle')}</span>
                  </span>
                  <span className="ai-sub-guide-path-body">{t('guideOtherFreeBody')}</span>
                </span>
                <span className="ai-sub-guide-path-chevron" aria-hidden="true">
                  <IconChevronRight size={16} />
                </span>
              </button>
            )}
          </div>
        </>
      ) : view.open === 'free' ? (
        <div className="ai-sub-guide-open" data-path="free">
          <span className="ai-sub-guide-badge" data-badge="guideBadgeReady">
            {t('guideBadgeReady')}
          </span>
        </div>
      ) : (
        <GuidePath
          provider={view.open}
          statuses={statuses}
          lang={lang}
          disabled={disabled}
          actions={actions}
          after={renderAfterCard?.(view.open)}
          needKey={aiConnectPathText(view.open).bodyKey}
          onAlternate={(path) => setChosen(path)}
        />
      )}
      {/* the question's ChatGPT answer connects directly; the line is about the Codex way alone */}
      {codexNotice && view.open === 'codex' && <AiCodexNotice lang={lang} />}
      {view.open !== null && (
        <button
          type="button"
          className="ai-sub-link ai-sub-guide-back"
          data-action="guide-back"
          onClick={() => setChosen('ask')}
        >
          {t('guideBack')}
        </button>
      )}
      {onChooseFree && !(solar && view.open === null) && (
        <button
          type="button"
          className="ai-sub-link"
          data-action="connect-api-key"
          disabled={disabled}
          onClick={onChooseFree}
        >
          {t('actionConnectFree')}
        </button>
      )}
      {!connected && (
        <CopyInfo
          statuses={statuses}
          lang={lang}
          onOpenHelp={onOpenConnectHelp && (() => onOpenConnectHelp(view.open))}
        />
      )}
    </div>
  )
}

function GuidePath({
  provider,
  statuses,
  lang,
  disabled,
  actions,
  after,
  needKey,
  onAlternate,
}: {
  readonly provider: Exclude<AiConnectPath, 'free'>
  readonly statuses: AiSubscriptionStatuses
  readonly lang: Lang
  readonly disabled?: boolean | undefined
  readonly actions: AiSubscriptionCardActions
  readonly after: React.ReactNode
  readonly needKey: Parameters<typeof aiSubscriptionText>[1]
  /** open the other way along the same answer (ChatGPT directly, or through Codex) */
  readonly onAlternate: (path: AiConnectPath) => void
}): React.JSX.Element {
  const status = aiSubscriptionStatusOf(statuses, provider)
  const alternate = aiConnectAlternatePath(provider)
  // a way that already works needs no way around it
  const offerAlternate = alternate !== null && status.state !== 'ready' && !status.signingIn
  const steps = aiConnectStepsView(status)
  const params = {
    vendor: aiSubscriptionVendorName(provider),
    provider: aiSubscriptionProviderName(provider),
  }
  return (
    <div className="ai-sub-guide-open" data-path={provider}>
      <p className="ai-sub-guide-need">{aiSubscriptionText(lang, needKey, params)}</p>
      <ol className="ai-sub-guide-steps" aria-label={aiSubscriptionText(lang, 'guideStepsLabel')}>
        {steps.steps.map((step, index) => (
          <li
            key={step.id}
            className="ai-sub-guide-step"
            data-step={step.id}
            data-done={step.done || undefined}
            aria-current={steps.current === step.id && !step.done ? 'step' : undefined}
          >
            <span className="ai-sub-guide-step-mark" aria-hidden="true">
              {step.done ? <IconCheck size={12} /> : index + 1}
            </span>
            <span className="ai-sub-guide-step-name">
              {aiSubscriptionText(lang, AI_CONNECT_STEP_KEYS[step.id])}
            </span>
          </li>
        ))}
      </ol>
      <AiSubscriptionCard status={status} lang={lang} compact disabled={disabled} {...actions} />
      {after}
      {offerAlternate && (
        <button
          type="button"
          className="ai-sub-link ai-sub-guide-alternate"
          data-action="guide-alternate"
          data-path={alternate}
          onClick={() => onAlternate(alternate)}
        >
          {aiSubscriptionText(lang, provider === 'chatgpt' ? 'guideUseCodex' : 'guideUseDirect')}
        </button>
      )}
    </div>
  )
}

/**
 * Where to turn when connecting does not work: the website's pictures of each
 * step, then "copy details for help" (the statuses in a form a helper can
 * read, nothing personal)
 */
function CopyInfo({
  statuses,
  lang,
  onOpenHelp,
}: {
  readonly statuses: AiSubscriptionStatuses
  readonly lang: Lang
  readonly onOpenHelp?: (() => void) | undefined
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    const text = aiConnectInfoText(statuses, {
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
      platform: typeof navigator !== 'undefined' ? navigator.platform : undefined,
    })
    // not every host has a clipboard (test DOMs do not); nothing is shown then
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setCopied(false), COPIED_MS)
      })
      .catch(() => undefined)
  }
  return (
    <div className="ai-sub-guide-info">
      {onOpenHelp && (
        <button
          type="button"
          className="ai-sub-link ai-sub-guide-help"
          data-action="connect-help"
          onClick={onOpenHelp}
        >
          {aiSubscriptionText(lang, 'actionConnectHelp')}
        </button>
      )}
      <button
        type="button"
        className="ai-sub-link"
        data-action="copy-info"
        aria-live="polite"
        onClick={copy}
      >
        {aiSubscriptionText(lang, copied ? 'copyInfoDone' : 'actionCopyInfo')}
      </button>
      <p className="ai-sub-note">{aiSubscriptionText(lang, 'guideInfoHint')}</p>
    </div>
  )
}

/** What the guide needs to offer Solar Free as its first answer */
export interface AiConnectGuideSolar {
  /** turned on (the install token was had) */
  readonly on: boolean
  /** turning on is under way */
  readonly busy: boolean
  /** why turning on did not work, in the screen's language */
  readonly problem?: string | undefined
  /** the person picked it: turn it on */
  readonly onStart: () => void
}

function SolarAnswer({
  solar,
  lang,
  disabled,
}: {
  readonly solar: AiConnectGuideSolar
  readonly lang: Lang
  readonly disabled?: boolean | undefined
}): React.JSX.Element {
  const t = (key: Parameters<typeof aiSubscriptionText>[1]) => aiSubscriptionText(lang, key)
  const badge = solar.busy ? 'freeSolarStarting' : solar.on ? 'guideBadgeReady' : undefined
  // the answer opens the notice, the optional boxes and the terms line; the button under them starts it
  const [opened, setOpened] = useState(false)
  const bridge = freeSolarBridge()
  const showTerms = opened && !solar.on && bridge !== undefined
  return (
    <>
      <button
        type="button"
        className="ai-sub-guide-path"
        data-path="solar"
        data-state={solar.on ? 'on' : 'off'}
        aria-pressed={solar.on}
        aria-expanded={solar.on || !bridge ? undefined : showTerms}
        disabled={disabled || solar.busy}
        onClick={() => {
          if (solar.on) return
          // without a bridge there is nothing to show the terms through: start as before
          if (!bridge) solar.onStart()
          else setOpened((open) => !open)
        }}
      >
        <span className="ai-sub-guide-path-text">
          <span className="ai-sub-guide-path-head">
            <span className="ai-sub-guide-path-title">{t('freeSolarStartTitle')}</span>
            {badge && (
              <span className="ai-sub-guide-badge" data-badge={badge}>
                {t(badge)}
              </span>
            )}
          </span>
          <span className="ai-sub-guide-path-body">{t('freeSolarStartBody')}</span>
          <span className="ai-sub-guide-path-body" data-note="provided-by">
            {t('freeSolarProvidedBy')}
          </span>
        </span>
      </button>
      {showTerms && (
        <div className="ai-sub-guide-solar-start" data-free-solar-start-in="guide">
          <FreeSolarStartTerms
            lang={lang}
            bridge={bridge}
            button={t('freeSolarStartTitle')}
            disabled={disabled || solar.busy}
          />
          <div className="ai-sub-actions">
            <button
              type="button"
              className="ai-sub-btn primary"
              data-action="start-solar"
              aria-busy={solar.busy}
              disabled={disabled || solar.busy}
              onClick={solar.onStart}
            >
              {t(solar.busy ? 'freeSolarStarting' : 'freeSolarStartTitle')}
            </button>
          </div>
        </div>
      )}
      {solar.problem && (
        <p className="ai-sub-detail" role="alert">
          {solar.problem}
        </p>
      )}
    </>
  )
}
