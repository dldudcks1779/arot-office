/**
 * Text that tracked changes mark as deleted must not come back as ordinary text.
 *
 * Reported 2026-12-12: a document "showed the text from before it was edited", a contract for
 * one. Word keeps deleted text in a .doc (sprmCFRMarkDel) and hides it in its final view; the
 * converter read past the mark.
 */
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { convertLegacyDocToDocx, openLegacyDoc, readLegacyDoc, readLegacyDocText } from '../src'
import { decodeWordDocumentRange } from '../src/text'
import { fixtureBytes, type FixtureName } from './helpers/fixtures'
import {
  SYNTHETIC_TEXT_OFFSET,
  buildSyntheticDoc,
  encodeChpxFkp,
  encodeClx,
  encodePapxFkp,
  encodeSprm,
  encodeTableCellPapx,
  encodeTableRowPapx,
  type SyntheticDocOptions,
} from './helpers/synthetic-doc'

const DELETED = encodeSprm(0x0800, [1])
const INSERTED = encodeSprm(0x0801, [1])
const BOLD = encodeSprm(0x0835, [1])
const CENTER = encodeSprm(0x2461, [1])
const RIGHT = encodeSprm(0x2461, [2])

const at = (cp: number) => SYNTHETIC_TEXT_OFFSET + cp * 2

/** `[-…-]` is deleted, `[+…+]` inserted; `papx` gives the properties of each paragraph or cell. */
function build(
  marked: string,
  papx: Uint8Array[] = [],
  more: SyntheticDocOptions = {},
  extraStoryLength = 0,
): Uint8Array {
  let text = ''
  const runs: { start: number; end: number; grpprl?: Uint8Array }[] = []
  for (const part of marked.split(/(\[-[^]*?-\]|\[\+[^]*?\+\])/)) {
    if (part === '') continue
    const kind = part.startsWith('[-') ? DELETED : part.startsWith('[+') ? INSERTED : undefined
    const plain = kind ? part.slice(2, -2) : part
    runs.push({ start: text.length, end: text.length + plain.length, grpprl: kind })
    text += plain
  }
  const starts = [0]
  for (let cp = 0; cp + 1 < text.length; cp++)
    if (text[cp] === '\r' || text[cp] === '\u0007') starts.push(cp + 1)
  return buildSyntheticDoc({
    pieces: [{ text }],
    chpxFkpPages: [
      encodeChpxFkp(
        runs.map((run) => ({ fcStart: at(run.start), fcEnd: at(run.end), grpprl: run.grpprl })),
      ),
    ],
    papxFkpPages: [
      encodePapxFkp(
        starts.map((start, index) => ({
          fcStart: at(start),
          fcEnd: at(starts[index + 1] ?? text.length + extraStoryLength),
          istd: 0,
          grpprl: papx[index] ?? new Uint8Array(0),
        })),
      ),
    ],
    ...more,
  })
}

const body = (bytes: Uint8Array) =>
  readLegacyDoc(bytes).body.blocks.map((block) =>
    block.type === 'paragraph'
      ? block.paragraph.runs.map((run) => run.text).join('')
      : block.type === 'table'
        ? block.table.rows.map((row) =>
            row.cells.map((cell) =>
              cell.paragraphs.map((p) => p.runs.map((run) => run.text).join('')).join('|'),
            ),
          )
        : block.type,
  )

async function everyPart(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync((await convertLegacyDocToDocx(bytes)).docx)
  const parts = await Promise.all(
    Object.values(zip.files)
      .filter((file) => !file.dir && /\.(xml|rels)$/.test(file.name))
      .map((file) => file.async('string')),
  )
  return parts.join('\n')
}

describe('text deleted by tracked changes', () => {
  it('is left out of the text, the model and every part of the .docx', async () => {
    const doc = build('The fee is [-seventy-][+twelve+] dollars.\rSigned.\r')
    expect(readLegacyDocText(doc).paragraphs.slice(0, 2)).toEqual([
      'The fee is twelve dollars.',
      'Signed.',
    ])
    expect(body(doc).slice(0, 2)).toEqual(['The fee is twelve dollars.', 'Signed.'])
    const xml = await everyPart(doc)
    expect(xml).not.toContain('seventy')
    expect(xml).toContain('twelve')
    expect(xml).not.toContain('\u0000')
    expect(readLegacyDoc(doc).body.warnings.join()).toContain('tracked changes')
  })

  it('takes whole deleted paragraphs away, with their marks', () => {
    expect(body(build('One\r[-Old clause\rOlder clause\r-]Two\rThree\r')).slice(0, 3)).toEqual([
      'One',
      'Two',
      'Three',
    ])
  })

  it('joins two paragraphs whose mark is deleted, with the properties of the second', () => {
    const doc = build('Left[-\r-]right\rEnd\r', [CENTER, RIGHT])
    const blocks = readLegacyDoc(doc).body.blocks
    expect(body(doc).slice(0, 2)).toEqual(['Leftright', 'End'])
    expect(blocks[0]!.type === 'paragraph' && blocks[0]!.paragraph.formatting.alignment).toBe(
      'right',
    )
  })

  it('gives a paragraph after deleted ones its own properties in both readings', () => {
    const doc = build('[-Gone\rGone too\r-]Kept\rEnd\r', [CENTER, CENTER, RIGHT])
    const read = readLegacyDoc(doc)
    const first = read.body.blocks[0]!
    expect(first.type === 'paragraph' && first.paragraph.formatting.alignment).toBe('right')
    expect(read.model.paragraphs[0]).toMatchObject({
      text: 'Kept',
      formatting: { alignment: 'right' },
    })
    expect(read.model.warnings).toEqual([])
  })

  it('keeps the last mark of the document', () => {
    expect(body(build('One\r[-Two\r-]'))[0]).toBe('One')
    expect(() => readLegacyDoc(build('[-All gone\r-]'))).not.toThrow()
    expect(body(build('[-All gone\r-]')).join('')).toBe('')
  })
})

describe('deleted text in tables', () => {
  const row = { gridWidths: [2000, 2000], cells: [{}, {}] }
  const cell = encodeTableCellPapx()
  const end = encodeTableRowPapx(row)
  const rows = (second: string) =>
    build(`a1\u0007a2\u0007\u0007${second}c1\u0007c2\u0007\u0007After\r`, [
      ...[0, 1, 2].flatMap(() => [cell, cell, end]),
    ])

  it('empties a cell and keeps the grid', () => {
    expect(body(rows('[-b1-]\u0007b2\u0007\u0007'))).toEqual([
      [
        ['a1', 'a2'],
        ['', 'b2'],
        ['c1', 'c2'],
      ],
      'After',
      '',
    ])
  })

  it('takes a deleted row away', () => {
    const expected = [
      [
        ['a1', 'a2'],
        ['c1', 'c2'],
      ],
      'After',
      '',
    ]
    expect(body(rows('[-b1\u0007b2\u0007\u0007-]'))).toEqual(expected)
    // Word may flag only the text and the row end
    expect(body(rows('[-b1-]\u0007[-b2-]\u0007[-\u0007-]'))).toEqual(expected)
  })

  it('does not pull a paragraph into the table after it', () => {
    const doc = build('Before[-\r-]x1\u0007x2\u0007\u0007After\r', [
      new Uint8Array(0),
      cell,
      cell,
      end,
    ])
    expect(body(doc).slice(0, 3)).toEqual(['Before', [['x1', 'x2']], 'After'])
  })
})

describe('what hangs on deleted text', () => {
  it('is left out of headers too', async () => {
    const options = { headerStories: [undefined, 'Draft of old terms\r'] }
    const plain = openLegacyDoc(build('Body\r', [], options))
    const total = plain.pieces.cps.at(-1)!
    const start = decodeWordDocumentRange(plain.wordDocument, plain.pieces, 0, total).indexOf('old')
    const piece = plain.pieces.pieces.find((p) => p.cpStart <= start && start < p.cpEnd)!
    const fc = piece.fc + (start - piece.cpStart) * (piece.compressed ? 1 : 2)
    const doc = build('Body\r', [], {
      ...options,
      chpxFkpPages: [
        encodeChpxFkp([
          { fcStart: at(0), fcEnd: fc },
          { fcStart: fc, fcEnd: fc + 4 * (piece.compressed ? 1 : 2), grpprl: DELETED },
        ]),
      ],
    })
    const xml = await everyPart(doc)
    expect(xml).toContain('Draft of terms')
    expect(xml).not.toContain('old')
  })

  it('drops a deleted field whole and never half of one', () => {
    const field = '\u0013 DATE \u0014today\u0015'
    expect(body(build(`On [-${field}-]Monday.\r`))[0]).toBe('On Monday.')
    expect(body(build(`On [-\u0013 DATE \u0014tod-]ay\u0015 we meet.\r`))[0]).toBe('On ay we meet.')
  })

  it('drops a footnote with its reference and keeps the others', async () => {
    const note = (cp: number, text: string) => ({ cp, text: `\u0002${text}` })
    const doc = build('Kept\u0002 and [-gone\u0002-].\r', [], {
      footnotes: [note(4, 'Public note'), note(14, 'Secret note')],
    })
    expect(readLegacyDoc(doc).body.notes?.footnotes).toHaveLength(1)
    const xml = await everyPart(doc)
    expect(xml).toContain('Public note')
    expect(xml).not.toContain('Secret note')
  })

  it('drops a comment with its anchor', async () => {
    const text = 'Kept\u0005 and [-gone\u0005-].\r'
    const doc = build(text, [], {
      comments: [
        { text: 'Public remark', author: 'A', initials: 'A', referenceCp: 4 },
        { text: 'Secret remark', author: 'A', initials: 'A', referenceCp: 14 },
      ],
    })
    const xml = await everyPart(doc)
    expect(xml).toContain('Public remark')
    expect(xml).not.toContain('Secret remark')
  })
})

describe('a piece with its own modifier (fast-saved files)', () => {
  const text = 'Keep this [old] text.\r'
  const pieces = (prm: number, modifier?: Uint8Array) => {
    const cps = [0, 10, 15, text.length]
    const pcdt = encodeClx(
      cps,
      cps.slice(0, -1).map((cp) => ({ fc: at(cp) })),
    )
    new DataView(pcdt.buffer).setUint16(5 + cps.length * 4 + 8 + 6, prm, true)
    const prc = modifier ? [1, modifier.length, 0, ...modifier] : []
    return buildSyntheticDoc({ pieces: [{ text }], clx: new Uint8Array([...prc, ...pcdt]) })
  }

  it('reads the deletion from either form of the modifier', () => {
    expect(readLegacyDocText(pieces(0)).paragraphs[0]).toBe('Keep this [old] text.')
    expect(readLegacyDocText(pieces((1 << 8) | (0x41 << 1))).paragraphs[0]).toBe('Keep this  text.')
    expect(readLegacyDocText(pieces(1, DELETED)).paragraphs[0]).toBe('Keep this  text.')
    expect(readLegacyDocText(pieces(1, BOLD)).paragraphs[0]).toBe('Keep this [old] text.')
  })
})

describe('documents without deleted text', () => {
  it('read from the very bytes of the file', () => {
    const names: FixtureName[] = ['formatting', 'header-footer', 'word97-sample']
    for (const name of names) {
      const doc = openLegacyDoc(fixtureBytes(name))
      expect(doc.deletedCharacters).toBe(0)
      expect(doc.mergedStarts.size).toBe(0)
    }
    const inserted = openLegacyDoc(build('Only [+inserted+] text.\r'))
    expect(inserted.deletedCharacters).toBe(0)
  })
})

/**
 * Saved by Word itself with the changes still pending. The expected text is what Word gives
 * after accepting them all; every deleted word contains 비밀 or 칠백.
 */
describe('a file saved by Word with pending changes', () => {
  const bytes = new Uint8Array(
    readFileSync(new URL('./fixtures/tracked-deletions.doc', import.meta.url)),
  )

  it('opens as the text Word shows once the changes are accepted', () => {
    expect(body(bytes).filter((block) => block !== '')).toEqual([
      '계약 금액은 구백만원 이며 잔금은 나중에 준다.',
      '남는 문단',
      [
        ['칸11', '칸12'],
        ['칸31', '칸32'],
      ],
      '표 뒤 문단 끝',
    ])
    const read = readLegacyDoc(bytes)
    const kept = read.body.blocks[1]!
    expect(kept.type === 'paragraph' && kept.paragraph.formatting.alignment).toBe('center')
    expect(read.body.notes?.footnotes).toHaveLength(1)
  })

  it('leaves no deleted text in any part', async () => {
    const xml = await everyPart(bytes)
    expect(xml).toContain('공개각주내용')
    expect(xml).toContain('머리말 남음')
    expect(xml).not.toMatch(/비밀|칠백/)
    expect((await convertLegacyDocToDocx(bytes)).warnings).toEqual([
      expect.stringContaining('tracked changes'),
    ])
  })
})
