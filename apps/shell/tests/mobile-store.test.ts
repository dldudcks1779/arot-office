import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import {
  isMobileStoreId,
  MOBILE_STORE_NOTICE_KEY,
  MOBILE_STORE_URLS,
  mobileStoresOffered,
  mobileStoreState,
  normalizeMobileStoreState,
} from '../src/shared/mobile-store'
import { mobileStoreStrings } from '../src/renderer/src/i18n/strings-mobile-store'

const BOTH = ['appStore', 'play']

describe('mobileStoresOffered', () => {
  it('follows the OS region when there is one', () => {
    expect(mobileStoresOffered('KR', 'en')).toEqual(BOTH)
    expect(mobileStoresOffered('us', 'zh')).toEqual(BOTH)
    expect(mobileStoresOffered('FR', 'en')).toEqual(['play'])
    expect(mobileStoresOffered('CN', 'ko')).toEqual([])
  })

  it('lets the UI language stand in for the left-out regions when the OS reports none', () => {
    expect(mobileStoresOffered('', 'ko')).toEqual(BOTH)
    expect(mobileStoresOffered('  ', 'en')).toEqual(BOTH)
    expect(mobileStoresOffered('', 'fr')).toEqual(['play'])
    expect(mobileStoresOffered('', 'zh')).toEqual([])
    expect(mobileStoresOffered('', 'zh-TW')).toEqual(BOTH)
  })
})

describe('mobileStoreState', () => {
  it('shows the home card until it is done with, and the About row always', () => {
    expect(mobileStoreState('KR', 'ko', undefined)).toEqual({ stores: BOTH, noticeDue: true })
    expect(mobileStoreState('KR', 'ko', true)).toEqual({ stores: BOTH, noticeDue: false })
    expect(mobileStoreState('KR', 'ko', 'yes')).toEqual({ stores: BOTH, noticeDue: true })
  })

  it('shows nothing where no store offers the app', () => {
    expect(mobileStoreState('CN', 'ko', undefined)).toEqual({ stores: [], noticeDue: false })
  })

  it('asks under a new key, so people who closed the iPhone card hear of Android', () => {
    expect(MOBILE_STORE_NOTICE_KEY).toBe('mobileStoreNoticeSeenV2')
  })
})

describe('normalizeMobileStoreState', () => {
  it('hides everything for an unexpected answer', () => {
    expect(normalizeMobileStoreState(null)).toEqual({ stores: [], noticeDue: false })
    expect(normalizeMobileStoreState({ noticeDue: true })).toEqual({ stores: [], noticeDue: false })
    expect(normalizeMobileStoreState({ stores: ['play', 'x', 1], noticeDue: true })).toEqual({
      stores: ['play'],
      noticeDue: true,
    })
  })
})

describe('store addresses and QR pictures', () => {
  it('points at both stores over https, without a country', () => {
    expect(MOBILE_STORE_URLS.appStore).toMatch(/^https:\/\/apps\.apple\.com\/app\/id\d+$/)
    expect(MOBILE_STORE_URLS.play).toBe(
      'https://play.google.com/store/apps/details?id=com.ieumoffice.mobile',
    )
    expect(isMobileStoreId('play')).toBe(true)
    expect(isMobileStoreId('https://example.com')).toBe(false)
  })

  it.each(['mobile-app-store-qr.svg', 'mobile-google-play-qr.svg'])(
    'ships %s with its own white ground',
    (name) => {
      const svg = readFileSync(join(__dirname, '../src/renderer/src/assets', name), 'utf8')
      expect(svg).toMatch(/^<svg /)
      expect(svg).toContain('fill="#ffffff"')
    },
  )
})

describe('mobile store strings', () => {
  it('has every language', () => {
    expect(Object.keys(mobileStoreStrings).sort()).toEqual([...LANGS].sort())
  })
})
