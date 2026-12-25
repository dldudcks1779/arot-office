import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import JSZip from 'jszip'
import { openPptx, savePptx, savePptxToFile, commitSaved, addElement } from '../src/index'

const here = dirname(fileURLToPath(import.meta.url))
const fx = (name: string) => readFileSync(join(here, 'fixtures', name))
const out = () => join(mkdtempSync(join(tmpdir(), 'save-stream-')), 'out.pptx')

describe('savePptxToFile', () => {
  it('writes a package that reopens with the same slides as the in-memory save', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const target = out()
    await savePptxToFile(opened, target)

    const fromDisk = await openPptx(readFileSync(target))
    const fromMemory = await openPptx(
      await savePptx(await openPptx(fx('01_standard_business.pptx'))),
    )
    expect(fromDisk.deck.slides.length).toBe(fromMemory.deck.slides.length)
    expect([...fromDisk.archive.entries.keys()].sort()).toEqual(
      [...fromMemory.archive.entries.keys()].sort(),
    )
  })

  it('carries unsaved edits into the streamed file', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    addElement(opened.deck.slides[0]!, {
      kind: 'textbox',
      offset: { x: 914400, y: 914400, cx: 6096000, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'streamed edit', bold: true, fontSize: 28 }] }],
    })
    const target = out()
    await savePptxToFile(opened, target)

    const reopened = await openPptx(readFileSync(target))
    const xml = reopened.archive.readText(reopened.deck.slides[0]!.path)!
    expect(xml).toContain('streamed edit')
  })

  it('stores already-compressed media instead of deflating it again', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const target = out()
    await savePptxToFile(opened, target)

    const zip = await JSZip.loadAsync(readFileSync(target))
    const sizes = (name: string) =>
      (
        zip.files[name] as unknown as {
          _data: { compressedSize: number; uncompressedSize: number }
        }
      )._data
    const media = Object.keys(zip.files).filter((name) => /\.(png|jpe?g|gif)$/i.test(name))
    expect(media.length).toBeGreaterThan(0)
    // STORE leaves the bytes untouched, so the two sizes match exactly
    for (const name of media) {
      const { compressedSize, uncompressedSize } = sizes(name)
      expect(compressedSize, name).toBe(uncompressedSize)
    }
    // xml parts are still deflated
    const xml = sizes('ppt/presentation.xml')
    expect(xml.compressedSize).toBeLessThan(xml.uncompressedSize)
  })

  it('writes standard local file headers with no bit 3 data descriptors for PowerPoint 2007/2010 compatibility', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const before = new Map(opened.archive.entries)
    const target = out()
    await savePptxToFile(opened, target)

    const file = readFileSync(target)
    const end = file.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
    expect(end).toBeGreaterThanOrEqual(0)
    const entryCount = file.readUInt16LE(end + 10)
    let at = file.readUInt32LE(end + 16)

    const entries = new Map<
      string,
      { flags: number; method: number; crc32: number; packed: number; unpacked: number }
    >()
    for (let i = 0; i < entryCount; i++) {
      expect(file.readUInt32LE(at)).toBe(0x02014b50)
      const cdFlags = file.readUInt16LE(at + 8)
      const cdMethod = file.readUInt16LE(at + 10)
      const cdCrc = file.readUInt32LE(at + 16)
      const cdPacked = file.readUInt32LE(at + 20)
      const cdUnpacked = file.readUInt32LE(at + 24)
      const nameLen = file.readUInt16LE(at + 28)
      const name = file.toString('utf8', at + 46, at + 46 + nameLen)
      const local = file.readUInt32LE(at + 42)

      expect(file.readUInt32LE(local)).toBe(0x04034b50)
      const lfFlags = file.readUInt16LE(local + 6)
      const lfMethod = file.readUInt16LE(local + 8)
      const lfCrc = file.readUInt32LE(local + 14)
      const lfPacked = file.readUInt32LE(local + 18)
      const lfUnpacked = file.readUInt32LE(local + 22)

      // No bit 3 data descriptor in either header, and LFH matches CDH
      expect(cdFlags & 0x8, name).toBe(0)
      expect(lfFlags & 0x8, name).toBe(0)
      expect(lfFlags, name).toBe(cdFlags)
      expect(lfMethod, name).toBe(cdMethod)
      expect(lfCrc, name).toBe(cdCrc)
      expect(lfPacked, name).toBe(cdPacked)
      expect(lfUnpacked, name).toBe(cdUnpacked)

      if (!name.endsWith('/') && before.get(name)!.length > 0) {
        expect(lfUnpacked, name).toBeGreaterThan(0)
        expect(lfPacked, name).toBeGreaterThan(0)
      }

      entries.set(name, {
        flags: cdFlags,
        method: cdMethod,
        crc32: cdCrc,
        packed: cdPacked,
        unpacked: cdUnpacked,
      })
      at += 46 + nameLen + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32)
    }

    const media = [...entries.entries()].filter(([name]) => /\.(png|jpe?g|gif)$/i.test(name))
    expect(media.length).toBeGreaterThan(0)
    for (const [name, info] of media) {
      expect(info.method, name).toBe(0)
      expect(info.packed, name).toBe(info.unpacked)
    }

    const pres = entries.get('ppt/presentation.xml')!
    expect(pres.method).toBe(8)
    expect(pres.packed).toBeLessThan(pres.unpacked)

    const reopened = await openPptx(file)
    expect([...reopened.archive.entries.keys()].sort()).toEqual([...before.keys()].sort())
    for (const [path, bytes] of before) {
      expect(Buffer.from(reopened.archive.readBytes(path)!).equals(Buffer.from(bytes)), path).toBe(
        true,
      )
    }
  })

  // commitSaved replaced the post-save reopen; a save snapshots the dirty slides
  // before it streams, so an edit committed after that snapshot is not in the
  // file. Clearing it anyway reported the deck clean and dropped the edit.
  it('commitSaved: an edit committed after the save snapshot stays dirty and reaches the next save', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const slide = opened.deck.slides[0]!
    addElement(slide, {
      kind: 'textbox',
      offset: { x: 914400, y: 914400, cx: 6096000, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'BEFORE_SNAPSHOT' }] }],
    })
    // buildZip runs synchronously inside savePptx, so the snapshot is taken
    // before the statement below and the second edit lands after it.
    const write = savePptx(opened)
    addElement(slide, {
      kind: 'textbox',
      offset: { x: 914400, y: 2286000, cx: 6096000, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'AFTER_SNAPSHOT' }] }],
    })
    await write
    commitSaved(opened)

    expect(slide.structureDirty).toBe(true)

    const reopened = await openPptx(await savePptx(opened))
    const xml = reopened.archive.readText(slide.path)!
    expect(xml).toContain('BEFORE_SNAPSHOT')
    expect(xml).toContain('AFTER_SNAPSHOT')
  })

  it('commitSaved: a slide first edited during the save is written by the next save', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const slide = opened.deck.slides[1]!
    const write = savePptx(opened)
    addElement(slide, {
      kind: 'textbox',
      offset: { x: 914400, y: 914400, cx: 6096000, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'SLIDE_CLEAN_AT_SNAPSHOT' }] }],
    })
    await write
    commitSaved(opened)

    expect(slide.structureDirty).toBe(true)
    const reopened = await openPptx(await savePptx(opened))
    expect(reopened.archive.readText(slide.path)).toContain('SLIDE_CLEAN_AT_SNAPSHOT')
  })

  // commitSaved replaces the post-save reopen; a stale anchor would silently
  // revert the first edit on the second save.
  it('commitSaved: two consecutive edit+save cycles keep both edits', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const slide = opened.deck.slides[0]!
    addElement(slide, {
      kind: 'textbox',
      offset: { x: 914400, y: 914400, cx: 6096000, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'FIRST_CYCLE_EDIT' }] }],
    })
    await savePptx(opened)
    commitSaved(opened)
    expect(slide.structureDirty).toBeUndefined()

    addElement(slide, {
      kind: 'textbox',
      offset: { x: 914400, y: 2286000, cx: 6096000, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'SECOND_CYCLE_EDIT' }] }],
    })
    const finalBytes = await savePptx(opened)

    const reopened = await openPptx(finalBytes)
    const xml = reopened.archive.readText(slide.path)!
    expect(xml).toContain('FIRST_CYCLE_EDIT')
    expect(xml).toContain('SECOND_CYCLE_EDIT')
  })
})

describe('savePptxToFile error containment', () => {
  it('rejects instead of throwing past the caller when the target is unwritable', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    let uncaught: unknown = null
    const onUncaught = (error: unknown) => {
      uncaught = error
    }
    process.on('uncaughtException', onUncaught)
    try {
      await expect(savePptxToFile(opened, '/definitely/not/a/directory/out.pptx')).rejects.toThrow()
      await new Promise((resolve) => setTimeout(resolve, 200))
    } finally {
      process.off('uncaughtException', onUncaught)
    }
    expect(uncaught).toBeNull()
  })
})
