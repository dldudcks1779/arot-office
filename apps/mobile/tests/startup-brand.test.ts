import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LANGS } from '../../../packages/i18n/src/index'
import { productName } from '../../../packages/i18n/src/product'
import { inlineStartupSplash } from '../config/startupSplash'
import {
  SPLASH_MIN_FIRST_MS,
  SPLASH_MIN_MS,
  STARTUP_LANG_KEY,
  STARTUP_THEME_KEY,
} from '../src/renderer/startup'

const html = inlineStartupSplash(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer/index.html'),
    'utf8',
  ),
)

function bootBrand(language: string, cachedLanguage: string | null, storageBlocked = false) {
  const document = new DOMParser().parseFromString(html, 'text/html')
  const localStorage = {
    getItem(key: string) {
      if (storageBlocked) throw new Error('Storage blocked')
      return key === STARTUP_LANG_KEY ? cachedLanguage : null
    },
  }
  for (const script of document.querySelectorAll('script:not([src])')) {
    const run = new Function('document', 'navigator', 'localStorage', script.textContent ?? '')
    run(document, { language }, localStorage)
  }
  const brand = document.querySelector<HTMLSpanElement>('#launch-product-name')
  return { name: brand?.textContent, lang: brand?.lang }
}

describe('startup product name before the app bundle loads', () => {
  it.each(LANGS)('uses the cached %s language ahead of the browser language', (lang) => {
    const browserLanguage = lang === 'ko' ? 'en-US' : 'ko-KR'
    expect(bootBrand(browserLanguage, lang)).toEqual({
      name: productName(lang),
      lang: lang === 'ko' ? 'ko' : 'en',
    })
  })

  it.each(['ko-KR', 'en-US', 'fr-FR', 'zz-ZZ'])(
    'uses the browser locale %s without a cache',
    (lang) => {
      expect(bootBrand(lang, null)).toEqual({
        name: productName(lang),
        lang: lang === 'ko-KR' ? 'ko' : 'en',
      })
    },
  )

  it('uses the browser language even when storage is blocked', () => {
    expect(bootBrand('ko-KR', 'en', true)).toEqual({ name: productName('ko'), lang: 'ko' })
  })
})

describe('startup splash minimum time', () => {
  function bootMinimum(theme: string | null, storageBlocked = false) {
    const document = new DOMParser().parseFromString(html, 'text/html')
    const localStorage = {
      getItem(key: string) {
        if (storageBlocked) throw new Error('Storage blocked')
        return key === STARTUP_THEME_KEY ? theme : null
      },
    }
    for (const script of document.querySelectorAll('script:not([src])')) {
      const run = new Function('document', 'navigator', 'localStorage', script.textContent ?? '')
      run(document, { language: 'ko-KR' }, localStorage)
    }
    return Number(document.documentElement.dataset.launchMinMs)
  }

  it('is longer on the first launch, before any startup theme is remembered', () => {
    expect(bootMinimum(null)).toBe(SPLASH_MIN_FIRST_MS)
  })

  it.each(['light', 'dark', 'system'])('is the usual time once %s is remembered', (theme) => {
    expect(bootMinimum(theme)).toBe(SPLASH_MIN_MS)
  })

  it('is the usual time when storage is blocked', () => {
    expect(bootMinimum(null, true)).toBe(SPLASH_MIN_MS)
  })

  it('animates the brand only without reduced motion', () => {
    expect(html).toMatch(/\.launch-brand img \{\s*animation: launch-icon/)
    expect(html).toMatch(/#launch-product-name \{\s*animation: launch-name/)
    expect(html).toMatch(
      /prefers-reduced-motion: reduce\)[\s\S]*\.launch-brand img,\s*#launch-product-name \{\s*animation: none/,
    )
  })
})
