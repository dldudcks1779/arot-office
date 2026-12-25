import { useCallback, useEffect, useState } from 'react'
import appStoreQrUrl from './assets/mobile-app-store-qr.svg'
import playQrUrl from './assets/mobile-google-play-qr.svg'
import { useI18n } from './locale'
import { mobileStoreText } from './i18n/strings-mobile-store'
import type { MobileStoreApi, MobileStoreId, MobileStoreState } from '../../shared/mobile-store'
import './mobile-store.css'

// Where to get the phone app (decisions 0231, 0256). The home card shows until it
// is closed or a store button is used; the Settings → About row stays. Each store
// appears only where it offers the app. A QR picture encodes its store's address
// and ships with the app.

declare global {
  interface Window {
    aiOfficeMobileStore?: MobileStoreApi
  }
}

const HIDDEN: MobileStoreState = { stores: [], noticeDue: false }

const STORES = {
  appStore: { qr: appStoreQrUrl, alt: 'mobileStoreQrAlt', open: 'mobileStoreOpen' },
  play: { qr: playQrUrl, alt: 'mobileStoreQrAltPlay', open: 'mobileStoreOpenPlay' },
} as const

function useMobileStore() {
  const { lang } = useI18n()
  const [state, setState] = useState<MobileStoreState>(HIDDEN)

  // the language can stand in for the OS region, so a change asks again
  useEffect(() => {
    let alive = true
    void window.aiOfficeMobileStore
      ?.get()
      .then((next) => {
        if (alive) setState(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [lang])

  const open = useCallback((store: MobileStoreId) => {
    setState((s) => ({ ...s, noticeDue: false }))
    void window.aiOfficeMobileStore?.open(store).catch(() => {})
  }, [])

  const dismiss = useCallback(() => {
    setState((s) => ({ ...s, noticeDue: false }))
    void window.aiOfficeMobileStore?.dismiss().catch(() => {})
  }, [])

  return { lang, state, open, dismiss }
}

interface StoreLinksProps {
  stores: readonly MobileStoreId[]
  buttonClass: string
  onOpen: (store: MobileStoreId) => void
}

/** One QR picture with its button under it for each store */
function StoreLinks({ stores, buttonClass, onOpen }: StoreLinksProps) {
  const { lang } = useI18n()
  return (
    <div className="mobile-store-links">
      {stores.map((store) => (
        <div key={store} className="mobile-store-link">
          <img
            className="mobile-store-qr"
            src={STORES[store].qr}
            alt={mobileStoreText(lang, STORES[store].alt)}
            width={72}
            height={72}
          />
          <button type="button" className={buttonClass} onClick={() => onOpen(store)}>
            {mobileStoreText(lang, STORES[store].open)}
          </button>
        </div>
      ))}
    </div>
  )
}

/** Home: one row under the new-document tiles */
export function MobileStoreHomeCard() {
  const { lang, state, open, dismiss } = useMobileStore()
  if (!state.noticeDue) return null
  const title = mobileStoreText(lang, 'mobileStoreCardTitle')
  return (
    <section className="mobile-store-card" aria-label={title} data-testid="home-mobile-store">
      <div className="mobile-store-text">
        <div className="mobile-store-title">{title}</div>
        <div className="mobile-store-body">{mobileStoreText(lang, 'mobileStoreCardBody')}</div>
      </div>
      <StoreLinks
        stores={state.stores}
        buttonClass="btn btn-secondary mobile-store-open"
        onOpen={open}
      />
      <button
        type="button"
        className="mobile-store-close"
        aria-label={mobileStoreText(lang, 'mobileStoreDismiss')}
        title={mobileStoreText(lang, 'mobileStoreDismiss')}
        onClick={dismiss}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M4 4l8 8M12 4l-8 8"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </section>
  )
}

/** Settings → About: stays after the home card is closed */
export function MobileStoreAboutRow() {
  const { lang, state, open } = useMobileStore()
  if (state.stores.length === 0) return null
  return (
    <div className="set-field mobile-store-about">
      <div className="set-field-text">
        <div className="set-field-stack">
          <div className="set-field-label">{mobileStoreText(lang, 'mobileStoreAboutLabel')}</div>
          <div className="set-field-desc">{mobileStoreText(lang, 'mobileStoreAboutDesc')}</div>
        </div>
      </div>
      <StoreLinks stores={state.stores} buttonClass="set-btn" onOpen={open} />
    </div>
  )
}
