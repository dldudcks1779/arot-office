import { describe, expect, it } from 'vitest'
import { PseudonymVault } from '../src/pseudonym'
import { detectKoreanPii } from '../src/pseudonym/pii-rules'

/** `sure`, `doubtful` or nothing for the account in the line; the number has to be the whole value. */
function reading(line: string, number: string): 'sure' | 'doubtful' | null {
  const found = detectKoreanPii(line).filter((span) => span.kind === 'account')
  if (found.length === 0) return null
  expect(found.map((span) => span.value)).toEqual([number])
  expect(line.slice(found[0]!.start, found[0]!.end)).toBe(number)
  return found[0]!.doubtful ? 'doubtful' : 'sure'
}

// made-up numbers: no bank gives out one that starts with 000
const N = '000-1200-345601'

describe('a bank account after its label', () => {
  it.each([
    `계좌번호: ${N}`,
    `계좌번호: 국민은행 ${N}`,
    `계좌번호 국민 ${N}`,
    `계좌번호: 국민은행: ${N}`,
    `계좌번호 | 신한은행 ${N}`,
    `계좌번호\t하나은행\t${N}`,
    `계좌번호\n우리은행 ${N}`,
    `계좌번호(농협) ${N}`,
    `계좌번호: KB국민은행 ${N}`,
    `계좌번호: 가온은행 ${N}`,
    `계좌번호: 한빛새마을금고 ${N}`,
    `입금계좌 농협 ${N}`,
    `입금 계좌: NH농협은행 ${N}`,
    `환불 계좌 카카오뱅크 ${N}`,
    `계 좌 번 호 국민은행 ${N}`,
  ])('is found: %s', (line) => {
    expect(reading(line, N)).toBe('sure')
  })

  it('is found whole when it has four parts', () => {
    const number = '000-0123-4567-81'
    expect(reading(`계좌번호: 농협은행 ${number}`, number)).toBe('sure')
  })
})

describe('a number right after the name of a bank', () => {
  it.each([`국민은행 ${N}`, `국민 ${N}`, `지역농협 ${N}`, `송금: 토스뱅크 ${N} (문해솔)`])(
    'is an account: %s',
    (line) => {
      expect(reading(line, N)).toBe('sure')
    },
  )

  it.each([
    ['국민은행 2026-1234-5678', '2026-1234-5678'], // may be numbered by year
    ['우리은행 000-12-34567', '000-12-34567'], // written like a business number
    ['하나 12-345-6789', '12-345-6789'], // shorter than any account
    [`가온은행 ${N}`, N], // no bank this knows, and no label
  ])('is left to the person where it may be something else: %s', (line, number) => {
    expect(reading(line, number)).toBe('doubtful')
  })

  it.each([
    '국민은행 2026-12-23 방문',
    '우리 2026-12-23 회의',
    '계좌 2026-12-23 개설',
    '기업 2026-1-5 설립',
    '국민은행 02-1234-5678',
    '국민은행 010-1234-5678',
    '하나은행 080-123-4567',
    '신한은행 1588-1234',
    '문서번호: 국민은행 000-1234-567890',
    '접수번호 하나 000-1234-567890',
    '국민은행 계약번호 000-1234-567890',
    '국민은행 제000-1234-567890호',
    '전국민 000-1234-567890',
    '국민은행은 000-1234-567890',
    '국민은행 82-10-1234-5678-90-12',
  ])('is no account: %s', (line) => {
    expect(reading(line, '')).toBeNull()
  })
})

it('gives the AI of the Hangul editor a marker in place of the number, and takes it back', () => {
  const vault = new PseudonymVault()
  const line = `입금은 계좌번호: 국민은행 ${N} 로 부탁드립니다.`
  const hidden = vault.maskText(line)
  expect(hidden).not.toContain(N)
  expect(hidden).toContain('국민은행')
  expect(vault.unmaskText(hidden)).toBe(line)
})
