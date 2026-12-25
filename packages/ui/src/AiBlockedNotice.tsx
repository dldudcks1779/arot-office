import React from 'react'
import type { Lang } from '@genoffice/i18n'
import { freeSolarBridge, type FreeSolarBridge } from '@genoffice/ai-provider/browser'
import type {
  AiProviderId,
  AiRunErrorKind,
  AiSettings,
  AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import {
  aiContinueOption,
  aiRunErrorText,
  formatAiResetTime,
  aiSubscriptionProviderName,
  isAiBlockedRunKind,
} from './ai-subscription'
import { aiSubscriptionText } from './strings-ai-subscription'
import { FreeSolarKeyRow } from './FreeSolarKeyRow'
import { useFreeSolarStatus } from './use-free-solar'
import './ai-subscription.css'

/**
 * Shown where a run stopped because its connection cannot go on: the reason,
 * and — when another subscription connection can run — a button to continue
 * on it. Nothing switches on its own, and a key provider is never offered.
 */
export function AiBlockedNotice({
  kind,
  provider,
  resetsAt,
  freeCode,
  message,
  settings,
  statuses,
  lang,
  onContinueWith,
}: {
  readonly kind: AiRunErrorKind
  /** the provider the run was blocked on, when known */
  readonly provider?: AiProviderId | undefined
  /** epoch milliseconds: when a used-up limit resets */
  readonly resetsAt?: number | undefined
  /** why free Solar stopped, on kind 'free-ai' (the cause's `freeCode`) */
  readonly freeCode?: string | undefined
  /** the text to show for a kind this package has no wording for */
  readonly message?: string | undefined
  readonly settings: Pick<AiSettings, 'meteredAccepted'>
  readonly statuses: AiSubscriptionStatuses
  readonly lang: Lang
  /**
   * the user pressed "continue with …" (another subscription), or connected
   * their own Upstage key once Solar Free's day was used up: store that
   * provider as the selection and rerun
   */
  readonly onContinueWith: (provider: AiProviderId) => void
}): React.JSX.Element | null {
  // today's Solar Free requests are used up: the person's own Upstage key is the way on
  const bridge = kind === 'free-ai' && isFreeSolarDayOver(freeCode) ? freeSolarBridge() : undefined
  if (bridge) {
    return (
      <FreeSolarDayOver
        lang={lang}
        freeCode={freeCode}
        resetsAt={resetsAt}
        bridge={bridge}
        onConnected={() => onContinueWith('upstage')}
      />
    )
  }
  const reason = aiRunErrorText(lang, { kind, provider, resetsAt, freeCode }) ?? message
  // only Claude can start with tools of its own, and that error names no provider
  const blocked = provider ?? (kind === 'unsafe-tools' ? 'claude-code' : undefined)
  // free Solar's "documents only" answer is no failure of the connection: another AI is
  // not the way out. A request about the document is refused now and then too, so the
  // notice says how to word it
  const offTopic = kind === 'free-ai' && freeCode === 'off_topic'
  const option =
    isAiBlockedRunKind(kind) && !offTopic ? aiContinueOption(settings, statuses, blocked) : null
  if (!reason && !option) return null
  const name = option ? aiSubscriptionProviderName(option.provider) : ''
  return (
    <div
      className="ai-sub-blocked"
      role={offTopic ? 'status' : 'alert'}
      data-kind={kind}
      data-free-code={kind === 'free-ai' ? freeCode : undefined}
    >
      {reason && <p className="ai-sub-blocked-reason">{reason}</p>}
      {option && (
        <>
          {option.metered && (
            <p className="ai-sub-note" data-note="continueMeteredNote">
              {aiSubscriptionText(lang, 'continueMeteredNote', { provider: name })}
            </p>
          )}
          <button
            type="button"
            className="ai-sub-btn primary"
            data-action="continue-with"
            data-provider={option.provider}
            onClick={() => onContinueWith(option.provider)}
          >
            {aiSubscriptionText(lang, 'continueWith', { provider: name })}
          </button>
        </>
      )}
    </div>
  )
}

/** Stops that last until midnight: the person's own Upstage key goes on at once */
function isFreeSolarDayOver(freeCode: string | undefined): boolean {
  return freeCode === 'daily_limit' || freeCode === 'address_daily_limit'
}

/**
 * Solar Free's day is used up (design 5): two short sentences, the Upstage key
 * row, and the way to other AI settings. Nothing switches on its own: the key
 * goes to use only when the person pastes it and presses connect.
 */
function FreeSolarDayOver({
  lang,
  freeCode,
  resetsAt,
  bridge,
  onConnected,
}: {
  readonly lang: Lang
  readonly freeCode: string | undefined
  readonly resetsAt?: number | undefined
  readonly bridge: FreeSolarBridge
  readonly onConnected: () => void
}): React.JSX.Element {
  const status = useFreeSolarStatus()
  const time =
    typeof resetsAt === 'number' && Number.isFinite(resetsAt)
      ? formatAiResetTime(lang, resetsAt)
      : undefined
  const reason =
    freeCode === 'daily_limit' && time
      ? aiSubscriptionText(lang, 'freeSolarExhausted', {
          limit: status?.quota?.limit ?? 100,
          time,
        })
      : aiRunErrorText(lang, { kind: 'free-ai', freeCode, resetsAt })
  return (
    <div className="ai-sub-blocked" role="alert" data-kind="free-ai" data-free-code={freeCode}>
      {reason && <p className="ai-sub-blocked-reason">{reason}</p>}
      <FreeSolarKeyRow lang={lang} bridge={bridge} onConnected={onConnected} />
      <button
        type="button"
        className="ai-sub-btn"
        data-action="other-ai-settings"
        onClick={() => void bridge.openSettings()}
      >
        {aiSubscriptionText(lang, 'freeSolarOtherAi')}
      </button>
    </div>
  )
}
