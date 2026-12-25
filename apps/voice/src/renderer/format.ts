import { htmlLang, type Lang } from '@genoffice/i18n'
import type { TFunc } from './i18n/locale'

/** With the digits of the other numbers on the screen, which are Latin in every language. */
const numbers = (lang: Lang, options: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(`${htmlLang(lang)}-u-nu-latn`, options)

/** `386MB`, `1.2GB`: decimal units, as download pages and disks count. */
export function sizeText(bytes: number, lang: Lang): string {
  const [amount, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB']
  const digits = unit === 'GB' && amount < 10 ? 1 : 0
  const shown = numbers(lang, { maximumFractionDigits: digits })
  return `${shown.format(amount)}${unit}`
}

/** The sum as a person adds up the sizes that are shown beside it. */
export const sizeOfAll = (files: readonly { bytes: number }[], lang: Lang): string =>
  sizeText(
    files.reduce((sum, { bytes }) => sum + Math.round(bytes / 1e6) * 1e6, 0),
    lang,
  )

/** `1시간 12분`, `4분`, `35초` */
export function lengthText(ms: number, t: TFunc): string {
  const seconds = Math.round(ms / 1_000)
  if (seconds < 60) return t('seconds', { seconds })
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('minutes', { minutes })
  return t('hoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

/** `22분 47초`: to the second, for somebody who wants to know that all of it is there. */
export function exactLength(ms: number, t: TFunc): string {
  const all = Math.floor(ms / 1_000)
  const [hours, minutes, seconds] = [Math.floor(all / 3_600), Math.floor(all / 60) % 60, all % 60]
  if (hours > 0) return t('allUnits', { hours, minutes, seconds })
  return minutes > 0 ? t('minutesSeconds', { minutes, seconds }) : t('seconds', { seconds })
}

export function languageName(code: string, lang: Lang): string {
  const locale = htmlLang(lang)
  return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
}

export const percentText = (part: number, lang: Lang): string =>
  numbers(lang, { style: 'percent' }).format(part)
