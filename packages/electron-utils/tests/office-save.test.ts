import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  availableOfficePath,
  officeTarget,
  confirmOfficeExtension,
  writeOfficeFile,
  writeWordFile,
} from '../src/office-save'

describe('Arot Office local saves', () => {
  it.each(['docx', 'xlsx', 'pptx', 'hwpx'] as const)('forces %s for editable documents', ext => {
    const old = ext.slice(0, -1)
    expect(officeTarget('계획', ext)).toBe('계획.' + ext)
    expect(officeTarget('계획.' + old.toUpperCase(), ext)).toBe('계획.' + ext)
    expect(officeTarget('계획.' + old + '.' + ext, ext)).toBe('계획.' + ext)
    expect(officeTarget('계획.' + ext, ext)).toBe('계획.' + ext)
    expect(officeTarget('v1.2', ext)).toBe('v1.2.' + ext)
  })

  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'arot-save-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it.each(['docx', 'xlsx', 'pptx'])(
    'keeps the first original across saves of a %s',
    async (ext) => {
      const path = join(dir, '기안.' + ext)
      const owner = {}
      const original = Buffer.from([0, 255, 127, 15, 0, 3])
      await writeFile(path, original)
      await writeFile(path + '.bak', 'older')
      await writeOfficeFile(owner, path, Buffer.from('first'))
      await writeOfficeFile(owner, path, Buffer.from('second'))
      expect(await readFile(path + '.bak', 'utf8')).toBe('older')
      expect(await readFile(path + '.1.bak')).toEqual(original)
      expect(await readdir(dir)).toHaveLength(3)
      expect(await readFile(path, 'utf8')).toBe('second')
      await writeOfficeFile({}, path, Buffer.from('third'))
      expect(await readFile(path + '.2.bak', 'utf8')).toBe('second')
    },
  )

  it.each(['docx', 'pptx', 'xlsx'])('preserves untouched %s package bytes on disk', async (ext) => {
    const fixture = join(import.meta.dirname, '../../../apps/shell/build/shell-new/blank.' + ext)
    const bytes = await readFile(fixture)
    const path = join(dir, 'round-trip.' + ext)
    await writeFile(path, bytes)
    if (ext === 'docx') await writeWordFile({}, path, bytes, false)
    else {
      await writeOfficeFile(
        {},
        path,
        (temp) => copyFile(fixture, temp),
        ext === 'pptx' ? { slides: true } : { source: fixture },
      )
    }
    expect(await readFile(path)).toEqual(bytes)
    expect(await readFile(path + '.bak')).toEqual(bytes)
  })

  it('picks an unused sibling and asks before replacing a normalized name', async () => {
    const path = join(dir, '표.xlsx')
    await writeFile(path, 'original')
    await writeFile(join(dir, '표 (1).xlsx'), 'existing')
    expect(availableOfficePath(path)).toBe(join(dir, '표 (2).xlsx'))
    const ask = vi.fn(async () => ({ response: 1 }))
    expect(await confirmOfficeExtension(join(dir, '표.xls'), path, ask)).toBe(false)
    expect(await confirmOfficeExtension(path, path, ask)).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('keeps cleartext originals when the writer is setting an open password', async () => {
    const path = join(dir, 'sample.docx')
    await writeFile(path, 'original')
    await expect(writeWordFile({}, path, Buffer.from('encrypted'), true)).rejects.toThrow(
      '다른 이름으로 저장',
    )
    expect(await readdir(dir)).toEqual(['sample.docx'])
    expect(await readFile(path, 'utf8')).toBe('original')
  })

  it('never publishes a truncated streamed deck or a mismatched staged workbook', async () => {
    const path = join(dir, 'sample.pptx')
    await writeFile(path, 'original')
    const writer = (temp: string) => writeFile(temp, 'incomplete')
    await expect(writeOfficeFile({}, path, writer, { slides: true })).rejects.toThrow()
    await expect(writeOfficeFile({}, path, writer, { source: path })).rejects.toThrow()
    expect(await readFile(path, 'utf8')).toBe('original')
    expect(await readdir(dir)).toEqual(['sample.pptx'])
  })

  it('preserves an external change made while saving', async () => {
    const path = join(dir, 'sample.xlsx')
    await writeFile(path, 'before')
    const writer = async (temp: string) => {
      await writeFile(temp, 'new')
      await writeFile(path, 'external change')
    }
    await expect(writeOfficeFile({}, path, writer)).rejects.toThrow('다른 이름으로 저장')
    expect(await readFile(path, 'utf8')).toBe('external change')
  })
})
