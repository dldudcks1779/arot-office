import { describe, expect, it } from 'vitest'
import { normalizeOle2FreeSlots } from '../src/ole2-padding'

describe('OLE directory padding from Office crypto', () => {
  it('normalizes only FAT entries after the actual file sectors', () => {
    const file = Buffer.alloc(4 * 512)
    const end = 0xfffffffe
    const free = 0xffffffff
    Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(file)
    file.writeUInt16LE(9, 30)
    file.writeUInt16LE(6, 32)
    file.writeUInt32LE(1, 48)
    file.writeUInt32LE(end, 60)
    file.writeUInt32LE(end, 68)
    for (let offset = 76; offset < 512; offset += 4) file.writeUInt32LE(free, offset)
    file.writeUInt32LE(0, 76)
    for (let offset = 512; offset < 1024; offset += 4) file.writeUInt32LE(end, offset)
    file.writeUInt32LE(0xfffffffd, 512)
    const original = Buffer.from(file)
    const expected = Buffer.from(file)
    expected.fill(0xff, 512 + 3 * 4, 1024)
    const fixed = normalizeOle2FreeSlots(file)
    expect(fixed).not.toBeNull()
    expect(Buffer.from(fixed!)).toEqual(expected)
    expect(file).toEqual(original)
    expect(normalizeOle2FreeSlots(expected)).toBeNull()
  })
})
