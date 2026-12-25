const MEGABYTE = 1024 * 1024

export function fileSizeText(bytes: number, lang: string): string {
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 })
  return bytes >= MEGABYTE
    ? `${number.format(bytes / MEGABYTE)} MB`
    : `${number.format(bytes / 1024)} KB`
}
