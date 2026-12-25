/**
 * The file-level facts of a text file (HTML, Markdown, plain text) that must survive
 * open -> edit -> save untouched: a leading UTF-8 BOM and the line ending. Editors only see the
 * body without a BOM and with LF line ends; the trailing newline stays in the body.
 * Same rule as the desktop HTML editor's `document/envelope.ts`, minus the trailing newline.
 */
export interface TextEnvelope {
  readonly bom: boolean
  readonly eol: '\n' | '\r\n'
}

/** The envelope of a new document or a session whose bytes were never read: body bytes as is. */
export const IDENTITY_TEXT_ENVELOPE: TextEnvelope = Object.freeze({ bom: false, eol: '\n' })

export interface ParsedTextEnvelope {
  /** No BOM, LF line ends. When `utf8` is false: decoded from the detected charset, view-only. */
  readonly body: string
  readonly envelope: TextEnvelope
  /** false: the bytes are not valid UTF-8; writing an edited body would change the encoding. */
  readonly utf8: boolean
  /** Detected encoding label (e.g. 'utf-8', 'euc-kr', 'utf-16le', 'utf-32le'). */
  readonly encoding: string
}

const BOM = '\uFEFF'

/** Maximum bytes inspected when scoring candidate legacy encodings on large files. */
const LEGACY_SAMPLE_BYTES = 64 * 1024

// The 700 most frequent Hangul syllables in general Korean prose (aligned with
// packages/xlsx-gateway/src/gateway/csv-import.ts); they cover >99% of syllables in real
// Korean text while GBK/Shift_JIS bytes misread as EUC-KR land mostly on hanja or rare syllables.
const COMMON_HANGUL = new Set(
  '이다는의에한로을하가서기은대지고사어으국를인도시년과적수자정구제있부리학교전나일주되해스장역경라었화들원아중만공상계와며성관문동등여그보개선' +
    '유식용세비영민위조명회했게터산분치연소면방반거통된울미발음생업재행법월단진육체간드러운우포피종요것였양르할차무당강모신데실작커후오마심프현료' +
    '물내트따병표설특남외초야점같른력각타축건권함본또술형출안천립많때준려두류별더래바예록카급입호평금매태근능임크향불추최레목환결약파독루및군노까' +
    '합말북속않광배석론열격니직히처았언품판컴퓨달험증키받악활령규곳철디련접질편알존람높메족든확집청복습량늘없감변헌승저졌필던율총토난새항채택럽져' +
    '골쓰버팀름측순페코란쟁네박송림탄올날범번린칙참션볼베줄퍼브온창책투견백맞뒤균쳐황패글겨절색쪽농랑담티플효누억객칭넘픽왔득너뜻워께징률왕써갈찰' +
    '얻협밀낮탐츠획례앙암벌돌탈테랜념램충큰났검논망혁취응착친밖삼층융잡될완곡궁즈김락갖휘폐킥극널걸넓컵애살럼블침클못맥훈탕꾸케머앞움길찾먹링센떤' +
    '므막롯텔잔맹빈잠폭닌런털엔혼봉빌옮손슬잘찬허륙팅몇숙압킨템좌뿐염좋떻풍즉렸빠겼핵촉갔놓느잉웨넷끝희켰덕첫틴볶익윤욱켜먼녹턴잇춘씨팔째퇴긴흐둘' +
    '낸홍힘괄둔흔흥몰맛풋휴척릴맡톤렵슈헤렇괴섭쇄혹씩끼콩뉴캐넣섰릉웃뀌렌븐쳤몽밍벨즘벽떨엄섬냉콘돈옥액읍혈떠묘옛헐눈텍숫덜킹렀붙략귀뉘쿠겪촌녀쓴' +
    '읽푸틀밝앗랐웠싸값롭뉜갑왜졸랫콜셈킬잎혀룬혜곤슷텐욕랍컨릭큼홈칼얼듬헬셀끌엑님델폴놀십몸칠짓짧춰셔빛좁촬낱삶땅붕맺엇힌빼낙됨썼멘궐죄핑즐돕핸' +
    '윈뢰짐룹멸탁겸답뤄싱봄켓굴춤롤곽죽흑쇼냈닥낳핀혔섞샤멀꽃흡듣쉬폰뜨쿨굽뛰옐곧맨됐벗돼빚섯늦컬꼽풀칸밤꺼멈팬앤즌튜낼짜깔렬낀눌깊뚜싼찍빨젠뽑톨',
)

// High-frequency everyday Simplified and Traditional Chinese characters so real GB18030/Big5
// documents are accepted while Latin-1/CP1252 pairs (which map to rare hanzi) fall back to
// windows-1252.
const COMMON_HANZI = new Set(
  '的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处队南给色光门即保治北造百规热领七海口东导器压志世金增争济阶油思术极交受联什认六共权收证改清己美再采转更单风切打白教速花带安场身车例真务具万每目至达走积示议声报斗完类八离华名确才科张信马节话米整空元况今集温传土许步群广石记需段研界拉林律叫且究观越织装影算低持音众书布复容儿须际商非验连断深难近矿千周委素技备半办青省列习响约支般史感劳便团往酸历市克何除消构府称太准精值号率族维划选标写存候毛亲快效斯院查江型眼王按格养易置派层片始却专状育厂京识适属圆包火住调满县局照参红细引听该铁价严' +
    '這為個國們來時動對會發過說產種後經進著電實兩體機當點從業開還與關線數問無軍題長資統區決戰據處給門東導壓爭濟聯認權證單車務萬達積議聲報類離華確張話節況溫傳許廣記研界織影眾書復驗連斷難礦週備辦習響歷構稱準號選寫標親效專識適屬調滿縣照參紅細聽鐵價嚴檔料語繁體簡臺台灣灣港歡歡迎測試容標題頁圖錄檔案設定系統使用說明您好世界',
)

function tryDecode(
  bytes: Uint8Array,
  charset: string,
  options: { fatal?: boolean; ignoreBOM?: boolean } = {},
): string | null {
  try {
    return new TextDecoder(charset, options).decode(bytes)
  } catch {
    return null
  }
}

/** Decodes UTF-32LE or UTF-32BE bytes (after BOM removal) into a JS string. */
export function decodeUtf32(bytes: Uint8Array, littleEndian: boolean): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parts: string[] = []
  const chunk: number[] = []
  const flush = () => {
    if (chunk.length > 0) {
      parts.push(String.fromCodePoint(...chunk))
      chunk.length = 0
    }
  }
  const usable = bytes.byteLength - (bytes.byteLength % 4)
  for (let i = 0; i < usable; i += 4) {
    const cp = view.getUint32(i, littleEndian)
    const valid = cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)
    chunk.push(valid ? cp : 0xfffd)
    if (chunk.length >= 4096) flush()
  }
  if (bytes.byteLength % 4 !== 0) chunk.push(0xfffd)
  flush()
  return parts.join('')
}

/**
 * Detects BOM-less ASCII/Latin UTF-16LE or UTF-16BE before strict UTF-8 runs, because NUL bytes
 * are valid UTF-8 and would otherwise open as editable text interleaved with `\0`.
 * All-NUL or balanced binary buffers return null so they are not misread as UTF-16.
 */
function sniffUtf16WithoutBom(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes.byteLength < 4 || bytes.byteLength % 2 !== 0) return null
  const limit = Math.min(bytes.byteLength, 2048)
  const pairs = Math.floor(limit / 2)
  let evenNul = 0
  let oddNul = 0
  let bothNul = 0
  let printableLe = 0
  let printableBe = 0
  for (let i = 0; i + 1 < limit; i += 2) {
    const b0 = bytes[i]!
    const b1 = bytes[i + 1]!
    if (b0 === 0 && b1 === 0) {
      bothNul += 1
      evenNul += 1
      oddNul += 1
      continue
    }
    if (b0 === 0) {
      evenNul += 1
      if (isAsciiTextByte(b1)) printableBe += 1
    } else if (b1 === 0) {
      oddNul += 1
      if (isAsciiTextByte(b0)) printableLe += 1
    }
  }
  if (bothNul === pairs) return null
  if (oddNul >= 2 && oddNul >= evenNul * 4 && printableLe / pairs >= 0.25) return 'utf-16le'
  if (evenNul >= 2 && evenNul >= oddNul * 4 && printableBe / pairs >= 0.25) return 'utf-16be'
  return null
}

function isAsciiTextByte(byte: number): boolean {
  return (byte >= 0x20 && byte <= 0x7e) || byte === 0x09 || byte === 0x0a || byte === 0x0d
}

/**
 * Slices a bounded window around the first non-ASCII byte so legacy encoding detection stays fast
 * on multi-megabyte files even when the file begins with a long ASCII header.
 */
function legacySampleWindow(bytes: Uint8Array): { slice: Uint8Array; truncated: boolean } {
  if (bytes.byteLength <= LEGACY_SAMPLE_BYTES) {
    return { slice: bytes, truncated: false }
  }
  let firstHigh = -1
  for (let i = 0; i < bytes.byteLength; i++) {
    if (bytes[i]! >= 0x80) {
      firstHigh = i
      break
    }
  }
  let start = 0
  if (firstHigh > 0) {
    // Walk back to the nearest ASCII boundary so a multi-byte character is never split at start.
    start = firstHigh
    while (start > 0 && bytes[start - 1]! >= 0x80) start -= 1
    // Keep up to 1 KiB of leading ASCII context if available.
    start = Math.max(0, start - 1024)
    while (start > 0 && bytes[start - 1]! >= 0x80) start -= 1
  }
  const end = Math.min(bytes.byteLength, start + LEGACY_SAMPLE_BYTES)
  return { slice: bytes.subarray(start, end), truncated: end < bytes.byteLength }
}

function hasControlGarbage(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (ch === '\uFFFD') return true
    if (
      (code < 0x20 && ch !== '\n' && ch !== '\r' && ch !== '\t') ||
      (code >= 0x80 && code <= 0x9f)
    ) {
      return true
    }
  }
  return false
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

/**
 * Decodes `sample` strictly (`fatal: true`) in `charset`. When `truncated` is true, trims up to
 * `maxTrail` trailing bytes so a multi-byte character split at the end of a probe window does not
 * cause a false failure.
 */
function tryDecodeStrict(sample: Uint8Array, charset: string, truncated: boolean): string | null {
  const direct = tryDecode(sample, charset, { fatal: true })
  if (direct !== null) return direct
  if (!truncated) return null
  const maxTrim = charset === 'gb18030' ? 3 : 1
  for (let trim = 1; trim <= maxTrim && trim < sample.byteLength; trim += 1) {
    const trimmed = tryDecode(sample.subarray(0, sample.byteLength - trim), charset, {
      fatal: true,
    })
    if (trimmed !== null) return trimmed
  }
  return null
}

/**
 * Whether decoded text is clearly Korean: non-ASCII characters are overwhelmingly everyday Hangul
 * syllables with no C1 control garbage. Handles both full prose and short Korean titles/notes.
 */
function looksKorean(text: string): boolean {
  if (hasControlGarbage(text)) return false
  let nonAscii = 0
  let hangul = 0
  let common = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x80) continue
    nonAscii += 1
    if (code < 0xac00 || code > 0xd7a3) continue
    hangul += 1
    if (COMMON_HANGUL.has(ch)) common += 1
  }
  if (nonAscii === 0) return false
  if (hangul >= 6) return hangul / nonAscii >= 0.8 && common / hangul >= 0.75
  // Short Korean files (e.g. a 2-character title) require every non-ASCII character to be common Hangul.
  return hangul >= 1 && hangul === nonAscii && common === hangul
}

/**
 * Whether decoded text is clearly Japanese (Shift_JIS): requires Hiragana/Katakana presence and
 * rejects Latin-1 byte ranges that map to half-width katakana or isolated rare Kanji.
 */
function looksJapanese(text: string): boolean {
  if (hasControlGarbage(text)) return false
  let nonAscii = 0
  let kana = 0
  let halfWidthKatakana = 0
  let japaneseChars = 0
  let asciiLetters = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x80) {
      if (isAsciiLetter(code)) asciiLetters += 1
      continue
    }
    nonAscii += 1
    if (code >= 0xff61 && code <= 0xff9f) {
      halfWidthKatakana += 1
      continue
    }
    if ((code >= 0x3040 && code <= 0x309f) || (code >= 0x30a0 && code <= 0x30ff)) {
      kana += 1
      japaneseChars += 1
    } else if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff01 && code <= 0xff60)
    ) {
      japaneseChars += 1
    }
  }
  if (nonAscii === 0 || kana === 0) return false
  if (halfWidthKatakana / nonAscii > 0.15) return false
  if (japaneseChars / nonAscii < 0.85) return false
  if (nonAscii >= 4 && kana < 2 && kana / nonAscii < 0.15) return false
  if (kana < 3 && japaneseChars / (japaneseChars + asciiLetters) < 0.25) return false
  return true
}

/**
 * Whether decoded text is clearly Chinese (GB18030 or Big5): requires high CJK ratio, everyday
 * Hanzi coverage, and rejects Western European text whose umlauts/accents swallow adjacent ASCII
 * letters into isolated rare Hanzi. Returns the matched common-Hanzi count (0 if rejected).
 */
function chineseConfidence(text: string): number {
  if (hasControlGarbage(text)) return 0
  const chars = Array.from(text)
  let nonAscii = 0
  let cjk = 0
  let hanzi = 0
  let commonHanzi = 0
  let asciiLetters = 0
  let asciiSandwiched = 0

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]!
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x80) {
      if (isAsciiLetter(code)) asciiLetters += 1
      continue
    }
    nonAscii += 1
    const isHanzi = code >= 0x4e00 && code <= 0x9fff
    const isCjkPunct = (code >= 0x3000 && code <= 0x303f) || (code >= 0xff01 && code <= 0xff60)
    if (isHanzi || isCjkPunct) {
      cjk += 1
      if (isHanzi) {
        hanzi += 1
        if (COMMON_HANZI.has(ch)) commonHanzi += 1
        const prevCode = i > 0 ? (chars[i - 1]!.codePointAt(0) ?? 0) : 0
        const nextCode = i + 1 < chars.length ? (chars[i + 1]!.codePointAt(0) ?? 0) : 0
        if (isAsciiLetter(prevCode) && isAsciiLetter(nextCode)) {
          asciiSandwiched += 1
        }
      }
    }
  }

  if (nonAscii === 0 || hanzi === 0) return 0
  if (cjk / nonAscii < 0.85) return 0
  if (asciiSandwiched > 0 && asciiSandwiched / hanzi > 0.1) return 0
  if (hanzi === 1) {
    return asciiLetters === 0 && commonHanzi === 1 ? 1 : 0
  }
  const minCommonRatio = hanzi >= 6 ? 0.25 : 0.5
  if (commonHanzi === 0 || commonHanzi / hanzi < minCommonRatio) return 0
  const cjkRatio = cjk / (cjk + asciiLetters)
  if (cjkRatio < 0.25 && !(hanzi >= 12 && commonHanzi / hanzi >= 0.35)) return 0
  return commonHanzi
}

/**
 * Selects a legacy non-UTF-8 encoding from a sample slice. CJK encodings are only accepted when
 * strict (`fatal: true`) decoding succeeds AND the decoded text strongly matches that script;
 * otherwise Western European / single-byte text falls back to `windows-1252`.
 */
function selectLegacyCharset(
  sample: Uint8Array,
  truncated: boolean,
  preferredCharset?: string,
): string {
  const preferred = preferredCharset?.trim().toLowerCase()
  if (preferred && preferred !== 'utf-8' && preferred !== 'utf-16le' && preferred !== 'utf-16be') {
    const prefText = tryDecodeStrict(sample, preferred, truncated)
    if (prefText !== null && !hasControlGarbage(prefText)) {
      if (preferred === 'euc-kr') {
        if (looksKorean(prefText)) return 'euc-kr'
      } else if (preferred === 'shift_jis') {
        if (looksJapanese(prefText)) return 'shift_jis'
      } else if (preferred === 'gb18030' || preferred === 'big5') {
        if (chineseConfidence(prefText) > 0) return preferred
      } else {
        return preferred
      }
    }
  }

  const koreanText = tryDecodeStrict(sample, 'euc-kr', truncated)
  if (koreanText !== null && looksKorean(koreanText)) return 'euc-kr'

  const japaneseText = tryDecodeStrict(sample, 'shift_jis', truncated)
  if (japaneseText !== null && looksJapanese(japaneseText)) return 'shift_jis'

  const gbText = tryDecodeStrict(sample, 'gb18030', truncated)
  const gbScore = gbText !== null ? chineseConfidence(gbText) : 0
  const big5Text = tryDecodeStrict(sample, 'big5', truncated)
  const big5Score = big5Text !== null ? chineseConfidence(big5Text) : 0
  if (gbScore > 0 || big5Score > 0) {
    if (big5Score > gbScore || (big5Score === gbScore && preferred === 'big5')) return 'big5'
    return 'gb18030'
  }

  return 'windows-1252'
}

/**
 * Detects encoding and BOM byte length from a leading sample (such as the first 64 KiB of a
 * large file). When `truncated` is true, trailing incomplete UTF-8/UTF-16/UTF-32 bytes at the
 * end of the sample are ignored so a chunk cut never misclassifies valid UTF-8 as legacy.
 * `asciiOnly` is true when no BOM was found and every byte in the truncated sample is 7-bit ASCII,
 * signaling that non-ASCII bytes later in the file may still reveal a legacy encoding.
 */
export function detectTextEncodingHeader(
  sample: Uint8Array,
  options: { truncated?: boolean; preferredCharset?: string } = {},
): {
  readonly encoding: string
  readonly bomBytes: number
  readonly utf8: boolean
  readonly asciiOnly?: boolean
} {
  const truncated = options.truncated === true
  if (sample.byteLength === 0) return { encoding: 'utf-8', bomBytes: 0, utf8: true }

  if (sample.byteLength >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) {
    const checkSlice = truncated ? trimTrailingIncompleteUtf8(sample) : sample
    if (tryDecode(checkSlice, 'utf-8', { fatal: true, ignoreBOM: true }) !== null) {
      return { encoding: 'utf-8', bomBytes: 3, utf8: true }
    }
  }
  if (
    sample.byteLength >= 4 &&
    sample[0] === 0xff &&
    sample[1] === 0xfe &&
    sample[2] === 0x00 &&
    sample[3] === 0x00
  ) {
    return { encoding: 'utf-32le', bomBytes: 4, utf8: false }
  }
  if (
    sample.byteLength >= 4 &&
    sample[0] === 0x00 &&
    sample[1] === 0x00 &&
    sample[2] === 0xfe &&
    sample[3] === 0xff
  ) {
    return { encoding: 'utf-32be', bomBytes: 4, utf8: false }
  }
  if (sample.byteLength >= 2 && sample[0] === 0xff && sample[1] === 0xfe) {
    return { encoding: 'utf-16le', bomBytes: 2, utf8: false }
  }
  if (sample.byteLength >= 2 && sample[0] === 0xfe && sample[1] === 0xff) {
    return { encoding: 'utf-16be', bomBytes: 2, utf8: false }
  }

  const bomless = sniffUtf16WithoutBom(sample)
  if (bomless !== null) return { encoding: bomless, bomBytes: 0, utf8: false }

  const utf8Slice = truncated ? trimTrailingIncompleteUtf8(sample) : sample
  if (tryDecode(utf8Slice, 'utf-8', { fatal: true, ignoreBOM: true }) !== null) {
    let asciiOnly = truncated
    if (asciiOnly) {
      for (let i = 0; i < sample.byteLength; i += 1) {
        if (sample[i]! >= 0x80) {
          asciiOnly = false
          break
        }
      }
    }
    return asciiOnly
      ? { encoding: 'utf-8', bomBytes: 0, utf8: true, asciiOnly: true }
      : { encoding: 'utf-8', bomBytes: 0, utf8: true }
  }

  const encoding = selectLegacyCharset(sample, truncated, options.preferredCharset)
  return { encoding, bomBytes: 0, utf8: false }
}

/** Trims an incomplete trailing UTF-8 sequence (at most 3 bytes) at the end of a truncated slice. */
function trimTrailingIncompleteUtf8(bytes: Uint8Array): Uint8Array {
  const len = bytes.byteLength
  if (len === 0) return bytes
  let cont = 0
  while (cont < 3 && cont < len && (bytes[len - 1 - cont]! & 0xc0) === 0x80) {
    cont += 1
  }
  const leadIdx = len - 1 - cont
  if (leadIdx < 0) return bytes
  const lead = bytes[leadIdx]!
  let expected: number
  if ((lead & 0x80) === 0) expected = 1
  else if ((lead & 0xe0) === 0xc0) expected = 2
  else if ((lead & 0xf0) === 0xe0) expected = 3
  else if ((lead & 0xf8) === 0xf0) expected = 4
  else return bytes
  const actual = cont + 1
  return actual < expected ? bytes.subarray(0, leadIdx) : bytes
}

function decodeTextBytes(
  bytes: Uint8Array,
  preferredCharset?: string,
): { text: string; utf8: boolean; encoding: string } {
  if (bytes.byteLength === 0) return { text: '', utf8: true, encoding: 'utf-8' }

  // 1. UTF-8 BOM: keep leading U+FEFF so the envelope round-trips byte for byte.
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const strict = tryDecode(bytes, 'utf-8', { fatal: true, ignoreBOM: true })
    if (strict !== null) return { text: strict, utf8: true, encoding: 'utf-8' }
  }

  // 2. UTF-32 BOMs must be checked before UTF-16LE (FF FE 00 00 starts with FF FE).
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xfe &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00
  ) {
    return { text: decodeUtf32(bytes.subarray(4), true), utf8: false, encoding: 'utf-32le' }
  }
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0xfe &&
    bytes[3] === 0xff
  ) {
    return { text: decodeUtf32(bytes.subarray(4), false), utf8: false, encoding: 'utf-32be' }
  }

  // 3. UTF-16 BOMs.
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const text = tryDecode(bytes.subarray(2), 'utf-16le')
    if (text !== null) return { text, utf8: false, encoding: 'utf-16le' }
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const text = tryDecode(bytes.subarray(2), 'utf-16be')
    if (text !== null) return { text, utf8: false, encoding: 'utf-16be' }
  }

  // 4. BOM-less UTF-16LE/BE (must run before strict UTF-8, which accepts NUL bytes).
  const bomlessUtf16 = sniffUtf16WithoutBom(bytes)
  if (bomlessUtf16 !== null) {
    const text = tryDecode(bytes, bomlessUtf16)
    if (text !== null) return { text, utf8: false, encoding: bomlessUtf16 }
  }

  // 5. Strict UTF-8 (editable path).
  const strictUtf8 = tryDecode(bytes, 'utf-8', { fatal: true, ignoreBOM: true })
  if (strictUtf8 !== null) return { text: strictUtf8, utf8: true, encoding: 'utf-8' }

  // 6. Legacy non-UTF-8 detection on a bounded sample window, then decode the full buffer once.
  const { slice, truncated } = legacySampleWindow(bytes)
  const charset = selectLegacyCharset(slice, truncated, preferredCharset)
  return {
    text: tryDecode(bytes, charset) ?? '',
    utf8: false,
    encoding: charset,
  }
}

function detectEol(raw: string): '\n' | '\r\n' {
  let crlf = 0
  let lf = 0
  for (let i = 0; i < raw.length; i++) {
    if (raw.charCodeAt(i) === 10) {
      if (i > 0 && raw.charCodeAt(i - 1) === 13) crlf += 1
      else lf += 1
    }
  }
  return crlf > lf ? '\r\n' : '\n'
}

export function parseTextEnvelope(
  bytes: Uint8Array,
  preferredCharset?: string,
): ParsedTextEnvelope {
  const { text, utf8, encoding } = decodeTextBytes(bytes, preferredCharset)
  const bom = text.startsWith(BOM)
  const raw = bom ? text.slice(1) : text
  const eol = detectEol(raw)
  const body = raw.includes('\r') ? raw.replace(/\r\n?/g, '\n') : raw
  return {
    body,
    envelope: { bom, eol },
    utf8,
    encoding,
  }
}

/** The bytes of `body` (LF line ends) in `envelope`: line ends re-applied, BOM put back. */
export function serializeTextEnvelope(body: string, envelope: TextEnvelope): Uint8Array {
  const lf = body.includes('\r') ? body.replace(/\r\n?/g, '\n') : body
  const withEol = envelope.eol === '\n' ? lf : lf.replace(/\n/g, envelope.eol)
  return new TextEncoder().encode(envelope.bom ? BOM + withEol : withEol)
}
