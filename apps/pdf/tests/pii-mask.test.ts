/**
 * Finding Korean PII in a PDF and writing the two masking results (spec R3-R7, plan T4).
 *
 * Fixtures are authored in the test: pdf-lib for Latin sample text and long grids of
 * numbers, PDFium with a Korean face for the spaced Korean forms. Every assertion about
 * geometry is made against PDFium's own character read, never against the module under
 * test. Real Korean school forms are deliberately NOT part of this file: personal data
 * must never enter the repository.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { loadPdfium, withDocument, type Pdfium } from '../src/main/text-edit'
import { readPageChars } from '../src/main/pii-boxes'
import { verifyNoResiduals } from '../src/main/pii-residual'
import { PseudonymVault } from '@genoffice/agent-core/pseudonym-vault'
import {
  findPii,
  maskPii,
  shownValue,
  type PiiCandidate,
  type PiiCandidateKind,
} from '../src/main/pii-mask'

/** PDFium surface the fixture author needs on top of the typed `Pdfium` */
type FixturePdfium = Pdfium & {
  _FPDF_CreateNewDocument(): number
  _FPDFPage_New(doc: number, index: number, width: number, height: number): number
}

const AMPLE_KINDS = [
  'rrn',
  'phone',
  'email',
  'card',
  'account',
  'bizno',
  'name',
  'address',
  'other_id',
] as const

// ── fixtures ──

let pdfium: Pdfium | undefined

async function engine(): Promise<Pdfium> {
  pdfium ??= await loadPdfium()
  return pdfium
}

/** A page of Latin text, one `drawText` per line, top down. */
async function latinPage(lines: readonly string[], width = 500, height = 400): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([width, height])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  let y = height - 40
  for (const line of lines) {
    page.drawText(line, { x: 30, y, size: 12, font })
    y -= 26
  }
  return doc.save({ useObjectStreams: false })
}

/**
 * A page authored by PDFium with a Korean face, one text object per line. `spaced` lines
 * keep the spaces that real forms print between label characters and name syllables.
 */
async function koreanPage(
  lines: readonly string[],
  fontFile = 'DoHyeon-Regular.ttf',
): Promise<Uint8Array> {
  const m = await engine()
  const fx = m as FixturePdfium
  const face = readFileSync(join(__dirname, '../../../packages/ui/template-fonts', fontFile))
  const doc = fx._FPDF_CreateNewDocument()
  try {
    const page = fx._FPDFPage_New(doc, 0, 600, 500)
    const facePtr = fx._malloc(face.length)
    fx.HEAPU8.set(face, facePtr)
    const font = fx._FPDFText_LoadFont(doc, facePtr, face.length, 2, 1)
    fx._free(facePtr)
    expect(font).toBeTruthy()
    let y = 460
    for (const line of lines) {
      const textObj = fx._FPDFPageObj_CreateTextObj(doc, font, 12)
      const bytes = Buffer.from(`${line}\0`, 'utf16le')
      const textPtr = fx._malloc(bytes.length)
      fx.HEAPU8.set(bytes, textPtr)
      expect(fx._FPDFText_SetText(textObj, textPtr)).toBe(1)
      fx._free(textPtr)
      fx._FPDFPageObj_Transform(textObj, 1, 0, 0, 1, 30, y)
      fx._FPDFPage_InsertObject(page, textObj)
      y -= 26
    }
    expect(fx._FPDFPage_GenerateContent(page)).toBe(1)
    fx._FPDF_ClosePage(page)
    const writer = fx._PDFiumExt_OpenFileWriter()
    expect(fx._PDFiumExt_SaveAsCopy(doc, writer)).toBe(1)
    const size = fx._PDFiumExt_GetFileWriterSize(writer)
    const buffer = fx._malloc(size)
    fx._PDFiumExt_GetFileWriterData(writer, buffer, size)
    const out = Uint8Array.from(fx.HEAPU8.subarray(buffer, buffer + size))
    fx._free(buffer)
    fx._PDFiumExt_CloseFileWriter(writer)
    return out
  } finally {
    fx._FPDF_CloseDocument(doc)
  }
}

/** A grid of identical valid mobile numbers: `total` cells, `perPage` a sheet, `cols` a row. */
async function phoneGrid(total: number, perPage: number, cols: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = Math.ceil(total / perPage)
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([900, 820])
    const count = Math.min(perPage, total - p * perPage)
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / cols)
      const col = i % cols
      page.drawText('010-1234-5678', {
        x: 20 + col * 70,
        y: 780 - row * 18,
        size: 7,
        font,
      })
    }
  }
  return doc.save({ useObjectStreams: false })
}

/** An AcroForm page: the card refuses it before scanning any page. */
async function formPage(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 300])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Name', { x: 20, y: 220, size: 12, font })
  doc.getForm().createTextField('name').addToPage(page, {
    x: 20,
    y: 180,
    width: 120,
    height: 20,
  })
  return doc.save({ useObjectStreams: false })
}

// ── helpers ──

const ALL_KINDS = { kinds: AMPLE_KINDS, level: 'standard' as const, customTerms: [] }

const kindsOf = (candidates: readonly PiiCandidate[]): PiiCandidateKind[] =>
  [...new Set(candidates.map((c) => c.kind))].sort()

const valuesOf = (candidates: readonly PiiCandidate[]): string[] => candidates.map((c) => c.value)

const find = async (
  bytes: Uint8Array,
  options: Parameters<typeof findPii>[2] = ALL_KINDS,
  fileId = 'file-a',
) => {
  const result = await findPii(bytes, fileId, options)
  if (!result.ok) throw new Error(`findPii refused: ${result.reason}`)
  return result
}

/** A page's text, read independently of the module under test. */
async function pageText(bytes: Uint8Array, pageIndex = 0): Promise<string> {
  const m = await engine()
  return withDocument(m, bytes, async (doc) => readPageChars(m, doc, pageIndex).text)
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

/** Recursive file list of a directory, used to prove nothing was written. */
function listFiles(dir: string, depth = 2): string[] {
  const out: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = join(dir, entry)
    out.push(full)
    if (depth <= 1) continue
    try {
      if (statSync(full).isDirectory()) out.push(...listFiles(full, depth - 1))
    } catch {
      // A vanished entry is not our concern here.
    }
  }
  return out.sort()
}

// Sample values synthesized in the test: never a real person's number.
const RRN = '900101-1123459' // checksum-valid, date-valid, not a real person
const BAD_RRN = '850315-1234569' // same shape, broken checksum
const CARD = '4111-1111-1111-1111' // Luhn-valid test number
const BAD_CARD = '1234-5678-9012-3456' // Luhn-invalid
const BIZNO = '123-45-67891'
const PHONE = '010-1234-5678'
const EMAIL = 'hong@example.com'
const ACCOUNT = '123-456-789012'

// ── 1. detectors light up the right kinds, checksums still decide ──

describe('findPii — detection kinds', () => {
  it('reports each strong kind and drops checksum failures', async () => {
    const bytes = await koreanPage([
      `계좌번호 ${ACCOUNT}`,
      RRN,
      BAD_RRN,
      PHONE,
      CARD,
      BAD_CARD,
      BIZNO,
      `mail ${EMAIL}`,
    ])
    const { candidates } = await find(bytes)

    expect(kindsOf(candidates)).toEqual(
      expect.arrayContaining(['account', 'rrn', 'phone', 'card', 'bizno', 'email']),
    )
    const values = valuesOf(candidates)
    expect(values).toContain(RRN)
    expect(values).toContain(PHONE)
    expect(values).toContain(CARD)
    expect(values).toContain(BIZNO)
    expect(values).toContain(EMAIL)
    expect(values).toContain(ACCOUNT)
    expect(values).not.toContain(BAD_RRN)
    expect(values).not.toContain(BAD_CARD)

    for (const candidate of candidates) {
      expect(candidate.start).toBeGreaterThanOrEqual(0)
      expect(candidate.end).toBeGreaterThan(candidate.start)
      expect(candidate.rects.length).toBeGreaterThan(0)
      expect(candidate.weak).toBe(false)
      expect(candidate.occurrences).toBeGreaterThanOrEqual(1)
    }
  })

  it('honours the selected kinds without changing the detector', async () => {
    const bytes = await latinPage([PHONE, EMAIL])
    const { candidates } = await find(bytes, { kinds: ['phone'] })
    expect(kindsOf(candidates)).toEqual(['phone'])
    expect(valuesOf(candidates)).toEqual([PHONE])
  })

  it('finds an account behind the name of its bank, and leaves an unsure one unticked', async () => {
    const bytes = await koreanPage([
      '계좌번호 국민은행 000-1200-345601',
      '입금계좌 농협 000-1200-345602',
      '우리은행 2026-1234-5678',
      '하나은행 2026-12-23 방문',
    ])
    const accounts = (await find(bytes)).candidates.filter((c) => c.kind === 'account')
    expect(accounts.map((c) => [c.value, c.weak, c.doubtful ?? false])).toEqual([
      ['000-1200-345601', false, false],
      ['000-1200-345602', false, false],
      ['2026-1234-5678', true, true],
    ])
  })

  it('does not report the standard example values', async () => {
    const bytes = await koreanPage(['○○○ 000-0000', '홍길동', '성명: 홍길동'])
    const { candidates } = await find(bytes)
    expect(candidates).toEqual([])
  })
})

// ── 2. weak label-adjacent candidates the detector cannot see ──

describe('findPii — weak label reading', () => {
  it('does not take the word after a label in a sentence for a name', async () => {
    const bytes = await koreanPage([
      '보호자 김도현 연락처 있음',
      '보호자 연락처 없음',
      '보호자 연락은 문자로 한다',
      '보호자: 전화는',
    ])
    const names = (await find(bytes)).candidates.filter((c) => c.kind === 'name')
    expect(names.map((c) => [c.value, c.doubtful ?? false])).toEqual([
      ['김도현', false],
      ['연락은', true],
      ['전화는', false],
    ])
  })

  it('adds confirm-needed candidates for spaced labels and values', async () => {
    const bytes = await koreanPage(
      ['성 명 : 홍 길 동', '성명 김민수', '주 소 : 서울 …', '성명: 박영수'],
      'GowunDodum-Regular.ttf',
    )
    const { candidates } = await find(bytes)

    const weak = candidates.filter((c) => c.weak)
    const weakValues = valuesOf(weak)
    expect(weakValues).toContain('홍 길 동')
    expect(weakValues).toContain('김민수')
    expect(weakValues).toContain('서울')
    for (const candidate of weak) {
      expect(['name', 'address']).toContain(candidate.kind)
      expect(candidate.value.length).toBeGreaterThanOrEqual(2)
    }

    // The colon form the detector already reads stays a strong candidate.
    const strongName = candidates.find((c) => c.value === '박영수')
    expect(strongName).toBeDefined()
    expect(strongName!.weak).toBe(false)
    expect(strongName!.kind).toBe('name')

    // The offsets address the page text exactly, including the spaces in a name.
    const text = await pageText(bytes)
    for (const candidate of candidates) {
      expect(text.slice(candidate.start, candidate.end)).toBe(candidate.value)
    }
  })
})

// ── 3. custom roster names ──

describe('findPii — custom terms', () => {
  it('finds every occurrence of a roster name only when it is listed', async () => {
    const bytes = await koreanPage(['성명 김민수', '담임 김민수'])
    const withTerm = await find(bytes, {
      kinds: AMPLE_KINDS,
      customTerms: ['김민수'],
    })
    const custom = withTerm.candidates.filter((c) => c.kind === 'custom')
    expect(custom.map((c) => c.value)).toEqual(['김민수', '김민수'])
    expect(custom.map((c) => c.occurrences)).toEqual([2, 2])

    const withoutTerm = await find(bytes, { kinds: AMPLE_KINDS, customTerms: [] })
    expect(withoutTerm.candidates.filter((c) => c.kind === 'custom')).toEqual([])
  })
})

// ── 3b. a roster name the page writes differently ──

const ROSTER = { kinds: AMPLE_KINDS, customTerms: ['김하늘'] }

describe('roster names broken up or without the surname', () => {
  it('finds both shapes, and the wrapped one shares the whole name’s marker', async () => {
    const bytes = await koreanPage([
      '김하늘',
      '김하',
      '늘 학생',
      '하늘이는 성실하다',
      '하늘이 맑다',
    ])
    const { candidates } = await find(bytes, ROSTER)
    expect(
      candidates.map((c) => [c.term ?? c.value, c.weak, c.givenName ?? false, c.doubtful ?? false]),
    ).toEqual([
      ['김하늘', false, false, false],
      ['김하늘', true, false, false],
      ['하늘', true, true, false],
      ['하늘', true, true, true],
    ])
    expect(candidates[1]!.value).toMatch(/^김하\s+늘$/)
    expect(candidates[1]!.rects).toHaveLength(2)
    expect(candidates[1]!.occurrences).toBe(2)

    const picked = candidates.filter((c) => !c.doubtful)
    const result = await maskPii(
      bytes,
      'file-a',
      picked,
      { kept: candidates.filter((c) => c.doubtful) },
      new PseudonymVault(),
    )
    if (!result.ok) throw new Error(result.reason)
    expect(result.mapping).toEqual([
      { marker: '{{보호항목1}}', value: '김하늘' },
      { marker: '{{보호항목2}}', value: '하늘' },
    ])
    const text = decode(result.text!)
    expect(text.split('{{보호항목1}}')).toHaveLength(3)
    expect(text).toContain('{{보호항목2}}이는')
    expect(text).toContain('하늘이 맑다')
    // Only the place the person left out still shows the syllables.
    const after = await pageText(result.pdf!)
    expect(after.match(/하늘/g)).toHaveLength(1)
    // the particle next to an erased name is not the name's: it stays
    expect(after).toContain('이는 성실하다')
    expect(after).toContain('맑다')
  })

  it('does not fail the file over an everyday word that only contains the name', async () => {
    const bytes = await koreanPage(['하늘이는 성실하다', '하늘색 종이'])
    const { candidates } = await find(bytes, ROSTER)
    expect(candidates).toHaveLength(1)
    const result = await maskPii(bytes, 'file-a', candidates, {}, new PseudonymVault())
    if (!result.ok) throw new Error(result.reason)
    expect(await pageText(result.pdf!)).toContain('하늘색')
  })

  it('does not fail the file over two words that only read as the name without their space', async () => {
    const bytes = await koreanPage(['이지원', '이지', '원 발표', '많이 지원하여 주었다'])
    const { candidates } = await find(bytes, { kinds: AMPLE_KINDS, customTerms: ['이지원'] })
    expect(candidates.map((c) => c.term ?? c.value)).toEqual(['이지원', '이지원'])
    const result = await maskPii(bytes, 'file-a', candidates, {}, new PseudonymVault())
    if (!result.ok) throw new Error(result.reason)
    const after = await pageText(result.pdf!)
    expect(after).not.toContain('이지원')
    expect(after).toContain('많이 지원하여')
  })

  it('gives a labelled roster name the roster marker, and finds it with names turned off', async () => {
    const bytes = await koreanPage(['성명: 김하늘', '담임 김하늘'])
    for (const kinds of [AMPLE_KINDS, ['phone'] as const]) {
      const { candidates } = await find(bytes, { kinds, customTerms: ['김하늘'] })
      expect(candidates.map((c) => [c.kind, c.value])).toEqual([
        ['custom', '김하늘'],
        ['custom', '김하늘'],
      ])
    }
  })
})

describe('maskPii — one place unticked', () => {
  it('lets a value stay where the person left it, and only there', async () => {
    const bytes = await koreanPage([`A ${PHONE}`, `B ${PHONE}`])
    const { candidates } = await find(bytes)
    expect(candidates).toHaveLength(2)
    const [first, second] = candidates as [PiiCandidate, PiiCandidate]
    const told = await maskPii(bytes, 'file-a', [first], { kept: [second] }, new PseudonymVault())
    if (!told.ok) throw new Error(told.reason)
    expect((await pageText(told.pdf!)).split(PHONE)).toHaveLength(2)
    // Nobody said the second place may stay: that is a missed value, not a choice.
    const untold = await maskPii(bytes, 'file-a', [first], {}, new PseudonymVault())
    expect(untold).toMatchObject({ ok: false, reason: 'residual', values: [PHONE] })
  })
})

// ── 4. the 500-region cap ──

describe('maskPii — region cap', () => {
  it('splits 501 regions across pages into several redaction calls', async () => {
    const bytes = await phoneGrid(501, 100, 10)
    const { candidates } = await find(bytes)
    expect(candidates).toHaveLength(501)

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', candidates, { outputs: ['pdf', 'text'] }, vault)
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    expect(result.pdf).toBeDefined()
    expect(result.text).toBeDefined()
    expect(result.counts.redactions).toBe(501)
    const text = decode(result.text!)
    expect(text.match(/\{\{전화번호1\}\}/g)).toHaveLength(501)
    expect(text).not.toContain(PHONE)

    const check = await verifyNoResiduals(result.pdf!, [PHONE])
    expect(check.clean).toBe(true)
  }, 120_000)

  it('stops with region-cap when one page alone needs more than 500', async () => {
    const bytes = await phoneGrid(504, 504, 12)
    const { candidates } = await find(bytes)
    expect(candidates.length).toBeGreaterThan(500)

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', candidates, { outputs: ['pdf', 'text'] }, vault)
    expect(result).toEqual({ ok: false, reason: 'region-cap', done: 0, total: candidates.length })
  }, 120_000)

  it('leaves the cap to the PDF: a text-only run over 500 places still builds', async () => {
    const bytes = await phoneGrid(504, 504, 12)
    const { candidates } = await find(bytes)
    expect(candidates.length).toBeGreaterThan(500)

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', candidates, { outputs: ['text'] }, vault)
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    expect(result.pdf).toBeUndefined()
    expect(decode(result.text!)).not.toContain(PHONE)
  }, 120_000)
})

// ── 4b. a rectangle with no text under it ──

describe('maskPii — a rectangle with no text under it', () => {
  /** The boxes around `value` on page 0, so a drawn rectangle can cover exactly them. */
  async function boxAround(bytes: Uint8Array, value: string) {
    const m = await engine()
    return withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const at = chars.text.indexOf(value)
      expect(at).toBeGreaterThanOrEqual(0)
      const boxes = chars.boxes
        .slice(at, at + value.length)
        .filter((b): b is [number, number, number, number] => b !== null)
      expect(boxes).toHaveLength(value.length)
      return [
        Math.min(...boxes.map((b) => b[0])),
        Math.min(...boxes.map((b) => b[1])),
        Math.max(...boxes.map((b) => b[2])),
        Math.max(...boxes.map((b) => b[3])),
      ] as [number, number, number, number]
    })
  }

  /**
   * A rectangle the person drew over a picture: the session finds no characters under
   * it, so the row carries coordinates instead of a span. The PDF side erases the
   * drawn area even though no text was picked there (spec R4).
   */
  const drawn = (rect: [number, number, number, number]): PiiCandidate => ({
    id: 'drawn:1',
    fileId: 'file-a',
    kind: 'custom',
    pageIndex: 0,
    start: -1,
    end: -1,
    value: '',
    rects: [],
    rect,
    direct: true,
    context: '',
    weak: false,
    occurrences: 1,
  })

  it('erases the drawn area from the PDF', async () => {
    // The fixture puts text there only so the erase can be checked; the candidate says
    // there is no text, which is what the session reports over a photo.
    const bytes = await latinPage(['SECRET'])
    const rect = await boxAround(bytes, 'SECRET')

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', [drawn(rect)], { outputs: ['pdf'] }, vault)
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    expect(await verifyNoResiduals(result.pdf!, ['SECRET'])).toEqual({ clean: true, found: [] })
    expect(result.mapping).toEqual([])
  }, 120_000)

  it('writes no marker for it in the text result', async () => {
    // A rectangle over a picture holds no characters: there is nothing to replace, and
    // the text copy keeps the page as it was. No marker, so no mapping row either.
    const bytes = await latinPage(['SECRET'])
    // Blank paper: the single line sits at y≈360, well above this rectangle.
    const vault = new PseudonymVault()
    const result = await maskPii(
      bytes,
      'file-a',
      [drawn([20, 20, 120, 60])],
      { outputs: ['text'] },
      vault,
    )
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    expect(result.text).toBeDefined()
    const text = decode(result.text!)
    expect(text).toContain(await pageText(bytes))
    expect(text).not.toContain('{{직접지정')
    expect(result.mapping).toEqual([])
    expect(vault.size()).toBe(0)
  }, 120_000)
})

// ── 5. refusals ──

describe('findPii — refusals', () => {
  it('refuses an AcroForm PDF before scanning a page', async () => {
    expect(await findPii(await formPage(), 'file-a', ALL_KINDS)).toEqual({
      ok: false,
      reason: 'form',
    })
  })

  it('notes a picture-only page and finds nothing there', async () => {
    const doc = await PDFDocument.create()
    const first = doc.addPage([300, 300])
    const font = await doc.embedFont(StandardFonts.Helvetica)
    first.drawText(PHONE, { x: 20, y: 220, size: 12, font })
    const picture = doc.addPage([300, 300])
    picture.drawRectangle({ x: 20, y: 20, width: 100, height: 100 })
    const bytes = await doc.save({ useObjectStreams: false })

    const result = await findPii(bytes, 'file-a', ALL_KINDS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pageNotes).toEqual([{ pageIndex: 1, reason: 'noText' }])
    expect(result.candidates.every((c) => c.pageIndex === 0)).toBe(true)
    expect(valuesOf(result.candidates)).toEqual([PHONE])
  })

  it('reports unreadable bytes instead of throwing', async () => {
    expect(await findPii(new Uint8Array([1, 2, 3]), 'file-a', ALL_KINDS)).toEqual({
      ok: false,
      reason: 'unreadable',
    })
  })
})

// ── 6. pseudonym text: stable markers, particles, round trip, shared vault ──

describe('maskPii — pseudonym text', () => {
  it('keeps one marker per value, restores through the vault, and shares it across files', async () => {
    const bytes = await koreanPage(['성명 박영수', `연락처 ${PHONE}`])
    const { candidates } = await find(bytes)
    expect(candidates).toHaveLength(2)

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', candidates, { outputs: ['text'] }, vault)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pdf).toBeUndefined()
    const text = decode(result.text!)

    expect(text).toContain('{{성명1}}')
    expect(text).toContain('{{전화번호1}}')
    expect(text).not.toContain('박영수')
    expect(text).not.toContain(PHONE)
    expect(result.mapping.map((entry) => entry.marker)).toEqual(['{{성명1}}', '{{전화번호1}}'])
    expect(result.mapping.map((entry) => entry.value)).toEqual(['박영수', PHONE])

    // The particle after the restored name agrees with the value's final syllable.
    expect(vault.unmaskText('{{성명1}}은 {{전화번호1}}을')).toBe('박영수는 010-1234-5678을')
    // A full round trip returns the page body.
    expect(vault.unmaskText(text)).toContain('성명 박영수')
    expect(vault.unmaskText(text)).toContain(PHONE)

    // A second file with the same value reuses the marker and adds no mapping.
    const secondBytes = await koreanPage(['성명 박영수'])
    const second = await find(secondBytes, { ...ALL_KINDS }, 'file-b')
    const secondResult = await maskPii(
      secondBytes,
      'file-b',
      second.candidates,
      { outputs: ['text'] },
      vault,
    )
    expect(secondResult.ok).toBe(true)
    if (!secondResult.ok) return
    expect(decode(secondResult.text!)).toContain('{{성명1}}')
    expect(secondResult.mapping).toEqual([])
  })

  it('marks a hand-drawn value as its own kind, not as a roster hit', async () => {
    const bytes = await koreanPage(['성명 가짜값'])
    const text = await pageText(bytes)
    const at = text.indexOf('가짜값')
    expect(at).toBeGreaterThanOrEqual(0)
    const drawn: PiiCandidate = {
      id: 'drawn:1',
      fileId: 'file-a',
      kind: 'custom',
      pageIndex: 0,
      start: at,
      end: at + '가짜값'.length,
      value: '가짜값',
      rects: [],
      direct: true,
      context: '',
      weak: false,
      occurrences: 1,
    }

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', [drawn], { outputs: ['text'] }, vault)
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    const out = decode(result.text!)
    expect(out).toContain('{{직접지정1}}')
    expect(out).not.toContain('{{보호항목1}}')
    expect(out).not.toContain('가짜값')
    expect(result.mapping).toEqual([{ marker: '{{직접지정1}}', value: '가짜값' }])
  })
})

// ── 7. erased values are gone from both results ──

describe('maskPii — erasure', () => {
  it('leaves no selected value in the PDF or in the pseudonym text', async () => {
    const bytes = await koreanPage([
      '성명 박영수',
      `계좌번호 ${ACCOUNT}`,
      RRN,
      `연락처 ${PHONE}`,
      CARD,
      BIZNO,
      `mail ${EMAIL}`,
    ])
    const { candidates } = await find(bytes)
    const values = [...new Set(valuesOf(candidates))]
    expect(values).toEqual(expect.arrayContaining([RRN, PHONE, CARD, EMAIL, ACCOUNT]))

    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', candidates, { outputs: ['pdf', 'text'] }, vault)
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    expect(result.pdf).toBeDefined()
    expect(result.text).toBeDefined()

    const check = await verifyNoResiduals(result.pdf!, values)
    expect(check).toEqual({ clean: true, found: [] })

    const text = decode(result.text!)
    for (const value of values) expect(text).not.toContain(value)
  }, 120_000)
})

// ── 7b. a span cut in two by a later one ──

describe('maskPii — a partly covered span', () => {
  it('refuses the text result instead of leaving the rest of a value', async () => {
    const bytes = await koreanPage(['성명 홍길동'])
    const page = await pageText(bytes)
    const name = page.indexOf('홍길동')
    expect(name).toBeGreaterThan(0)
    const wide: PiiCandidate = {
      id: 'drawn:1',
      fileId: 'file-a',
      kind: 'custom',
      pageIndex: 0,
      start: 0,
      end: name + 2,
      value: page.slice(0, name + 2),
      rects: [],
      direct: true,
      context: '',
      weak: false,
      occurrences: 1,
    }
    expect(wide.value.endsWith('홍길')).toBe(true)
    const narrow: PiiCandidate = {
      id: 'found:1',
      fileId: 'file-a',
      kind: 'name',
      pageIndex: 0,
      start: name,
      end: name + 3,
      value: '홍길동',
      rects: [],
      context: '',
      weak: false,
      occurrences: 1,
    }
    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', [wide, narrow], { outputs: ['text'] }, vault)
    expect(result).toEqual({ ok: false, reason: 'residual', values: ['홍길동'] })
    // Nothing was registered for a file that wrote nothing.
    expect(vault.size()).toBe(0)
  })
})

// ── 8. the mapping never becomes a file ──

describe('maskPii — mapping stays in memory', () => {
  it('returns the mapping and writes no file', async () => {
    const source = readFileSync(join(__dirname, '../src/main/pii-mask.ts'), 'utf8')
    expect(source).not.toMatch(/from ['"]node:fs['"]|require\(['"]node:fs['"]\)/)
    expect(source).not.toMatch(/writeFile|createWriteStream/)

    const bytes = await koreanPage(['성명 박영수'])
    const { candidates } = await find(bytes)
    const before = listFiles(process.cwd(), 1)
    const vault = new PseudonymVault()
    const result = await maskPii(bytes, 'file-a', candidates, { outputs: ['pdf', 'text'] }, vault)
    expect(result.ok).toBe(true)
    const after = listFiles(process.cwd(), 1)
    expect(after.filter((path) => !before.includes(path))).toEqual([])
  })
})

// ── 9. grade/class/number ──

describe('findPii — class number', () => {
  it('adds classNo candidates only when asked and masks them as {{학급N}}', async () => {
    const bytes = await koreanPage(['3학년 2반 15번', '3-2-15'])
    const off = await find(bytes)
    expect(off.candidates).toEqual([])

    const on = await find(bytes, { kinds: AMPLE_KINDS, classNo: true })
    expect(kindsOf(on.candidates)).toEqual(['classNo'])
    expect(valuesOf(on.candidates)).toEqual(['3학년 2반 15번', '3-2-15'])

    const vault = new PseudonymVault()
    const result = await maskPii(
      bytes,
      'file-a',
      on.candidates,
      { outputs: ['pdf', 'text'] },
      vault,
    )
    expect(result.ok, JSON.stringify(result)).toBe(true)
    if (!result.ok) return
    const text = decode(result.text!)
    expect(text).toContain('{{학급1}}')
    expect(text).toContain('{{학급2}}')
    expect(text).not.toContain('3학년 2반 15번')
    expect(text).not.toContain('3-2-15')
    expect(result.mapping).toEqual([
      { marker: '{{학급1}}', value: '3학년 2반 15번' },
      { marker: '{{학급2}}', value: '3-2-15' },
    ])
  })

  it('numbers class markers across files from the session table', async () => {
    const firstBytes = await koreanPage(['3학년 2반 15번'])
    const first = await find(firstBytes, { kinds: AMPLE_KINDS, classNo: true }, 'file-a')
    const secondBytes = await koreanPage(['3학년 2반 16번'])
    const second = await find(secondBytes, { kinds: AMPLE_KINDS, classNo: true }, 'file-b')

    const markers = { classNo: new Map<string, string>(), direct: new Map<string, string>() }
    const vault = new PseudonymVault()
    const a = await maskPii(
      firstBytes,
      'file-a',
      first.candidates,
      { outputs: ['text'], markers },
      vault,
    )
    const b = await maskPii(
      secondBytes,
      'file-b',
      second.candidates,
      { outputs: ['text'], markers },
      vault,
    )
    expect(a.ok, JSON.stringify(a)).toBe(true)
    expect(b.ok, JSON.stringify(b)).toBe(true)
    if (!a.ok || !b.ok) return
    expect(decode(a.text!)).toContain('{{학급1}}')
    // A different class number in the next file must not reuse the first marker.
    expect(decode(b.text!)).toContain('{{학급2}}')
    expect(decode(b.text!)).not.toContain('{{학급1}}')
    expect(b.mapping).toEqual([{ marker: '{{학급2}}', value: '3학년 2반 16번' }])
  })
})

// ── 10. the response never carries the page text ──

describe('findPii — response shape', () => {
  it('returns only values, offsets, rectangles and 12 characters of context', async () => {
    const line = `성명 박영수 연락처 ${PHONE} 끝`
    const bytes = await koreanPage([line])
    const { candidates } = await find(bytes)
    const json = JSON.stringify(candidates)
    expect(json).not.toContain(line)
    for (const candidate of candidates) {
      expect(Object.keys(candidate).sort()).toEqual([
        'context',
        'end',
        'fileId',
        'id',
        'kind',
        'occurrences',
        'pageIndex',
        'rects',
        'start',
        'value',
        'weak',
      ])
      expect(candidate.context.length).toBeLessThanOrEqual(26)
      expect(candidate.context).toContain('○○')
      expect(candidate.context).not.toContain(line)
    }
  })
})

// ── 11. the file changed after finding ──

describe('maskPii — moved offsets', () => {
  it('refuses with moved and writes nothing when the page text no longer matches', async () => {
    const bytes = await latinPage([PHONE])
    const { candidates } = await find(bytes)
    expect(candidates).toHaveLength(1)

    const changed = await latinPage([`prefix ${PHONE}`])
    const vault = new PseudonymVault()
    const result = await maskPii(changed, 'file-a', candidates, { outputs: ['pdf', 'text'] }, vault)
    expect(result).toEqual({ ok: false, reason: 'moved' })
    expect(vault.size()).toBe(0)
  })
})

// ── 12. shownValue (the review table's partial cover) ──

describe('shownValue', () => {
  it('covers each kind in the shapes the review table expects', () => {
    expect(shownValue('name', '김민수')).toBe('김○○')
    expect(shownValue('custom', '김민수')).toBe('김○○')
    expect(shownValue('name', '홍 길 동')).toBe('홍○○')
    expect(shownValue('phone', PHONE)).toBe('010-****-5678')
    expect(shownValue('rrn', RRN)).toBe('900101-*******')
    expect(shownValue('card', CARD)).toBe('4111-****-****-1111')
    expect(shownValue('account', ACCOUNT)).toBe('***-***-9012')
    expect(shownValue('bizno', BIZNO)).toBe('123-**-*****')
    expect(shownValue('email', EMAIL)).toBe('h***@example.com')
    expect(shownValue('address', '서울 강남구')).toBe('서울 …')
    expect(shownValue('other_id', 'A1234567')).toBe('A12***')
    expect(shownValue('classNo', '3학년 2반 15번')).toBe('3학년 2반 15번')
  })

  it('never returns an empty or unchanged cover', () => {
    for (const kind of [...AMPLE_KINDS, 'classNo'] as const) {
      const shown = shownValue(kind, kind === 'classNo' ? '3-2-15' : '1234')
      expect(shown.length).toBeGreaterThan(0)
      if (kind !== 'classNo') expect(shown).not.toBe('1234')
    }
  })
})
