import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDocx } from '@genoffice/docx-engine'
import JSZip from 'jszip'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '../../docs/src/renderer/editor/convert'
import { buildDocBytes, type FileActionContext } from '../../docs/src/renderer/file-actions'
import { EMPTY_PENDING_NUMBERING } from '../../docs/src/renderer/doc-state'
import {
  buildDocxRecoveryBytes,
  docxSave,
  DOCX_EDIT_MAX_BYTES,
  type MobileDocxSaveInput,
} from '../src/renderer/editors/docx/save'

const root = resolve(__dirname, '../../..')
const docs = 'apps/docs/tests/pagination-corpus/docx/'
const notice = 'packages/docx2hwp/tests/fixtures/notice.docx'
const cases = [
  ['Korean notice', notice],
  ['tables', docs + '11-multi-tables.docx'],
  ['numbering', docs + '16-numbered-list.docx'],
  [
    'header picture',
    'packages/docx-engine/tests/fixtures/truths/render-hf-inline-picture/probe.docx',
  ],
  ['footnotes', docs + '06-with-footnotes.docx'],
  ['report', docs + '13-english-report.docx'],
] as const

const fixture = (path: string) => new Uint8Array(readFileSync(resolve(root, path)))

async function inputFor(bytes: Uint8Array): Promise<MobileDocxSaveInput> {
  const parsed = await parseDocx(bytes)
  return { parsed, doc: blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed)) }
}

function jsonOf(input: MobileDocxSaveInput): PmNode {
  return 'toJSON' in input.doc ? input.doc.toJSON() : input.doc
}

function pcBytes(input: MobileDocxSaveInput) {
  const context = {
    doc: { parsed: input.parsed, format: 'docx' },
    editor: { getJSON: () => jsonOf(input) },
    sections: [],
    sectionsDirty: [],
    pgNumDirtySections: [],
    sectionHfEdits: {},
    hfLinks: {},
    inkAnnotations: [],
    styleUpserts: {},
    pendingNumbering: input.numbering,
    numberingDirty: !!input.numbering,
  } as unknown as FileActionContext
  return buildDocBytes(context)
}

async function parts(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
  return new Map(
    await Promise.all(
      Object.values(zip.files)
        .filter((part) => !part.dir)
        .map(async (part) => [part.name, await part.async('uint8array')] as const),
    ),
  )
}

async function changeZip(
  bytes: Uint8Array,
  part: string,
  edit: (xml: string) => string,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes)
  zip.file(part, edit((await zip.file(part)?.async('string')) ?? ''))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

function editParagraph(input: MobileDocxSaveInput, type = 'docParagraph'): number {
  const doc = jsonOf(input)
  const target = doc.content?.find(
    (p) =>
      p.type === type &&
      typeof p.attrs?.docxIndex === 'number' &&
      p.content?.some((n) => n.type === 'text' && n.text),
  )
  if (!target?.content) throw new Error('No editable paragraph in fixture')
  const run = target.content.find((n) => n.type === 'text' && n.text)!
  run.text += ' D2 parity 가나다'
  return Number(target.attrs?.docxIndex)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T12:00:00.000Z'))
})
afterEach(() => vi.useRealTimers())

describe('Word save byte parity', () => {
  it.each(cases)('keeps unchanged bytes and matches PC for %s', async (_, path) => {
    const original = fixture(path)
    const input = await inputFor(original)
    expect(await docxSave.checkEditable(original, input.parsed)).toEqual({ editable: true })
    const same = await docxSave.buildBytes(input, original)
    expect(Buffer.from(same).equals(Buffer.from(original))).toBe(true)
    await docxSave.verify(same, input)

    const index = editParagraph(input)
    const before = input.parsed.internal.documentXml
    const target = input.parsed.extras.elements[index]!
    const [saved, pc] = await Promise.all([docxSave.buildBytes(input, original), pcBytes(input)])
    expect(pc && Buffer.from(saved).equals(Buffer.from(pc))).toBe(true)
    await docxSave.verify(saved, input)
    const after = (await parseDocx(saved)).internal.documentXml
    expect(after.slice(0, target.start)).toBe(before.slice(0, target.start))
    expect(after.endsWith(before.slice(target.end))).toBe(true)
    expect(after).toContain(' D2 parity 가나다')

    const [oldParts, newParts] = await Promise.all([parts(original), parts(saved)])
    expect([...newParts.keys()].sort()).toEqual([...oldParts.keys()].sort())
    for (const [name, data] of oldParts) {
      if (name === 'word/document.xml' || name === 'docProps/core.xml') continue
      expect(Buffer.from(newParts.get(name)!).equals(Buffer.from(data)), name).toBe(true)
    }
  })

  it('reopens a newly embedded picture and an inserted table row in PC format', async () => {
    const original = fixture(docs + '11-multi-tables.docx')
    const input = await inputFor(original)
    const doc = jsonOf(input)
    const table = doc.content?.find((n) => n.type === 'docTable')
    const last = table?.content?.at(-1)
    if (!table?.content || !last) throw new Error('Missing fixture table row')
    const rows = table.content.length
    const newRow = structuredClone(last)
    const cell = newRow.content?.[0]
    if (!cell) throw new Error('Missing table cell')
    cell.content = [{ type: 'docParagraph', content: [{ type: 'text', text: 'D2 new row' }] }]
    table.content.push(newRow)
    doc.content?.push({
      type: 'docProtected',
      attrs: {
        docxIndex: null,
        blockType: 'image',
        imageWidthPx: 24,
        imageHeightPx: 24,
        imageDataUrl:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAWQAAAAASUVORK5CYII=',
      },
    })

    const saved = await buildDocxRecoveryBytes(input, original)
    expect(Buffer.from(saved).equals(Buffer.from((await pcBytes(input))!))).toBe(true)
    const reopened = (await inputFor(saved)).doc as PmNode
    const tableAfter = reopened.content?.find((n) => n.type === 'docTable')
    expect(tableAfter?.content).toHaveLength(rows + 1)
    expect(JSON.stringify(tableAfter?.content?.at(-1))).toContain('D2 new row')
    const image = reopened.content?.at(-1)
    expect(image?.attrs?.blockType).toBe('image')
    expect(image?.attrs?.imageDataUrl).toBe(doc.content?.at(-1)?.attrs?.imageDataUrl)
  })

  it('rejects an older body saved from a different model', async () => {
    const original = fixture(notice)
    const input = await inputFor(original)
    editParagraph(input)
    await expect(docxSave.verify(original, input)).rejects.toThrow('does not match')
  })

  it('saves the numbering definition supplied by the editor with a new list', async () => {
    const original = fixture(docs + '13-english-report.docx')
    const base = await inputFor(original)
    const paragraph = jsonOf(base).content?.find((node) => node.type === 'docParagraph')
    if (!paragraph) throw new Error('Missing fixture paragraph')
    paragraph.type = 'docListItem'
    paragraph.attrs = { ...paragraph.attrs, kind: 'bullet', numId: '77', ilvl: 0 }
    const input: MobileDocxSaveInput = {
      ...base,
      numbering: { ...EMPTY_PENDING_NUMBERING, newDefs: [{ numId: '77', kind: 'bullet' }] },
    }
    const saved = await buildDocxRecoveryBytes(input, original)
    expect(Buffer.from(saved).equals(Buffer.from((await pcBytes(input))!))).toBe(true)
    expect((await parseDocx(saved)).numbering.has('77')).toBe(true)
    const later = await inputFor(saved)
    editParagraph(later, 'docListItem')
    await expect(docxSave.verify(saved, later)).rejects.toThrow('does not match')
  })

  it('rejects a save model belonging to a different original', async () => {
    const input = await inputFor(fixture(notice))
    await expect(
      docxSave.buildBytes(input, fixture(docs + '13-english-report.docx')),
    ).rejects.toThrow('does not belong to the original')
  })

  it('rejects invalid XML anywhere in the saved package', async () => {
    const original = fixture(notice)
    const input = await inputFor(original)
    const damaged = await changeZip(original, 'word/styles.xml', () => '<broken>')
    await expect(docxSave.verify(damaged, input)).rejects.toThrow('Invalid Word XML')
  })
})

describe('Word editability', () => {
  const settings = (content: string) =>
    `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${content}</w:settings>`

  it.each([
    ['protected', '<w:documentProtection w:edit="comments" w:enforcement="1"/>'],
    ['protected', '<w:documentProtection w:edit="forms" w:enforcement="true"/>'],
    ['protected', '<w:writeProtection w:hash="AQID"/>'],
    ['trackedChanges', '<w:trackRevisions/>'],
  ] as const)('refuses %s according to settings', async (reason, content) => {
    const original = fixture(notice)
    const input = await inputFor(original)
    const protectedBytes = await changeZip(original, 'word/settings.xml', () => settings(content))
    expect(await docxSave.checkEditable(protectedBytes, input.parsed)).toEqual({
      editable: false,
      reason,
    })
    await expect(docxSave.buildBytes(input, protectedBytes)).rejects.toMatchObject({ reason })
  })

  it('allows explicitly disabled tracking and unlocked edit restrictions', async () => {
    const bytes = await changeZip(fixture(notice), 'word/settings.xml', () =>
      settings(
        '<w:trackRevisions w:val="0"/><w:documentProtection w:edit="forms" w:enforcement="0"/>',
      ),
    )
    expect(await docxSave.checkEditable(bytes)).toEqual({ editable: true })
  })

  it('refuses encrypted and corrupt containers', async () => {
    expect(
      await docxSave.checkEditable(
        fixture('apps/docs/tests/encrypted-fixtures/office-agile-password.docx'),
      ),
    ).toEqual({ editable: false, reason: 'encrypted' })
    expect(await docxSave.checkEditable(Uint8Array.of(0x50, 0x4b))).toEqual({
      editable: false,
      reason: 'unsupported',
    })
  })

  it('rejects large inputs and oversized ZIP parts before editor preparation', async () => {
    expect(await docxSave.checkEditable(new Uint8Array(DOCX_EDIT_MAX_BYTES + 1))).toEqual({
      editable: false,
      reason: 'tooLarge',
    })
    const zip = new JSZip()
    zip.file('word/huge', new Uint8Array(DOCX_EDIT_MAX_BYTES + 1))
    const compressed = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    expect(await docxSave.checkEditable(compressed)).toEqual({
      editable: false,
      reason: 'tooLarge',
    })
  })

  it('refuses unsupported embedded document chunks', async () => {
    const bytes = await changeZip(fixture(notice), 'word/document.xml', (xml) =>
      xml.replace('</w:body>', '<w:altChunk r:id="rIdUnused"/></w:body>'),
    )
    expect(await docxSave.checkEditable(bytes)).toEqual({ editable: false, reason: 'unsupported' })
  })
})
