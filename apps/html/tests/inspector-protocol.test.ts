import { describe, expect, it } from 'vitest'
import {
  isFromInspector,
  readExtraSids,
  readPanMessage,
  readPaperReport,
  readSlideReport,
} from '../src/renderer/preview/inspector-protocol'

describe('isFromInspector', () => {
  it('accepts well-formed inspector messages', () => {
    expect(isFromInspector({ type: 'gx:ready', version: 3, title: 't', docHeight: 10 })).toBe(true)
    expect(isFromInspector({ type: 'gx:zoom', version: 1, delta: 5 })).toBe(true)
    expect(isFromInspector({ type: 'gx:landed', version: 1, index: 2 })).toBe(true)
    expect(isFromInspector({ type: 'gx:pan', version: 1, phase: 'move', dx: 3, dy: -4 })).toBe(true)
  })

  it('rejects forged or malformed shapes', () => {
    expect(isFromInspector(null)).toBe(false)
    expect(isFromInspector('gx:ready')).toBe(false)
    // Unknown tag, even with the gx: prefix.
    expect(isFromInspector({ type: 'gx:evil', version: 1 })).toBe(false)
    // Version is required and numeric (the App matches it against live parse maps).
    expect(isFromInspector({ type: 'gx:ready', title: 't' })).toBe(false)
    expect(isFromInspector({ type: 'gx:ready', version: '3' })).toBe(false)
    expect(isFromInspector({ type: 'gx:ready', version: Number.NaN })).toBe(false)
  })
})

describe('readExtraSids', () => {
  it('keeps the sids in click order, once each', () => {
    expect(readExtraSids([7, 3, 7, 12])).toEqual([7, 3, 12])
    expect(readExtraSids([])).toEqual([])
  })

  it('drops what is not a sid and caps a list nobody clicked together', () => {
    expect(readExtraSids('7')).toEqual([])
    expect(readExtraSids([null, '4', 2.5, -1, 9])).toEqual([9])
    expect(readExtraSids(Array.from({ length: 5000 }, (_, i) => i))).toHaveLength(200)
  })
})

describe('readPaperReport', () => {
  it('passes a sheet count with a plain colour', () => {
    expect(readPaperReport({ pages: 12, sheet: 'rgb(255, 255, 255)' })).toEqual({
      pages: 12,
      sheet: 'rgb(255, 255, 255)',
    })
    expect(readPaperReport({ pages: 1, sheet: '#1f2a44' })).not.toBeNull()
    expect(readPaperReport({ pages: 3, sheet: 'rgba(0, 0, 0, 0.5)' })).not.toBeNull()
  })

  it('rejects counts and colours a forged message could carry', () => {
    expect(readPaperReport({ pages: 0, sheet: '#fff' })).toBeNull()
    expect(readPaperReport({ pages: 1.5, sheet: '#fff' })).toBeNull()
    expect(readPaperReport({ pages: '3', sheet: '#fff' })).toBeNull()
    expect(readPaperReport({ pages: 2, sheet: 'url(https://example.com/x)' })).toBeNull()
    expect(readPaperReport({ pages: 2, sheet: 'red; background: url(x)' })).toBeNull()
    expect(readPaperReport({ pages: 2, sheet: 42 })).toBeNull()
  })
})

describe('readSlideReport', () => {
  const base = { count: 3, current: 1, width: 1000, height: 600 }

  it('keeps valid sids and a px or viewport canvas', () => {
    expect(
      readSlideReport({ ...base, sids: [4, null, 9], canvas: { width: 1920, height: 1080 } }),
    ).toEqual({
      ...base,
      sids: [4, null, 9],
      canvas: { width: 1920, height: 1080 },
    })
    expect(readSlideReport({ ...base, sids: [1, 2, 3], canvas: 'viewport' })).toEqual({
      ...base,
      sids: [1, 2, 3],
      canvas: 'viewport',
    })
  })

  it('turns a bad sid list into all nulls and a bad canvas into null', () => {
    for (const sids of [undefined, [1, 2], [1, 2, 3, 4], [1, -1, 2], [1, 1.5, 2], [1, '2', 3]]) {
      expect(readSlideReport({ ...base, sids, canvas: 'viewport' })?.sids).toEqual([
        null,
        null,
        null,
      ])
    }
    for (const canvas of [
      undefined,
      null,
      'fill',
      { width: 99, height: 600 },
      { width: 8001, height: 600 },
      { width: 800.5, height: 600 },
      { width: '800', height: 600 },
    ]) {
      expect(readSlideReport({ ...base, sids: [1, 2, 3], canvas })?.canvas).toBeNull()
    }
    expect(readSlideReport({ ...base, sids: [1, 2, 3] })?.canvas).toBeNull()
  })

  it('still rejects counts and sizes a deck cannot have', () => {
    expect(readSlideReport({ ...base, current: 0.5 })).toBeNull()
    expect(readSlideReport({ ...base, width: 0 })).toBeNull()
    expect(readSlideReport({ ...base, count: -1 })).toBeNull()
  })
})

describe('readPanMessage', () => {
  it('passes each phase with finite travel', () => {
    expect(readPanMessage({ phase: 'start', dx: 0, dy: 0 })).toEqual({
      phase: 'start',
      dx: 0,
      dy: 0,
    })
    expect(readPanMessage({ phase: 'move', dx: -12.5, dy: 3 })).toEqual({
      phase: 'move',
      dx: -12.5,
      dy: 3,
    })
    expect(readPanMessage({ phase: 'end', dx: 10_000, dy: -10_000 })).not.toBeNull()
  })

  it('rejects an unknown phase or impossible travel', () => {
    expect(readPanMessage({ phase: 'tap', dx: 0, dy: 0 })).toBeNull()
    expect(readPanMessage({ phase: 'move', dx: Number.NaN, dy: 0 })).toBeNull()
    expect(readPanMessage({ phase: 'move', dx: Infinity, dy: 0 })).toBeNull()
    expect(readPanMessage({ phase: 'move', dx: 10_001, dy: 0 })).toBeNull()
    expect(readPanMessage({ phase: 'move', dx: '1', dy: 0 })).toBeNull()
    expect(readPanMessage({ dx: 1, dy: 1 })).toBeNull()
  })
})
