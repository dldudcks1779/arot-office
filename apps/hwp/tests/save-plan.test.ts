import { basename, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  backupPathFor,
  bytesMatchFormat,
  needsBackup,
  withFormatExtension,
} from '../src/main/save-plan'
import { hwpFormatOfPath } from '../src/shared/ipc'

describe('needsBackup', () => {
  it('keeps the bytes a view is about to overwrite for the first time', () => {
    expect(needsBackup('C:/d/a.hwpx', true, new Set())).toBe(true)
  })

  it('does not back up a file this view already wrote in the session', () => {
    expect(needsBackup('C:/d/a.hwpx', true, new Set(['C:/d/a.hwpx']))).toBe(false)
  })

  it('has nothing to keep when the save creates the file', () => {
    expect(needsBackup('C:/d/new.hwp', false, new Set())).toBe(false)
  })

  it('treats another file as a first overwrite even after saving elsewhere', () => {
    expect(needsBackup('C:/d/b.hwp', true, new Set(['C:/d/a.hwp']))).toBe(true)
  })
})

describe('backupPathFor', () => {
  it('keeps the whole file name so .hwp and .hwpx twins do not share a backup', () => {
    expect(backupPathFor('C:/d/report.hwp')).toBe('C:/d/report.hwp.bak')
    expect(backupPathFor('C:/d/report.hwpx')).toBe('C:/d/report.hwpx.bak')
    expect(backupPathFor('C:/d/report.hwpx', null)).toBe('C:/d/report.hwpx.bak')
    expect(backupPathFor('C:/d/report.hwpx', '')).toBe('C:/d/report.hwpx.bak')
  })

  it('places backups in the configured folder with a parent tag and deterministic path hash', () => {
    const dir = join('D:', 'hwp-backups')
    const out = backupPathFor('C:/work/2026/report.hwpx', dir)
    expect(dirname(out)).toBe(dir)
    expect(basename(out)).toMatch(/^report\.hwpx\.2026\.[0-9a-f]{8}\.bak$/)
    expect(hwpFormatOfPath(out)).toBeNull()
    // deterministic across calls and Windows separator/case variations
    expect(backupPathFor('c:\\Work\\2026\\report.hwpx', dir)).toBe(out)
  })

  it('prevents collisions for same-named documents in different folders and same-named parents', () => {
    const dir = join('D:', 'hwp-backups')
    const a = backupPathFor('C:/work/2025/report.hwpx', dir)
    const b = backupPathFor('C:/work/2026/report.hwpx', dir)
    const c = backupPathFor('D:/archive/2026/report.hwpx', dir)
    const hwpTwin = backupPathFor('C:/work/2026/report.hwp', dir)
    expect(new Set([a, b, c, hwpTwin]).size).toBe(4)
  })

  it('omits unsafe or missing parent tags and caps overly long names', () => {
    const dir = join('D:', 'hwp-backups')
    const fromRoot = backupPathFor('C:/report.hwpx', dir)
    expect(basename(fromRoot)).toMatch(/^report\.hwpx\.[0-9a-f]{8}\.bak$/)

    const reservedParent = backupPathFor('C:/work/CON/report.hwpx', dir)
    expect(basename(reservedParent)).toMatch(/^report\.hwpx\.[0-9a-f]{8}\.bak$/)

    const longA = backupPathFor(`C:/work/2026/${'a'.repeat(235)}1.hwpx`, dir)
    const longB = backupPathFor(`C:/work/2026/${'a'.repeat(235)}2.hwpx`, dir)
    expect(basename(longA).length).toBeLessThanOrEqual(240)
    expect(basename(longB).length).toBeLessThanOrEqual(240)
    expect(longA).not.toBe(longB)
    expect(longA.endsWith('.bak')).toBe(true)
  })
})

describe('bytesMatchFormat', () => {
  const zip = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
  const ole = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00])

  it('accepts a ZIP container for hwpx and an OLE container for hwp', () => {
    expect(bytesMatchFormat(zip, 'hwpx')).toBe(true)
    expect(bytesMatchFormat(ole, 'hwp')).toBe(true)
  })

  it('refuses bytes of the other format', () => {
    expect(bytesMatchFormat(zip, 'hwp')).toBe(false)
    expect(bytesMatchFormat(ole, 'hwpx')).toBe(false)
  })

  it('refuses bytes too short to carry the signature', () => {
    expect(bytesMatchFormat(Uint8Array.from([0x50, 0x4b]), 'hwpx')).toBe(false)
    expect(bytesMatchFormat(new Uint8Array(), 'hwp')).toBe(false)
  })
})

describe('save target format', () => {
  it('reads the format off the file name, case-insensitively', () => {
    expect(hwpFormatOfPath('C:/d/a.hwp')).toBe('hwp')
    expect(hwpFormatOfPath('C:/d/a.HWPX')).toBe('hwpx')
    expect(hwpFormatOfPath('C:/d/a.hwp.bak')).toBeNull()
    expect(hwpFormatOfPath('C:/d/a.docx')).toBeNull()
  })

  it('appends the current format when Save As returns a bare name', () => {
    expect(withFormatExtension('C:/d/report', 'hwpx')).toBe('C:/d/report.hwpx')
    expect(withFormatExtension('C:/d/report.hwp', 'hwpx')).toBe('C:/d/report.hwp')
  })
})
