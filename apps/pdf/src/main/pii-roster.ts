/**
 * Where the names on the person's roster appear in a page's text (decision 0243).
 *
 * The shared detector only reads a roster entry as an exact substring. Two shapes real
 * Korean documents are full of slip past that, and this module adds them:
 *
 *  - a name broken by the layout: `김하⏎늘` in a narrow table cell, `김 하 늘` in a form;
 *  - a name without its surname in running text: `하늘이는 …`, `민수가 …`.
 *
 * The second one collides with ordinary words (`지원을 받아`, `하늘이 맑다`), so every hit
 * here that is not a plain exact match is `weak` (the review table asks for a look), and
 * one that reads just as well as an ordinary word is `doubtful`: it is listed, but not
 * ticked for the person.
 *
 * Pure text in, spans out: no PDF, no network, no AI. Spans never overlap.
 */

export interface RosterSpan {
  start: number
  end: number
  /** The name as the roster means it: no line break, no layout spaces. */
  term: string
  /** Not an exact match of the whole entry; the person should look. */
  weak: boolean
  /** Reads as an ordinary word too: listed, but left unticked. */
  doubtful: boolean
  /** The surname was not there; `term` is the given name only. */
  givenName: boolean
}

const HANGUL = /[가-힣]/
const ALL_HANGUL = /^[가-힣]+$/

const COMPOUND_SURNAMES = new Set(['남궁', '황보', '제갈', '사공', '선우', '서문', '독고', '동방'])

const SURNAMES = new Set(
  '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구라나진민지엄원채천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감음빈동온호범좌팽승간상시갈단',
)

/**
 * Given names that are everyday words as well. With only an ordinary particle after it
 * (`지원을`, `하늘이`) such a hit cannot be told from the word, so it starts unticked.
 * A name missing from this list errs the safe way: its hits start ticked.
 */
const COMMON_WORDS = new Set(
  (
    '가람 가온 가을 가치 강산 겨울 경기 경주 고은 공주 구름 기쁨 기린 나라 나래 나무 노을 누리 다운 다정 단비 ' +
    '대한 도리 동기 동아 동화 마루 미래 미소 미정 민주 바다 바람 별이 보람 보라 보배 보통 사랑 산들 상수 상아 상황 ' +
    '새벽 새봄 선정 선의 성실 성장 세계 세상 소라 소리 소망 소원 소유 소중 송이 수정 수지 수영 슬기 시원 신비 ' +
    '아름 안정 여름 여울 연기 연수 영상 영원 영화 예술 예지 우리 우정 우주 우수 유리 유지 윤리 은하 은혜 의지 이슬 ' +
    '인성 자연 자유 장미 재정 정도 정리 정상 정수 정원 정의 조화 주도 주연 주의 주인 주장 지구 지도 지성 지수 지원 ' +
    '지정 지혜 진리 진술 진실 진주 진행 참여 찬성 초롱 초원 태양 평화 하나 하늘 하루 한글 한길 한마음 해양 향기 ' +
    '현상 현실 현장 현재 형성 혜성 호수 화해 효과 희망 희수'
  ).split(' '),
)

/** Surnames that are not a word on their own, so `김 하늘` is a name even for `하늘`. */
const PLAIN_SURNAMES = new Set('김박최황권홍윤임송류곽백엄채강서심')

/** Particles and endings that follow a noun; a name may take up to three of them. */
const PARTICLE =
  '(?:으로부터|로부터|으로서|로서|으로써|로써|에게서|에게|한테서|한테|께서|께|이라는|라는|이라고|라고|이라도|라도|이라면|라면|이라|이나|이랑|이며|이든|이고|이지만|지만|이다|입니다|이었다|였다|이었고|였고|인데|인|으로|처럼|보다|부터|까지|마저|조차|밖에|뿐|하고|랑|나|며|든|고|은|는|이|가|을|를|과|와|의|도|만|로|들|네)'
const HONORIFIC = '(?:학생|선생님|어린이|님|씨|군|양)'
const NAME_TAIL = new RegExp(`^${HONORIFIC}?${PARTICLE}{0,3}$`)

/** `하늘이는`, `하늘이를`: the extra 이 only follows a person's name. */
const PET_NAME_TAIL =
  /^이(?:는|가|를|의|와|도|만|에게|에게서|에게는|에게도|한테|한테서|한테는|하고|처럼|보다|네)(?:는|도|만|의)?$/
/** `지원 씨가`: the honorific stands apart from the name. */
const SPACED_HONORIFIC = new RegExp(`^[ \\t]{1,2}씨${PARTICLE}{0,2}(?![가-힣])`)
const PERSON_TAIL = new RegExp(`^(?:씨|님)${PARTICLE}{0,2}$`)

const hasCoda = (word: string): boolean => {
  const code = word.charCodeAt(word.length - 1)
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0
}

type Tail = 'person' | 'plain' | 'unknown'

/** Does this Hangul run after a name read like a name's, a noun's, or another word? */
function readTail(run: string, name: string): Tail {
  if (run === '') return 'plain'
  if (PERSON_TAIL.test(run)) return 'person'
  if (hasCoda(name) && (run === '아' || PET_NAME_TAIL.test(run))) return 'person'
  if (!hasCoda(name) && run === '야') return 'plain'
  return NAME_TAIL.test(run) ? 'plain' : 'unknown'
}

/**
 * What follows a name. Korean text wraps inside words, so a particle can be cut as well
 * (`하늘이에⏎게`): the run is read as it stands and joined with the next line, and the
 * reading that fits a name better wins.
 */
function tailOf(text: string, end: number, name: string): Tail {
  const rest = /^([가-힣]*)(?:[^\S\r\n]*(?:\r\n|\r|\n)[^\S\r\n]*([가-힣]*))?/.exec(
    text.slice(end, end + 40),
  )!
  const run = rest[1]!
  if (run === '' && SPACED_HONORIFIC.test(text.slice(end, end + 12))) return 'person'
  const readings = [readTail(run, name)]
  if (rest[2]) readings.push(readTail(run + rest[2], name))
  return readings.includes('person') ? 'person' : readings.includes('plain') ? 'plain' : 'unknown'
}

const followsHangul = (text: string, start: number): boolean =>
  start > 0 && HANGUL.test(text[start - 1]!)

/**
 * Words a form or a sentence puts right after 보호자, 성명 or 이름 (`보호자 연락처`,
 * `보호자 상담을 …`). On its own, or as a longer form label, such a word is no name.
 */
const LABEL_FOLLOWERS =
  '가정|가족|거주|공개|공지|관계|관심|교육|권한|귀하|기록|기재|날인|내용|대상|대리|도움|도장|동반|동의|면담|명단|모두|모름|모임|목록|문의|미상|민원|방문|배부|변경|보관|본인|부담|부재|비공개|사인|사항|상담|생략|서류|서면|서명|설명|성명|성함|승낙|신고|신분|신청|안내|없이|여부|역할|연락|열람|외출|요구|요청|유무|의견|의뢰|이름|이메일|이해|인적|입력|작성|전달|전송|전화|정보|제공|제출|조사|주소|주민|지도|지원|직업|직장|진술|질문|참관|참석|참여|총회|출석|칸에|통보|통지|통화|협력|협의|협조|확인|회신|회의|휴대|희망'
const LABEL_WORD = new RegExp(
  `^(?:${LABEL_FOLLOWERS})(?:란|서|처|번호|여부|사항|내용|동의|전화|폰)?$`,
)
const LABEL_WORD_WITH_PARTICLE = new RegExp(
  `^((?:${LABEL_FOLLOWERS})(?:란|서|처|번호)?)(${PARTICLE}{1,2})$`,
)

/** Whether `은`/`는` and the like take the form this noun needs. */
function particleFits(noun: string, particle: string): boolean {
  if (/^(?:은|이|을|과)/.test(particle)) return hasCoda(noun)
  if (/^(?:는|가|를|와)/.test(particle)) return !hasCoda(noun)
  return true
}

/**
 * What stands after a label with nothing but a space between (`보호자 김도현`, but also
 * `보호자 연락은 …`). `word` is never a name; `doubtful` reads as a word but could be a
 * rare name (`서명은`), so it is listed unticked; everything else stays a name.
 */
export function readLabelledValue(value: string): 'name' | 'doubtful' | 'word' {
  if (LABEL_WORD.test(value)) return 'word'
  const inflected = LABEL_WORD_WITH_PARTICLE.exec(value)
  return inflected && particleFits(inflected[1]!, inflected[2]!) ? 'doubtful' : 'name'
}

/** Spaces and at most one line break: a blank line always ends a name. */
const LAYOUT_GAP = '[^\\S\\r\\n]*(?:\\r\\n|\\r|\\n)?[^\\S\\r\\n]*'
/** Only a line break (with the spaces around it): what wrapping puts inside a word. */
const WRAP_GAP = '(?:[^\\S\\r\\n]*(?:\\r\\n|\\r|\\n)[^\\S\\r\\n]*)?'

const escapeRe = (ch: string): string => ch.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

const spread = (term: string, gap: string): RegExp =>
  new RegExp([...term].map(escapeRe).join(gap), 'g')

/** The given name of a roster entry that looks like a Korean name, or null. */
export function givenNameOf(name: string): { surname: string; given: string } | null {
  if (!ALL_HANGUL.test(name)) return null
  const compound = COMPOUND_SURNAMES.has(name.slice(0, 2))
  const cut = compound && name.length >= 4 ? 2 : 1
  const surname = name.slice(0, cut)
  const given = name.slice(cut)
  if (cut === 1 && !SURNAMES.has(surname)) return null
  // One syllable (`허균` → `균`) is inside too many words to offer at all.
  if (given.length < 2 || given.length > 3) return null
  return { surname, given }
}

interface FullEntry {
  /** exactly as typed, trimmed */
  literal: string
  term: string
  hangul: boolean
  broken: RegExp | null
  /** surname and given name are both everyday words, so `이 하나` proves nothing */
  commonGiven: string | null
}

interface GivenEntry {
  term: string
  common: boolean
  pattern: RegExp
}

export interface Roster {
  full: FullEntry[]
  given: GivenEntry[]
}

/** Compile the roster once per file; the same entries run over every page. */
export function compileRoster(names: readonly string[]): Roster {
  const full = new Map<string, FullEntry>()
  const given = new Map<string, GivenEntry>()
  for (const name of names) {
    const literal = name.trim()
    if (literal.length < 2) continue
    const squeezed = literal.replace(/\s+/g, '')
    // `김 하늘` typed with a space is the same person; `John Smith` keeps its space.
    const hangul = ALL_HANGUL.test(squeezed)
    const term = hangul ? squeezed : literal
    if (term.length < 2 || full.has(term)) continue
    const parts = givenNameOf(term)
    full.set(term, {
      literal,
      term,
      hangul,
      broken: hangul
        ? spread(term, LAYOUT_GAP)
        : term.length >= 3 && !/\s/.test(term)
          ? spread(term, WRAP_GAP)
          : null,
      commonGiven:
        parts && COMMON_WORDS.has(parts.given) && !PLAIN_SURNAMES.has(parts.surname)
          ? parts.given
          : null,
    })
    if (parts && !given.has(parts.given)) {
      given.set(parts.given, {
        term: parts.given,
        common: COMMON_WORDS.has(parts.given),
        pattern: spread(parts.given, WRAP_GAP),
      })
    }
  }
  // An entry typed as a given name on purpose is an exact term already.
  for (const term of full.keys()) given.delete(term)
  const longestFirst = (a: { term: string }, b: { term: string }) => b.term.length - a.term.length
  return {
    full: [...full.values()].sort(longestFirst),
    given: [...given.values()].sort(longestFirst),
  }
}

/** Every place a roster name appears on one page, in reading order, never overlapping. */
export function findRosterSpans(text: string, roster: Roster): RosterSpan[] {
  const spans: RosterSpan[] = []
  const add = (span: RosterSpan): void => {
    if (spans.some((other) => span.start < other.end && other.start < span.end)) return
    spans.push(span)
  }

  // 1. The entry exactly as it stands: certain, as it always was.
  for (const { literal, term } of roster.full) {
    for (const form of literal === term ? [term] : [literal, term]) {
      for (let at = text.indexOf(form); at !== -1; at = text.indexOf(form, at + form.length)) {
        add({
          start: at,
          end: at + form.length,
          term,
          weak: false,
          doubtful: false,
          givenName: false,
        })
      }
    }
  }

  // 2. The entry broken by a line break or spread out with spaces.
  for (const entry of roster.full) {
    if (!entry.broken) continue
    for (const match of text.matchAll(entry.broken)) {
      const start = match.index
      const end = start + match[0].length
      if (match[0] === entry.term) continue
      let doubtful = false
      if (entry.hangul) {
        // `많이 지원` is not `이지원`; only a line break there leaves room for doubt.
        const midWord = followsHangul(text, start)
        if (midWord && !/[\r\n]/.test(match[0])) continue
        const tail = tailOf(text, end, entry.term)
        // Two syllables with a gap (`허 균`) must stand alone to mean anything.
        if (entry.term.length === 2 && (midWord || HANGUL.test(text[end] ?? ''))) continue
        // `이 하나의`: a loose surname in front of an everyday word is usually not a name.
        doubtful =
          midWord ||
          tail === 'unknown' ||
          (entry.commonGiven !== null && match[0].endsWith(entry.commonGiven) && tail !== 'person')
      }
      add({ start, end, term: entry.term, weak: true, doubtful, givenName: false })
    }
  }

  // 3. The given name on its own, only at the start of a word.
  for (const entry of roster.given) {
    for (const match of text.matchAll(entry.pattern)) {
      const start = match.index
      const end = start + match[0].length
      if (followsHangul(text, start)) continue
      const tail = tailOf(text, end, entry.term)
      // `지원하였다`, `하늘색`: an everyday word going on as another word is not a name.
      if (entry.common && tail === 'unknown') continue
      add({
        start,
        end,
        term: entry.term,
        weak: true,
        doubtful: entry.common ? tail !== 'person' : tail === 'unknown',
        givenName: true,
      })
    }
  }

  return spans.sort((a, b) => a.start - b.start || a.end - b.end)
}
