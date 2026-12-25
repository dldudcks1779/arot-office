/**
 * Korean postposition (조사) agreement helper for pseudonym restoration.
 *
 * When a model writes `{{성명1}}은` and the vault restores `김민수` (no final consonant,
 * 받침 없음), the particle should become `는` (`김민수는`). When it restores `김가람`
 * (has final consonant, 받침 있음), it stays `은` (`김가람은`). For `으로/로`, a `ㄹ`
 * final consonant behaves like no final consonant (`서울로`, not `서울으로`).
 */

const HANGUL_BASE = 0xac00
const HANGUL_END = 0xd7a3
/** Final consonant index of ㄹ (rieul) in Unicode Hangul Syllables (0..27). */
const JONGSEONG_RIEUL = 8

/** Digits 0..9 final consonant status in Sino-Korean pronunciation (영,일,이,삼,사,오,육,칠,팔,구). */
const DIGIT_HAS_CODA: Record<string, { coda: boolean; rieul: boolean }> = {
  '0': { coda: true, rieul: false }, // 영
  '1': { coda: true, rieul: true }, // 일
  '2': { coda: false, rieul: false }, // 이
  '3': { coda: true, rieul: false }, // 삼
  '4': { coda: false, rieul: false }, // 사
  '5': { coda: false, rieul: false }, // 오
  '6': { coda: true, rieul: false }, // 육
  '7': { coda: true, rieul: true }, // 칠
  '8': { coda: true, rieul: true }, // 팔
  '9': { coda: false, rieul: false }, // 구
}

/** Determine whether the final spoken syllable of `word` ends in a coda (받침) or ㄹ. */
export function codaOf(word: string): { hasCoda: boolean; isRieul: boolean } | null {
  const trimmed = word.replace(/[\s"'”’)\]}.,!?]+$/g, '')
  if (!trimmed) return null
  const last = trimmed[trimmed.length - 1]
  if (!last) return null
  const code = last.charCodeAt(0)

  if (code >= HANGUL_BASE && code <= HANGUL_END) {
    const jong = (code - HANGUL_BASE) % 28
    return { hasCoda: jong !== 0, isRieul: jong === JONGSEONG_RIEUL }
  }
  const digitInfo = DIGIT_HAS_CODA[last]
  if (digitInfo) {
    return { hasCoda: digitInfo.coda, isRieul: digitInfo.rieul }
  }
  if (/[A-Za-z]/.test(last)) {
    const up = last.toUpperCase()
    // Letter names ending with coda in Korean reading: L(엘), M(엠), N(엔), R(알)
    if (up === 'L' || up === 'R') return { hasCoda: true, isRieul: true }
    if (up === 'M' || up === 'N') return { hasCoda: true, isRieul: false }
    return { hasCoda: false, isRieul: false }
  }
  return null
}

type ParticlePair = {
  /** form after coda (받침 있음) */
  withCoda: string
  /** form after vowel (받침 없음) */
  withoutCoda: string
  /** true for 으로/로 where ㄹ takes `withoutCoda` */
  rieulAsVowel?: boolean
}

const PARTICLE_PAIRS: readonly ParticlePair[] = [
  { withCoda: '으로', withoutCoda: '로', rieulAsVowel: true },
  { withCoda: '으로서', withoutCoda: '로서', rieulAsVowel: true },
  { withCoda: '으로써', withoutCoda: '로써', rieulAsVowel: true },
  { withCoda: '으로부터', withoutCoda: '로부터', rieulAsVowel: true },
  { withCoda: '이나', withoutCoda: '나' },
  { withCoda: '이랑', withoutCoda: '랑' },
  { withCoda: '이며', withoutCoda: '며' },
  { withCoda: '이든', withoutCoda: '든' },
  { withCoda: '은', withoutCoda: '는' },
  { withCoda: '이', withoutCoda: '가' },
  { withCoda: '을', withoutCoda: '를' },
  { withCoda: '과', withoutCoda: '와' },
  { withCoda: '아', withoutCoda: '야' },
]

// Match longest particles first, only when followed by whitespace, punctuation, or end
const PARTICLE_RE =
  /^(으로부터|으로서|으로써|으로|로부터|로서|로써|로|이나|이랑|이며|이든|은|는|이|가|을|를|과|와|아|야|나|랑|며|든)(?=[\s.,;:!?)\]}"'”’]|$)/

/**
 * Adjust a Korean postposition immediately following a restored word.
 * Returns `{ word, suffix }` where `suffix` has its leading particle adjusted if applicable.
 */
export function adjustFollowingParticle(word: string, suffix: string): string {
  const m = suffix.match(PARTICLE_RE)
  if (!m) return suffix
  const found = m[1]
  if (!found) return suffix
  const coda = codaOf(word)
  if (!coda) return suffix

  const pair = PARTICLE_PAIRS.find((p) => p.withCoda === found || p.withoutCoda === found)
  if (!pair) return suffix

  const useVowelForm = !coda.hasCoda || (pair.rieulAsVowel === true && coda.isRieul)
  const wanted = useVowelForm ? pair.withoutCoda : pair.withCoda
  if (wanted === found) return suffix
  return wanted + suffix.slice(found.length)
}
