import { describe, expect, it } from 'vitest'
import {
  PseudonymVault,
  UnknownPseudonymTagError,
  adjustFollowingParticle,
  codaOf,
  detectKoreanPii,
  evaluatePrivateField,
  isValidKoreanBizNo,
  isValidKoreanRrn,
  isValidLuhn,
} from '../src/pseudonym'

// Helper to synthesize a mathematically valid test-only Korean RRN (not a real person)
function makeFakeRrn(yymmdd: string, gender: string, serial5: string): string {
  const base12 = `${yymmdd}${gender}${serial5}`
  const weights = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5]
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(base12[i]) * weights[i]
  const g = Number(gender)
  const check = g >= 5 && g <= 8 ? (13 - (sum % 11)) % 10 : (11 - (sum % 11)) % 10
  return `${yymmdd}-${gender}${serial5}${check}`
}

function makeFakeBizNo(prefix9: string): string {
  const weights = [1, 3, 7, 1, 3, 7, 1, 3, 5]
  let sum = 0
  for (let i = 0; i < 9; i++) sum += Number(prefix9[i]) * weights[i]
  sum += Math.floor((Number(prefix9[8]) * 5) / 10)
  const check = (10 - (sum % 10)) % 10
  return `${prefix9.slice(0, 3)}-${prefix9.slice(3, 5)}-${prefix9.slice(5)}${check}`
}

describe('Korean postposition agreement', () => {
  it('detects coda and rieul correctly for Hangul, digits, and Latin letters', () => {
    expect(codaOf('김가람')).toEqual({ hasCoda: true, isRieul: false })
    expect(codaOf('김민수')).toEqual({ hasCoda: false, isRieul: false })
    expect(codaOf('서울')).toEqual({ hasCoda: true, isRieul: true })
    expect(codaOf('100')).toEqual({ hasCoda: true, isRieul: false })
    expect(codaOf('2')).toEqual({ hasCoda: false, isRieul: false })
  })

  it('adjusts following particles for vowel, coda, and rieul endings', () => {
    expect(adjustFollowingParticle('김민수', '은 신청인이다.')).toBe('는 신청인이다.')
    expect(adjustFollowingParticle('김가람', '는 신청인이다.')).toBe('은 신청인이다.')
    expect(adjustFollowingParticle('김민수', '이 제출하였다.')).toBe('가 제출하였다.')
    expect(adjustFollowingParticle('김가람', '를 확인하였다.')).toBe('을 확인하였다.')
    expect(adjustFollowingParticle('서울', '으로 이동한다.')).toBe('로 이동한다.')
    expect(adjustFollowingParticle('부산', '로 이동한다.')).toBe('으로 이동한다.')
    expect(adjustFollowingParticle('제주', '으로 이동한다.')).toBe('로 이동한다.')
  })
})

describe('Korean PII detectors', () => {
  it('validates checksums for RRN, BizNo, and Luhn card numbers', () => {
    const rrn = makeFakeRrn('850315', '1', '23456')
    expect(isValidKoreanRrn(rrn)).toEqual({ valid: true, hint: '1980년대·남' })
    expect(isValidKoreanRrn('850315-1234569').valid).toBe(false)
    expect(isValidKoreanRrn('851332-1234567').valid).toBe(false)

    const biz = makeFakeBizNo('123456789')
    expect(isValidKoreanBizNo(biz)).toBe(true)
    expect(isValidKoreanBizNo('123-45-67890')).toBe(false)

    expect(isValidLuhn('4111-1111-1111-1111')).toBe(true)
    expect(isValidLuhn('4111-1111-1111-1112')).toBe(false)
    expect(isValidLuhn('0000-0000-0000-0000')).toBe(false)
  })

  it('masks real values while ignoring lookalikes and blank-form placeholders', () => {
    const rrn = makeFakeRrn('920720', '2', '10203')
    const sample = [
      '성명: 김민수',
      `주민등록번호: ${rrn}`,
      '연락처: 010-2345-6789',
      '이메일: minsu.test@example.com',
      '주소: 서울특별시 종로구 세종대로 209',
      `법인등록번호: ${rrn}`,
      '성명: ○○○',
      '성명: 홍길동',
    ].join('\n')

    const spans = detectKoreanPii(sample, { level: 'standard' })
    const kinds = spans.map((s) => s.kind)
    expect(kinds).toContain('name')
    expect(kinds).toContain('rrn')
    expect(kinds).toContain('phone')
    expect(kinds).toContain('email')
    expect(kinds).toContain('address')
    // Lookalike (법인등록번호) and placeholders (○○○, 홍길동) must not fire
    expect(spans.filter((s) => s.kind === 'rrn')).toHaveLength(1)
    expect(spans.some((s) => s.value.includes('홍길동') || s.value.includes('○'))).toBe(false)
  })
})

describe('PseudonymVault and local-calc', () => {
  it('masks consistently, restores with Korean particle agreement, and fails closed on unknown tags', () => {
    const rrn = makeFakeRrn('880510', '1', '54321')
    const vault = new PseudonymVault('standard')
    const input = `성명: 김민수\n주민등록번호: ${rrn}\n신청인 김민수 확인 요청`

    const masked = vault.maskText(input)
    expect(masked).not.toContain('김민수')
    expect(masked).not.toContain(rrn)
    expect(masked).toContain('{{성명1}}')
    expect(masked).toContain('{{주민번호1|1980년대·남}}')
    // Re-occurrence without label is also masked consistently
    expect(masked).toContain('신청인 {{성명1}} 확인 요청')

    // Restore with particle agreement (김민수 has no coda -> 은 becomes 는)
    const restored = vault.unmaskText('{{성명1}}은 제출을 완료하였습니다.', {
      adjustParticles: true,
    })
    expect(restored).toBe('김민수는 제출을 완료하였습니다.')

    // Fail-closed on unknown pseudonym tag
    expect(() => vault.unmaskText('{{성명99}} 제출')).toThrow(UnknownPseudonymTagError)

    // Local privacy-preserving calculation
    expect(
      evaluatePrivateField(vault, {
        op: 'age',
        tag: '{{주민번호1|1980년대·남}}',
        asOf: '2026-06-01',
      }),
    ).toEqual({ ok: true, value: 38 })
    expect(evaluatePrivateField(vault, { op: 'sex', tag: '주민번호1' })).toEqual({
      ok: true,
      value: '남',
    })
    expect(evaluatePrivateField(vault, { op: 'count', kind: 'name' })).toEqual({
      ok: true,
      value: 1,
    })
  })
})
