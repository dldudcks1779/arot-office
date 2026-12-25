const IGNORED_END_RES: Record<string, RegExp> = {
  title: /<\/title\s*>/gi,
  script: /<\/script\s*>/gi,
  style: /<\/style\s*>/gi,
  template: /<\/template\s*>/gi,
  noscript: /<\/noscript\s*>/gi,
}

const IGNORED_START_RE = /<(title|script|style|template|noscript)(?=[\s>])/iy
const MEDIA_START_RE = /<(?:img|svg|video|audio|canvas|iframe|picture|object|embed)\b/iy
const NBSP_RE = /&nbsp;|&#160;/iy

/**
 * Whether a `<` followed by this character opens markup. The browser reads one as a tag, a
 * comment or a declaration only before a letter, `/`, `!` or `?`; before anything else, or at
 * the end of the file, it is the character itself and the page shows it.
 */
function opensMarkup(next: number): boolean {
  return (
    (next >= 97 && next <= 122) /* a-z */ ||
    (next >= 65 && next <= 90) /* A-Z */ ||
    next === 47 /* / */ ||
    next === 33 /* ! */ ||
    next === 63 /* ? */
  )
}

/**
 * True when the page has nothing visible yet: no body text and no media, so the AI
 * panel offers generation instead of edits. Scans forward without allocating
 * full-document regex copies and exits immediately on the first visible content.
 */
export function isDocEmpty(text: string): boolean {
  const len = text.length
  let i = 0
  while (i < len) {
    const ch = text.charCodeAt(i)
    if (ch === 60 /* < */) {
      // `<<img src=a.png>` is a visible `<` and then a picture, not one long tag
      if (!opensMarkup(text.charCodeAt(i + 1))) return false
      if (text.startsWith('<!--', i)) {
        const end = text.indexOf('-->', i + 4)
        if (end >= 0) {
          i = end + 3
          continue
        }
      }
      IGNORED_START_RE.lastIndex = i
      const ign = IGNORED_START_RE.exec(text)
      if (ign) {
        const openEnd = text.indexOf('>', IGNORED_START_RE.lastIndex)
        if (openEnd >= 0) {
          const endRe = IGNORED_END_RES[ign[1]!.toLowerCase()]!
          endRe.lastIndex = openEnd + 1
          const closeMatch = endRe.exec(text)
          if (closeMatch) {
            i = closeMatch.index + closeMatch[0].length
            continue
          }
        }
      }
      MEDIA_START_RE.lastIndex = i
      if (MEDIA_START_RE.test(text)) return false
      const gt = text.indexOf('>', i + 1)
      if (gt >= 0) {
        i = gt + 1
        continue
      }
      // Unclosed `<` at EOF counts as visible text once non-whitespace
      return false
    }
    if (ch === 38 /* & */) {
      NBSP_RE.lastIndex = i
      const m = NBSP_RE.exec(text)
      if (m) {
        i += m[0].length
        continue
      }
      return false
    }
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12 || /\s/.test(text[i]!)) {
      i++
      continue
    }
    return false
  }
  return true
}
