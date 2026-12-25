/** Names in a row, with the Korean particles that depend on how a name ends. */
import type { Lang } from '@genoffice/i18n'

/** Of 0 to 9 as they are read: 영 일 이 삼 사 오 육 칠 팔 구. */
const DIGITS_THAT_CLOSE = '013678'

/** Whether the last syllable ends in a consonant. Null: nobody knows how it is read. */
function closes(name: string): boolean | null {
  const last = name.trim().at(-1) ?? ''
  const syllable = last.charCodeAt(0) - 0xac00
  if (syllable >= 0 && syllable < 11_172) return syllable % 28 !== 0
  return /\d/.test(last) ? DIGITS_THAT_CLOSE.includes(last) : null
}

export function topicOf(name: string): string {
  const closed = closes(name)
  return closed === null ? '은(는)' : closed ? '은' : '는'
}

/** What stands before the name at `i`. */
export function between(names: readonly string[], i: number, lang: Lang): string {
  if (lang !== 'ko') {
    const parts = new Intl.ListFormat(lang).formatToParts([...names])
    return parts.filter(({ type }) => type === 'literal')[i - 1]?.value ?? ', '
  }
  if (names.length > 2) return ', '
  const closed = closes(names[0]!)
  return closed === null ? '와(과) ' : closed ? '과 ' : '와 '
}
