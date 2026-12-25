import { htmlLang, type Lang, type Params } from '@genoffice/i18n'
import type { MobileStringKey } from '../../i18n/strings'

export type Say = (key: MobileStringKey, params?: Params) => string

/** `120KB`, `386MB`, `1.2GB`: decimal units, as download pages and phones count. */
export function sizeText(bytes: number, lang: Lang): string {
  const [amount, unit] =
    bytes >= 1e9
      ? [bytes / 1e9, 'GB']
      : bytes >= 1e6
        ? [bytes / 1e6, 'MB']
        : [Math.ceil(bytes / 1e3), 'KB']
  const shown = new Intl.NumberFormat(htmlLang(lang), {
    maximumFractionDigits: unit === 'GB' && amount < 10 ? 1 : 0,
  })
  return `${shown.format(amount)}${unit}`
}

/** `1시간 12분`, `4분`, `35초` */
export function lengthText(ms: number, t: Say): string {
  const seconds = Math.round(ms / 1_000)
  if (seconds < 60) return t('voiceSeconds', { seconds })
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('voiceMinutes', { minutes })
  return t('voiceHoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

export function languageName(code: string, lang: Lang): string {
  return new Intl.DisplayNames([htmlLang(lang)], { type: 'language' }).of(code) ?? code
}

export const percentText = (part: number, lang: Lang): string =>
  new Intl.NumberFormat(htmlLang(lang), { style: 'percent' }).format(part)

/** 0 to 1. Nothing is known yet while the whole is 0. */
export const partOf = (done: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(1, done / whole)) : 0
