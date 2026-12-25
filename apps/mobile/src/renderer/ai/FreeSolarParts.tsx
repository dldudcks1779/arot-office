/**
 * Solar Free's screens on the phone (decision 0239): the card at the top of
 * Settings → AI and the start sheet the card and the AI sheet both open. The
 * notice, the two optional boxes and the terms line are `@genoffice/ui`'s own
 * parts, so the wording is PC's; this file only lays them out for a phone.
 */
import { Button, iconPx, ListRow, StickyActions } from '../ds'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  FREE_PARTNER_OFF_STATUS,
  FREE_SOLAR_NAME,
  type FreePartnerStatus,
  type FreePartnerStopCode,
} from '@genoffice/ai-provider/browser'
import {
  FreeSolarAgeLine,
  FreeSolarConsent,
  FreeSolarNotice,
  FreeSolarTermsLine,
  aiSubscriptionText,
  formatAiResetTime,
  freeSolarStopText,
} from '@genoffice/ui'
import { IconChevronRight } from '../components/MobileIcons'
import { Sheet } from '../components/Sheet'
import { useMobileLocale } from '../i18n'
import { disableMobileFreeSolar, mobileFreeSolarBridge } from './freeSolar'
import './FreeSolarParts.css'

/** Where Solar Free stands, followed live; `refresh` asks for today's count once on mount */
export function useFreeSolarStatus(refresh: boolean): FreePartnerStatus {
  const [status, setStatus] = useState<FreePartnerStatus>(FREE_PARTNER_OFF_STATUS)
  // the AI state makes the client after the first paint: follow it once it is there
  const present = mobileFreeSolarBridge() !== undefined
  useEffect(() => {
    const bridge = mobileFreeSolarBridge()
    if (!bridge) return
    let live = true
    const off = bridge.onChanged((next) => {
      if (live) setStatus(next)
    })
    // what is known now first: today's count comes over the network, and until it did the
    // card would offer to turn on what is already on
    const show = (next: FreePartnerStatus) => {
      if (live) setStatus(next)
    }
    void bridge.status().then((now) => {
      show(now)
      if (refresh) return bridge.status(true).then(show)
    })
    return () => {
      live = false
      off()
    }
  }, [refresh, present])
  return status
}

export interface FreeSolarStartSheetProps {
  readonly open: boolean
  /** the start button's label; the terms line names the same button */
  readonly button: string
  readonly onClose: () => void
  /** Solar Free is on and in use */
  readonly onStarted: () => void
}

/**
 * What the person sees before Solar Free is turned on: the notice and the two
 * optional boxes scroll, the terms line and the start button stay below them.
 * Nothing is sent before the button is pressed; closing the sheet while it is
 * starting takes the press back.
 */
export function FreeSolarStartSheet({
  open,
  button,
  onClose,
  onStarted,
}: FreeSolarStartSheetProps) {
  const { t, lang } = useMobileLocale()
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState<FreePartnerStopCode | null>(null)
  const attemptRef = useRef(0)
  const bridge = open ? mobileFreeSolarBridge() : undefined

  const close = useCallback(() => {
    if (starting) {
      attemptRef.current += 1
      setStarting(false)
      void disableMobileFreeSolar()
    }
    setFailed(null)
    onClose()
  }, [starting, onClose])

  if (!bridge) return null

  const start = async () => {
    const attempt = ++attemptRef.current
    setFailed(null)
    setStarting(true)
    const result = await bridge.enable()
    if (attempt !== attemptRef.current) return
    setStarting(false)
    if (result.ok) onStarted()
    else setFailed(result.code)
  }

  const sheet = (
    <Sheet
      open={open}
      title={aiSubscriptionText(lang, 'freeSolarStartTitle')}
      closeLabel={t('cancel')}
      onClose={close}
      initialDetent="large"
      testId="free-solar-start-sheet"
    >
      <div className="m-free-solar-sheet">
        <p className="m-free-solar-desc">{aiSubscriptionText(lang, 'freeSolarStartBody')}</p>
        {/* near the top, so it is read without scrolling and the foot stays short */}
        <FreeSolarAgeLine lang={lang} />
        <div className="ai-sub-start-terms">
          <FreeSolarNotice lang={lang} bridge={bridge} />
          <FreeSolarConsent lang={lang} bridge={bridge} disabled={starting} driveNote={false} />
        </div>
        <StickyActions>
          {failed && (
            <p className="m-free-solar-problem" role="alert" data-testid="free-solar-start-failed">
              {freeSolarStopText(lang, failed)}
            </p>
          )}
          <FreeSolarTermsLine lang={lang} bridge={bridge} button={button} />
          <Button
            variant="primary"
            wide
            busy={starting}
            busyLabel={aiSubscriptionText(lang, 'freeSolarStarting')}
            onClick={() => void start()}
            data-testid="free-solar-start"
          >
            {button}
          </Button>
        </StickyActions>
      </div>
    </Sheet>
  )
  return typeof document === 'undefined' ? sheet : createPortal(sheet, document.body)
}

/** The line under Solar Free's name: why it stopped, or what is left of today. */
function statusLine(
  lang: Parameters<typeof aiSubscriptionText>[0],
  status: FreePartnerStatus,
): { readonly text: string; readonly problem: boolean } | null {
  const stop = status.on ? status.stopped : undefined
  if (stop) {
    const until = stop.until !== undefined ? formatAiResetTime(lang, stop.until) : undefined
    return { text: freeSolarStopText(lang, stop.code, until), problem: true }
  }
  if (!status.quota) return null
  return {
    text: aiSubscriptionText(lang, 'freeSolarQuotaLine', {
      remaining: status.quota.remaining,
      limit: status.quota.limit,
    }),
    problem: false,
  }
}

export interface FreeSolarCardProps {
  /** the group's title */
  readonly heading: string
  /** Solar Free is the AI in use */
  readonly inUse: boolean
  /** Opens its own page ({@link FreeSolarDetail}) */
  readonly onOpen: () => void
}

/**
 * The free group, first in Settings → AI connections. Off: what Solar Free is
 * and [Turn on], which opens the start sheet. On: one row with today's count
 * that opens its own page.
 */
export function FreeSolarCard({ heading, inUse, onOpen }: FreeSolarCardProps) {
  const { lang } = useMobileLocale()
  const status = useFreeSolarStatus(true)
  const [startOpen, setStartOpen] = useState(false)
  const closeStart = useCallback(() => setStartOpen(false), [])
  const bridge = mobileFreeSolarBridge()
  if (!bridge) return null
  const text = (key: Parameters<typeof aiSubscriptionText>[1]) => aiSubscriptionText(lang, key)
  const line = statusLine(lang, status)

  return (
    <section
      className="ds-settings-group"
      data-testid="settings-free-solar"
      data-state={status.on ? 'on' : 'off'}
    >
      <h2 className="mobile-section-heading">{heading}</h2>
      {status.on ? (
        <div className="mobile-set-card">
          <ListRow
            variant="settings"
            title={
              <span className="m-free-solar-head">
                {FREE_SOLAR_NAME}
                <span
                  className={inUse ? 'mobile-badge mobile-badge-ok' : 'mobile-badge'}
                  data-testid="free-solar-state"
                >
                  {text(inUse ? 'freeSolarStatusInUse' : 'freeSolarStatusOn')}
                </span>
              </span>
            }
            subtitle={
              line && (
                <span
                  className={line.problem ? 'm-free-solar-problem' : undefined}
                  data-testid={line.problem ? 'free-solar-problem' : 'free-solar-quota'}
                >
                  {line.text}
                </span>
              )
            }
            trailing={<IconChevronRight size={iconPx('m')} className="mobile-chevron" />}
            onPress={onOpen}
            testId="settings-open-solar"
          />
        </div>
      ) : (
        <div className="mobile-card m-free-solar">
          <span className="m-free-solar-name">{FREE_SOLAR_NAME}</span>
          <p className="m-free-solar-desc">{text('freeSolarDesc')}</p>
          <p className="m-free-solar-by">{text('freeSolarProvidedBy')}</p>
          <div className="m-free-solar-actions">
            <Button
              variant="primary"
              onClick={() => setStartOpen(true)}
              data-testid="free-solar-turn-on"
            >
              {text('freeSolarTurnOn')}
            </Button>
          </div>
        </div>
      )}
      <FreeSolarStartSheet
        open={startOpen}
        button={text('freeSolarTurnOn')}
        onClose={closeStart}
        onStarted={closeStart}
      />
    </section>
  )
}

export interface FreeSolarDetailProps {
  /** Solar Free is the AI in use */
  readonly inUse: boolean
  readonly onUse: () => void
}

/**
 * Solar Free's own page, once it is on: what is left today, the folded notice,
 * the two optional boxes and [Turn off]; [Use] while another AI is in use.
 */
export function FreeSolarDetail({ inUse, onUse }: FreeSolarDetailProps) {
  const { t, lang } = useMobileLocale()
  const status = useFreeSolarStatus(false)
  const bridge = mobileFreeSolarBridge()
  if (!bridge || !status.on) return null
  const text = (key: Parameters<typeof aiSubscriptionText>[1]) => aiSubscriptionText(lang, key)
  const line = statusLine(lang, status)

  return (
    <div className="m-free-solar-page" data-testid="free-solar-detail">
      <div className="m-free-solar-today">
        {line &&
          (line.problem ? (
            <p className="m-free-solar-problem" role="alert">
              {line.text}
            </p>
          ) : (
            <p className="m-free-solar-left">{line.text}</p>
          ))}
        <p className="m-free-solar-desc">{text('freeSolarProvidedBy')}</p>
        {!inUse && (
          <div className="m-free-solar-actions">
            <Button variant="secondary" onClick={onUse} data-testid="free-solar-use">
              {t('aiCustomUse')}
            </Button>
          </div>
        )}
      </div>
      <div className="mobile-card m-free-solar">
        <FreeSolarNotice lang={lang} bridge={bridge} folded />
      </div>
      <div className="mobile-card m-free-solar">
        <FreeSolarConsent lang={lang} bridge={bridge} driveNote={false} />
      </div>
      <div className="m-free-solar-actions">
        <Button
          variant="danger"
          onClick={() => void disableMobileFreeSolar()}
          data-testid="free-solar-turn-off"
        >
          {text('freeSolarTurnOff')}
        </Button>
      </div>
    </div>
  )
}
