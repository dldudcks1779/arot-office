import { describe, expect, it } from 'vitest'
import { canHearBeside, effortOf, type Computer } from '../src/effort'

const GB = 1024 ** 3
const pc = (rest: Partial<Computer> = {}): Computer => ({
  parallel: 16,
  totalBytes: 31 * GB,
  freeBytes: 8 * GB,
  platform: 'win32',
  ...rest,
})

describe('how much of the computer hearing takes', () => {
  it('is half of it, and two pieces at once where there is room for a second model', () => {
    expect(effortOf(false, pc())).toEqual({ threads: 8, atOnce: 2 })
    expect(effortOf(false, pc({ parallel: 64 }))).toEqual({ threads: 8, atOnce: 2 })
    expect(effortOf(false, pc({ parallel: 12 }))).toEqual({ threads: 6, atOnce: 1 })
    expect(effortOf(false, pc({ parallel: 1 }))).toEqual({ threads: 1, atOnce: 1 })
  })

  it('is one model on a computer with 8 GB, or one that is full', () => {
    expect(effortOf(false, pc({ totalBytes: 7.8 * GB }))).toEqual({ threads: 8, atOnce: 1 })
    expect(effortOf(false, pc({ freeBytes: 3 * GB }))).toEqual({ threads: 8, atOnce: 1 })
    const mac = pc({ freeBytes: GB / 10, platform: 'darwin' })
    expect(effortOf(false, mac)).toEqual({ threads: 8, atOnce: 2 })
  })

  it('is nothing beside a recording where somebody could notice it', () => {
    expect(canHearBeside(pc({ parallel: 8 }))).toBe(true)
    expect(canHearBeside(pc({ parallel: 4 }))).toBe(false)
    expect(canHearBeside(pc({ totalBytes: 7.8 * GB }))).toBe(false)
    expect(canHearBeside(pc({ freeBytes: 3 * GB }))).toBe(false)
  })

  it('makes way for a recording', () => {
    expect(effortOf(true, pc())).toEqual({ threads: 4, atOnce: 1 })
    expect(effortOf(true, pc({ parallel: 4 }))).toEqual({ threads: 2, atOnce: 1 })
  })
})
