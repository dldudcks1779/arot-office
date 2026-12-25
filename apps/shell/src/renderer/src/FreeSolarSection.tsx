import { useEffect, useState } from 'react'
import {
  FreeSolarConsent,
  FreeSolarKeyRow,
  FreeSolarNotice,
  FreeSolarStartTerms,
  aiSubscriptionText,
} from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import {
  FREE_PARTNER_OFF_STATUS,
  FREE_SOLAR_NAME,
  freePartnerEnableResultOf,
  freePartnerStatusOf,
  freeSolarBridge,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerStatus,
  FreePartnerStopCode,
} from '@genoffice/ai-provider/browser'
import { freeSolarRowView } from './free-solar'

/**
 * Solar Free in Settings → AI (design 2 and 6): the first card of the section,
 * on the subscription cards' own parts. Turned on only by the person's press;
 * the main process asks for the install token then and never hands it here.
 * Once on, the card shows today's free requests and the row for the person's
 * own Upstage key. A connected key sits under the free part, not in its place:
 * it says the key bills their account and offers to disconnect it, while the
 * free part keeps its own [Turn on]/[Turn off], so both can be picked. Before the first
 * turn-on the card shows the start part every start screen shares (the
 * collection notice, the two optional boxes, the terms line naming [Turn on]);
 * once on, the notice folds and the boxes stay, both off unless ticked.
 */
export function FreeSolarSection({
  lang,
  settings = null,
}: {
  lang: Lang
  /** the AI settings as read, for the own-key state and what is in use; null while loading */
  settings?: AiSettings | null | undefined
}) {
  const [status, setStatus] = useState<FreePartnerStatus>(FREE_PARTNER_OFF_STATUS)
  const [failed, setFailed] = useState<FreePartnerStopCode | null>(null)
  const [pressing, setPressing] = useState(false)
  const bridge = freeSolarBridge()

  useEffect(() => {
    let alive = true
    // opening Settings is one of the two moments the quota is asked for
    // a host without the Solar Free bridge (an older preload) shows it off
    void window.aiOffice
      .getFreeSolarStatus?.(true)
      ?.then((next) => {
        if (alive) setStatus(freePartnerStatusOf(next))
      })
      .catch(() => {})
    const off = window.aiOffice.onFreeSolarChanged?.((next) => {
      if (alive) setStatus(freePartnerStatusOf(next))
    })
    return () => {
      alive = false
      off?.()
    }
  }, [])

  const press = async (turnOn: boolean) => {
    setFailed(null)
    setPressing(true)
    try {
      if (!turnOn) {
        setStatus(freePartnerStatusOf(await window.aiOffice.disableFreeSolar()))
      } else {
        // read again here: a bridge that answers anything else reads as a failed turn-on
        const result = freePartnerEnableResultOf(await window.aiOffice.enableFreeSolar())
        setStatus(result.status)
        if (!result.ok) setFailed(result.code)
      }
    } catch {
      setFailed('network')
    } finally {
      setPressing(false)
    }
  }

  const view = freeSolarRowView(lang, status, failed, pressing, settings)
  const t = (key: Parameters<typeof aiSubscriptionText>[1], params?: Record<string, number>) =>
    aiSubscriptionText(lang, key, params)
  const connected = view.on || view.ownKey
  const statusText = view.busy
    ? t('freeSolarStarting')
    : connected
      ? t(view.inUse ? 'freeSolarStatusInUse' : 'freeSolarStatusOn')
      : t('freeSolarStatusOff')
  const turnOff = (
    <button
      type="button"
      className="ai-sub-link"
      data-action="turn-off"
      disabled={view.busy}
      onClick={() => void press(false)}
    >
      {t('freeSolarTurnOff')}
    </button>
  )
  return (
    <>
      <h4 className="set-pane-subtitle set-sub-title">{t('freeSolarSectionTitle')}</h4>
      <div className="set-field-desc set-ai-note">{t('freeSolarSectionBody')}</div>
      <div
        className="ai-sub-card"
        data-free-solar=""
        data-tone={connected && !view.busy ? 'ok' : 'neutral'}
        data-state={view.on ? 'on' : 'off'}
        data-own-key={view.ownKey ? '' : undefined}
      >
        <div className="ai-sub-card-head">
          <span className="ai-sub-card-name">{FREE_SOLAR_NAME}</span>
          {view.on && (
            <span className="ai-sub-guide-badge" data-badge="guideBadgeReady">
              {t('freeSolarBadgeFree')}
            </span>
          )}
          {view.ownKey && (
            <span className="ai-sub-guide-badge" data-badge="own-key">
              {t('freeSolarBadgeKey')}
            </span>
          )}
          <span className="ai-sub-card-status" role="status" data-note="state">
            {statusText}
          </span>
        </div>
        {view.on ? (
          <>
            {view.quota && (
              <p className="ai-sub-note" data-note="quota">
                {t('freeSolarQuotaLine', view.quota)}
              </p>
            )}
            <p className="ai-sub-note" data-note="provided-by">
              {t('freeSolarProvidedBy')}
            </p>
            {bridge && (
              <>
                <FreeSolarNotice lang={lang} bridge={bridge} folded />
                <FreeSolarConsent lang={lang} bridge={bridge} />
              </>
            )}
            {/* with a key below, [Turn off] stays with the free part it turns off */}
            {view.ownKey && turnOff}
          </>
        ) : (
          <>
            <p className="ai-sub-note">{t('freeSolarDesc')}</p>
            <p className="ai-sub-note" data-note="provided-by">
              {t('freeSolarProvidedBy')}
            </p>
            {bridge && (
              <FreeSolarStartTerms
                lang={lang}
                bridge={bridge}
                button={t('freeSolarTurnOn')}
                disabled={view.busy}
              />
            )}
            <div className="ai-sub-actions">
              <button
                type="button"
                className="ai-sub-btn primary"
                data-action="turn-on"
                aria-busy={view.busy}
                disabled={view.busy}
                onClick={() => void press(true)}
              >
                {t('freeSolarTurnOn')}
              </button>
            </div>
          </>
        )}
        {view.ownKey ? (
          // the person's own key sits beside the free part, so both can be picked
          <div className="ai-sub-own-key" data-free-solar-key="connected">
            <p className="ai-sub-note">{t('freeSolarKeyInUse')}</p>
            {bridge && (
              <div className="ai-sub-actions">
                <button
                  type="button"
                  className="ai-sub-btn"
                  data-action="disconnect-key"
                  onClick={() => void bridge.disconnectKey()}
                >
                  {t('freeSolarKeyDisconnect')}
                </button>
              </div>
            )}
          </div>
        ) : (
          view.on &&
          bridge && (
            // folded at first: a key bills the person's own account, so the
            // free card leads and the key field waits for a press
            <details className="set-intg-details" data-free-solar-key="">
              <summary>{t('freeSolarKeyOpen')}</summary>
              <FreeSolarKeyRow lang={lang} bridge={bridge} />
            </details>
          )
        )}
        {view.on && !view.ownKey && turnOff}
      </div>
      {view.problem && (
        <div className="set-sub-failed" role="alert" data-provider="upstage-free">
          {view.problem}
        </div>
      )}
      <div className="set-field-desc set-ai-note" data-free-solar-note="">
        {t('freeSolarPrivacy')}
      </div>
    </>
  )
}
