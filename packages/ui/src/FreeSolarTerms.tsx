import React, { useEffect, useRef, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import {
  FREE_PARTNER_NO_DATA_CONSENT,
  FREE_PARTNER_OFF_STATUS,
  freePartnerDataAllowed,
  type FreePartnerDataConsent,
  type FreePartnerStatus,
  type FreeSolarBridge,
} from '@genoffice/ai-provider/browser'
import { aiSubscriptionText, type AiSubscriptionStringKey } from './strings-ai-subscription'
import './ai-subscription.css'

/**
 * Solar Free's notice and optional consents, one part for every screen that
 * starts it (the first-run guide, Settings, the first-send offer) and for
 * Settings once it is on. The wording is the final one, versioned by
 * `FREE_PARTNER_CONSENT_VERSION`; the main process stamps that version with
 * each tick.
 *
 * - The notice (what is collected automatically, by whom, why, how long) is
 *   not a consent: it is shown, never ticked.
 * - The two optional boxes start unticked and starting never needs them. A
 *   tick is saved by the main process at once, the same value Settings shows
 *   later; requests carry the consent header only with both ticked.
 * - The terms line names the start button below it: pressing it accepts
 *   Upstage's terms.
 */

/**
 * The boxes as the main process has them; a tick is saved at once and the
 * answer shown. Also when both were ticked (`agreedAt`, while both are), and
 * whether the person just unticked from both on this screen with a token in
 * place (`withdrawn`): the main process then tells the service, and the
 * screen says what that means until both are ticked again.
 */
export function useFreeSolarDataConsent(bridge: FreeSolarBridge | undefined): {
  readonly consent: FreePartnerDataConsent
  readonly agreedAt: string | undefined
  readonly withdrawn: boolean
  readonly saving: boolean
  readonly save: (next: FreePartnerDataConsent) => void
} {
  const [status, setStatus] = useState<FreePartnerStatus>(FREE_PARTNER_OFF_STATUS)
  const [withdrawn, setWithdrawn] = useState(false)
  const [saving, setSaving] = useState(false)
  const latest = useRef(0)
  // a window's bridge is a new object on every call: hold the latest, subscribe once
  const held = useRef(bridge)
  held.current = bridge
  const present = bridge !== undefined
  useEffect(() => {
    const bridge = held.current
    if (!bridge) return
    let live = true
    void bridge.status().then((next) => {
      if (live && latest.current === 0) setStatus(next)
    })
    const off = bridge.onChanged((next) => {
      if (live) setStatus(next)
    })
    return () => {
      live = false
      off()
    }
  }, [present])
  const consent = status.dataConsent ?? FREE_PARTNER_NO_DATA_CONSENT
  const save = (next: FreePartnerDataConsent) => {
    const bridge = held.current
    if (!bridge) return
    const ticket = ++latest.current
    const before = status
    if (freePartnerDataAllowed(consent) && !freePartnerDataAllowed(next) && before.ready) {
      setWithdrawn(true)
    } else if (freePartnerDataAllowed(next)) setWithdrawn(false)
    setStatus({ ...before, dataConsent: next, dataConsentAgreedAt: undefined })
    setSaving(true)
    void bridge.setDataConsent(next).then((answer) => {
      if (ticket !== latest.current) return
      setStatus(answer)
      setSaving(false)
    })
  }
  return {
    consent,
    agreedAt: freePartnerDataAllowed(consent) ? status.dataConsentAgreedAt : undefined,
    withdrawn,
    saving,
    save,
  }
}

/** An ISO time as the screen language writes a date; the text itself when it does not read */
export function freeSolarConsentDate(lang: Lang, iso: string): string {
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return iso
  try {
    return new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric' }).format(
      time,
    )
  } catch {
    return iso.slice(0, 10)
  }
}

function lines(text: string): React.JSX.Element {
  return (
    <ul className="ai-sub-terms-list">
      {text.split('\n').map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
}

function PageLink({
  bridge,
  page,
  children,
}: {
  readonly bridge: FreeSolarBridge
  readonly page: 'terms' | 'privacy'
  readonly children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="ai-sub-link"
      data-page={page}
      onClick={() => void bridge.openPage(page)}
    >
      {children}
    </button>
  )
}

/** What is collected automatically; folded under its first sentence once Solar Free is on */
export function FreeSolarNotice({
  lang,
  bridge,
  folded = false,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly folded?: boolean | undefined
}): React.JSX.Element {
  const t = (k: AiSubscriptionStringKey) => aiSubscriptionText(lang, k)
  const body = (
    <>
      {lines(t('freeSolarNoticeItems'))}
      <div>
        <PageLink bridge={bridge} page="privacy">
          {t('freeSolarPrivacyPolicy')}
        </PageLink>
      </div>
    </>
  )
  if (folded) {
    return (
      <details className="ai-sub-terms-fold" data-free-solar-notice="">
        <summary>{t('freeSolarNoticeLead')}</summary>
        <div className="ai-sub-terms">
          <p className="ai-sub-terms-head">{t('freeSolarCollector')}</p>
          {body}
        </div>
      </details>
    )
  }
  return (
    <div className="ai-sub-terms" data-free-solar-notice="">
      <p className="ai-sub-terms-head">{t('freeSolarCollector')}</p>
      <p className="ai-sub-terms-text">{t('freeSolarNoticeLead')}</p>
      {body}
    </div>
  )
}

/** The two optional boxes and the box that ticks both; each with its details */
export function FreeSolarConsent({
  lang,
  bridge,
  disabled = false,
  driveNote = true,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly disabled?: boolean | undefined
  /**
   * the line on Google Drive files being held back while both are ticked; the
   * phone app has no Drive connection of its own, so it leaves the line out
   */
  readonly driveNote?: boolean | undefined
}): React.JSX.Element {
  const t = (k: AiSubscriptionStringKey) => aiSubscriptionText(lang, k)
  const { consent, agreedAt, withdrawn, saving, save } = useFreeSolarDataConsent(bridge)
  const both = consent.personal && consent.use
  const off = disabled || saving
  const item = (
    which: keyof FreePartnerDataConsent,
    label: AiSubscriptionStringKey,
    detail: AiSubscriptionStringKey,
    link: React.ReactNode,
  ) => (
    <div className="ai-sub-consent-item" data-consent={which}>
      <label className="ai-sub-check">
        <input
          type="checkbox"
          aria-label={t(label)}
          checked={consent[which]}
          disabled={off}
          onChange={(e) => save({ ...consent, [which]: e.target.checked })}
        />
        <span>{t(label)}</span>
      </label>
      <details className="ai-sub-terms-fold">
        <summary>{t('freeSolarDataDetails')}</summary>
        <div className="ai-sub-terms">
          {lines(t(detail))}
          <div>{link}</div>
        </div>
      </details>
    </div>
  )
  return (
    <div className="ai-sub-terms" data-free-solar-consent="">
      <p className="ai-sub-terms-head">{t('freeSolarCollector')}</p>
      <p className="ai-sub-terms-text">{t('freeSolarDataLead')}</p>
      <label className="ai-sub-check" data-consent="all">
        <input
          type="checkbox"
          aria-label={t('freeSolarDataAll')}
          checked={both}
          disabled={off}
          onChange={(e) => save({ personal: e.target.checked, use: e.target.checked })}
        />
        <span>{t('freeSolarDataAll')}</span>
      </label>
      {item(
        'use',
        'freeSolarDataUse',
        'freeSolarDataUseDetail',
        <PageLink bridge={bridge} page="terms">
          {t('freeSolarDataUseTerms')}
        </PageLink>,
      )}
      {item(
        'personal',
        'freeSolarDataPersonal',
        'freeSolarDataPersonalDetail',
        <PageLink bridge={bridge} page="privacy">
          {t('freeSolarPrivacyPolicy')}
        </PageLink>,
      )}
      {agreedAt && (
        <p className="ai-sub-terms-text" data-consent-note="agreed">
          {aiSubscriptionText(lang, 'freeSolarDataAgreedOn', {
            date: freeSolarConsentDate(lang, agreedAt),
          })}
        </p>
      )}
      {withdrawn && (
        <p className="ai-sub-terms-text" data-consent-note="withdrawn" role="status">
          {t('freeSolarDataWithdrawn')}
        </p>
      )}
      <p className="ai-sub-terms-text">{t('freeSolarDataWithdraw')}</p>
      {driveNote && (
        <p className="ai-sub-terms-text" data-consent-note="drive">
          {t('freeSolarDataNoDrive')}
        </p>
      )}
    </div>
  )
}

/**
 * Who may use it: people aged 14 or over. The app's own line, beside the
 * versioned notice and consents and not part of them; nobody is asked an age.
 */
export function FreeSolarAgeLine({ lang }: { readonly lang: Lang }): React.JSX.Element {
  return (
    <p className="ai-sub-terms-text" data-free-solar-age="">
      {aiSubscriptionText(lang, 'freeSolarMinAge')}
    </p>
  )
}

/** "Pressing [button] accepts Upstage's terms", with the terms as a link; right above that button */
export function FreeSolarTermsLine({
  lang,
  bridge,
  button,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  /** the start button's own label, as it reads below */
  readonly button: string
}): React.JSX.Element {
  const [before, after = ''] = aiSubscriptionText(lang, 'freeSolarTermsPress', {
    button,
    terms: '{terms}',
  }).split('{terms}')
  return (
    <p className="ai-sub-terms-text" data-free-solar-terms="">
      {before}
      <PageLink bridge={bridge} page="terms">
        {aiSubscriptionText(lang, 'freeSolarTermsName')}
      </PageLink>
      {after}
    </p>
  )
}

/**
 * Everything a start screen shows above its start button: the notice, the
 * optional boxes, who may use it and the terms line naming that button.
 */
export function FreeSolarStartTerms({
  lang,
  bridge,
  button,
  disabled,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly button: string
  readonly disabled?: boolean | undefined
}): React.JSX.Element {
  return (
    <div className="ai-sub-start-terms" data-free-solar-start="">
      <FreeSolarNotice lang={lang} bridge={bridge} />
      <FreeSolarConsent lang={lang} bridge={bridge} disabled={disabled} />
      <FreeSolarAgeLine lang={lang} />
      <FreeSolarTermsLine lang={lang} bridge={bridge} button={button} />
    </div>
  )
}
