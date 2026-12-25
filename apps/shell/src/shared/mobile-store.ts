// Where to get the phone and tablet app (decisions 0231, 0256). Two stores carry
// it: the App Store and Google Play. Each store's picture and button appear only
// where that store offers the app. The home card is shown until it is closed or
// a store button is used; the Settings → About row stays. Nothing is fetched:
// the addresses and the QR pictures ship with the app, and a store opens in the
// browser only when the person presses its button.

export type MobileStoreId = 'appStore' | 'play'

/** no country in the App Store address: Apple sends each person to their own store */
export const MOBILE_STORE_URLS: Readonly<Record<MobileStoreId, string>> = {
  appStore: 'https://apps.apple.com/app/id6840882729',
  play: 'https://play.google.com/store/apps/details?id=com.ieumoffice.mobile',
}

/**
 * `mobileStoreNoticeSeenV2` in userData/app-settings.json: true once the home
 * card is done with. A new key when Android joined: the first card
 * (`mobileStoreNoticeSeen`) only told of iPhone and iPad.
 */
export const MOBILE_STORE_NOTICE_KEY = 'mobileStoreNoticeSeenV2'

/** regions (ISO 3166-1 alpha-2) where the store does not offer the app */
const NOT_OFFERED: Readonly<Record<MobileStoreId, readonly string[]>> = {
  appStore: ['CN', 'FR'],
  play: ['CN'],
}

/** UI languages that stand in for the region when the OS reports none */
const FALLBACK_REGIONS: Readonly<Record<string, string>> = { zh: 'CN', fr: 'FR' }

export const MOBILE_STORE_CHANNELS = {
  get: 'mobile-store:get',
  open: 'mobile-store:open',
  dismiss: 'mobile-store:dismiss',
} as const

export interface MobileStoreState {
  /** the stores that can install the app here; the About row shows when there is one */
  stores: readonly MobileStoreId[]
  /** show the home card */
  noticeDue: boolean
}

/** home's bridge (`window.aiOfficeMobileStore`) */
export interface MobileStoreApi {
  get(): Promise<MobileStoreState>
  /** open that store's page in the browser; the home card is done with */
  open(store: MobileStoreId): Promise<void>
  /** close the home card for good */
  dismiss(): Promise<void>
}

const STORE_IDS: readonly MobileStoreId[] = ['appStore', 'play']

export function isMobileStoreId(value: unknown): value is MobileStoreId {
  return STORE_IDS.includes(value as MobileStoreId)
}

/**
 * The stores that offer the app to this person. The OS region decides
 * (`app.getLocaleCountryCode()`); when the OS reports none, the UI language
 * stands in for the regions that are left out.
 */
export function mobileStoresOffered(country: string, lang: string): readonly MobileStoreId[] {
  const region = country.trim().toUpperCase() || (FALLBACK_REGIONS[lang] ?? '')
  return STORE_IDS.filter((store) => !NOT_OFFERED[store].includes(region))
}

export function mobileStoreState(country: string, lang: string, seen: unknown): MobileStoreState {
  const stores = mobileStoresOffered(country, lang)
  return { stores, noticeDue: stores.length > 0 && seen !== true }
}

/** Read whatever the bridge answered; anything unexpected shows nothing */
export function normalizeMobileStoreState(raw: unknown): MobileStoreState {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const stores = Array.isArray(obj.stores) ? obj.stores.filter(isMobileStoreId) : []
  return { stores, noticeDue: stores.length > 0 && obj.noticeDue === true }
}
