import { describe, expect, it } from 'vitest'
import {
  fnv1a64Hex,
  inkFingerprint,
  inkFingerprintText,
  roundInkCoord,
  roundInkPaths,
} from '../src/shared/ink-fingerprint'

/** Reference FNV-1a 64 over raw bytes, written out independently of the module */
function bytesHash(bytes: number[]): string {
  let h = 0xcbf29ce484222325n
  for (const b of bytes) h = ((h ^ BigInt(b)) * 0x100000001b3n) % 2n ** 64n
  return h.toString(16).padStart(16, '0')
}

describe('roundInkCoord', () => {
  it('rounds to two decimals', () => {
    expect(roundInkCoord(12.344)).toBe(12.34)
    expect(roundInkCoord(12.346)).toBe(12.35)
    expect(roundInkCoord(100)).toBe(100)
    expect(roundInkCoord(-3.14159)).toBe(-3.14)
  })

  it('turns negative zero into zero', () => {
    expect(Object.is(roundInkCoord(-0), 0)).toBe(true)
    expect(Object.is(roundInkCoord(-0.001), 0)).toBe(true)
  })

  it('survives a float32 round trip (what PDFium hands back)', () => {
    for (const v of [12.35, 595.28, 0.01, 14399.99, -20.5]) {
      expect(roundInkCoord(Math.fround(v))).toBe(roundInkCoord(v))
    }
  })
})

describe('fnv1a64Hex', () => {
  it('matches the published FNV-1a 64-bit vectors', () => {
    expect(fnv1a64Hex('')).toBe('cbf29ce484222325')
    expect(fnv1a64Hex('a')).toBe('af63dc4c8601ec8c')
    expect(fnv1a64Hex('foobar')).toBe('85944171f73967e8')
  })

  it('hashes the UTF-8 bytes', () => {
    // 'é' is the two UTF-8 bytes C3 A9, not the one UTF-16 unit E9
    expect(fnv1a64Hex('é')).toBe(bytesHash([0xc3, 0xa9]))
    expect(fnv1a64Hex('é')).not.toBe(bytesHash([0xe9]))
  })

  it('is always 16 lowercase hex digits', () => {
    for (const s of ['', '1,2', 'x;y', '10.5,20.25;30,40'])
      expect(fnv1a64Hex(s)).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('inkFingerprint', () => {
  it('joins numbers with "," and paths with ";"', () => {
    expect(
      inkFingerprintText([
        [10.004, 20, 30.5, -0],
        [1, 2],
      ]),
    ).toBe('10,20,30.5,0;1,2')
  })

  it('is the FNV-1a of that text', () => {
    const paths = [
      [10, 20, 30.5, 40.25],
      [1, 2, 3, 4],
    ]
    expect(inkFingerprint(paths)).toBe(fnv1a64Hex('10,20,30.5,40.25;1,2,3,4'))
  })

  it('agrees for raw and rounded paths, so a fresh write always matches', () => {
    const raw = [[10.00412, 20.99999, 30.123, 40.5551]]
    expect(inkFingerprint(roundInkPaths(raw))).toBe(inkFingerprint(raw))
    expect(roundInkPaths(raw)).toEqual([[10, 21, 30.12, 40.56]])
  })

  it('changes when another app moves a point or splits a path', () => {
    const base = inkFingerprint([[1, 2, 3, 4]])
    expect(inkFingerprint([[1, 2, 3, 4.01]])).not.toBe(base)
    expect(
      inkFingerprint([
        [1, 2],
        [3, 4],
      ]),
    ).not.toBe(base)
  })
})
