import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LANGS } from '../../../packages/i18n/src/index'
import { productName } from '../../../packages/i18n/src/product'
import {
  SPLASH_MIN_FIRST_MS,
  SPLASH_MIN_MS,
  STARTUP_LANG_KEY,
  STARTUP_THEME_KEY,
} from '../src/renderer/startup'

export function inlineStartupSplash(html: string): string {
  const icon = readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../native-config/android/res/mipmap-xxxhdpi/ic_launcher.png',
    ),
  )
  const defaultName = productName('en')
  const localizedNames = LANGS.map((lang) => [lang, productName(lang)] as const).filter(
    ([, name]) => name !== defaultName,
  )
  return html
    .replaceAll('%MOBILE_PRODUCT_NAME%', defaultName)
    .replace('%MOBILE_STARTUP_LOCALIZED_NAMES%', JSON.stringify(localizedNames))
    .replace('%MOBILE_STARTUP_LANG_KEY%', STARTUP_LANG_KEY)
    .replace('%MOBILE_STARTUP_THEME_KEY%', STARTUP_THEME_KEY)
    .replace('%MOBILE_STARTUP_MIN_MS%', String(SPLASH_MIN_MS))
    .replace('%MOBILE_STARTUP_MIN_FIRST_MS%', String(SPLASH_MIN_FIRST_MS))
    .replace('%MOBILE_STARTUP_ICON%', `data:image/png;base64,${icon.toString('base64')}`)
}
