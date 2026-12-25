/**
 * Paragraph-relative (`horzRelTo: 'Para'`) overlay tables (`InFrontOfText` / `BehindText`)
 * must respect the anchor paragraph's horizontal margins (`marginLeft`, `marginRight`),
 * matching `TopAndBottom` / `Square` tables and `InFrontOfText` shapes/pictures (patch 0083,
 * issue #842).
 *
 * Before patch 0083, `layout_column_shapes_pass` passed hardcoded `0.0, 0.0` for
 * `host_margin_left` and `host_margin_right` to `layout_table` / `layout_partial_table`,
 * and `compute_table_x_position` omitted `host_margin_right` on `HorzRelTo::Para` (and both
 * margins on nested `depth > 0` overlay tables). On an indented paragraph (e.g. a bulleted
 * list with `marginLeft = 15pt`), a `Para`-relative `InFrontOfText` table shifted left by
 * `marginLeft` and overlapped the text to its left.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)
const CORE = dirname(require.resolve('@rhwp/core'))

beforeAll(async () => {
  await init({ module_or_path: readFileSync(join(CORE, 'rhwp_bg.wasm')) })
})

interface Node {
  type: string
  pi?: number
  text?: string
  bbox?: { x: number; y: number; w: number; h: number }
  children?: Node[]
}

const px = (hu: number) => (hu * 96) / 7200

function makePng(w: number, h: number): Uint8Array {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf: Buffer) => {
    let c = 0xffffffff
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w, 0)
  header.writeUInt32BE(h, 4)
  header[8] = 8
  header[9] = 2
  const rows: number[] = []
  for (let y = 0; y < h; y++) {
    rows.push(0)
    for (let x = 0; x < w; x++) rows.push(180, 215, 245)
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.from(rows))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

function collect(root: Node, type: string, out: Node[] = []): Node[] {
  if (root.type === type) out.push(root)
  for (const child of root.children ?? []) collect(child, type, out)
  return out
}

function pasteInlinePictureInCell(
  doc: HwpDocument,
  paraIdx: number,
  controlIdx: number,
  picW: number,
  picH: number,
): void {
  const last = doc.getParagraphCount(0) - 1
  doc.splitParagraph(0, last, doc.getParagraphLength(0, last))
  const scratch = last + 1
  const placed = JSON.parse(
    doc.insertPicture(0, scratch, 0, '', makePng(40, 40), picW, picH, 40, 40, 'png', ''),
  ) as { controlIdx: number }
  doc.setPictureProperties(0, scratch, placed.controlIdx, JSON.stringify({ treatAsChar: true }))
  expect(JSON.parse(doc.copyControl(0, scratch, '', placed.controlIdx)).ok).toBe(true)
  doc.deletePictureControl(0, scratch, placed.controlIdx)
  doc.mergeParagraph(0, scratch)
  const cellPath = JSON.stringify([{ controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }])
  expect(JSON.parse(doc.pasteInternalInCellByPath(0, paraIdx, cellPath, 0)).ok).toBe(true)
}

describe('paragraph-relative overlay tables respect host paragraph margins (patch 0083)', () => {
  it('places an InFrontOfText 1x1 picture table clear of indented paragraph text across live, HWP and HWPX', () => {
    const doc = HwpDocument.createEmpty()
    try {
      doc.createBlankDocument()
      const made = JSON.parse(doc.createTable(0, 0, 0, 1, 1)) as {
        paraIdx: number
        controlIdx: number
      }
      doc.insertText(0, made.paraIdx, 0, 'Autonomous driving corridor')
      // 15pt left margin (raw 3000 -> 1500 HU = 20px), 10pt right margin (raw 2000 -> 1000 HU = 13.33px)
      doc.applyParaFormat(0, made.paraIdx, JSON.stringify({ marginLeft: 3000, marginRight: 2000 }))
      doc.setTableCellExtents(
        0,
        made.paraIdx,
        made.controlIdx,
        false,
        JSON.stringify([{ cellIdx: 0, start: 0, end: 15000 }]),
      )
      doc.setTableCellExtents(
        0,
        made.paraIdx,
        made.controlIdx,
        true,
        JSON.stringify([{ cellIdx: 0, start: 0, end: 12000 }]),
      )
      pasteInlinePictureInCell(doc, made.paraIdx, made.controlIdx, 13500, 11000)
      doc.setTableProperties(
        0,
        made.paraIdx,
        made.controlIdx,
        JSON.stringify({
          treatAsChar: false,
          textWrap: 'InFrontOfText',
          vertRelTo: 'Para',
          horzRelTo: 'Para',
          vertAlign: 'Top',
          horzAlign: 'Left',
          vertOffset: 0,
          horzOffset: 15000,
          outerLeft: 283,
          outerRight: 283,
          outerTop: 283,
          outerBottom: 283,
        }),
      )

      const verify = (target: HwpDocument) => {
        const tree = JSON.parse(target.getPageRenderTree(0)) as Node
        const body = tree.children!.find((c) => c.type === 'Body')!
        const textLine = collect(body, 'TextLine').find((n) => n.pi === made.paraIdx)!
        const table = collect(tree, 'Table').find((n) => n.pi === made.paraIdx)!
        const image = collect(table, 'Image')[0]!
        // Text line starts at body.x + marginLeft (15pt = 20px)
        expect(textLine.bbox!.x).toBeCloseTo(body.bbox!.x + px(1500), 1)
        // Table left edge starts at textLine.x + horzOffset + outerLeft
        expect(table.bbox!.x).toBeCloseTo(textLine.bbox!.x + px(15000) + px(283), 1)
        // Inline picture inside the cell keeps the cell's left padding (default 510 HU = 6.8px)
        expect(image.bbox!.x).toBeCloseTo(table.bbox!.x + px(510), 1)
      }

      verify(doc)

      const hwpBytes = doc.exportHwp()
      const hwpxBytes = doc.exportHwpx()
      for (const bytes of [hwpBytes, hwpxBytes]) {
        const reopened = new HwpDocument(bytes)
        try {
          verify(reopened)
        } finally {
          reopened.free()
        }
      }
    } finally {
      doc.free()
    }
  })

  it('matches InFrontOfText image horizontal placement for Left, Center and Right alignments', () => {
    for (const align of ['Left', 'Center', 'Right'] as const) {
      const doc = HwpDocument.createEmpty()
      try {
        doc.createBlankDocument()
        doc.insertText(0, 0, 0, 'Anchor paragraph')
        // Asymmetric margins so Left, Center, and Right each test both marginLeft and marginRight
        doc.applyParaFormat(0, 0, JSON.stringify({ marginLeft: 3000, marginRight: 1500 }))

        const pic = JSON.parse(
          doc.insertPicture(0, 0, 0, '', makePng(40, 40), 15000, 5000, 40, 40, 'png', ''),
        ) as { controlIdx: number }
        doc.setPictureProperties(
          0,
          0,
          pic.controlIdx,
          JSON.stringify({
            treatAsChar: false,
            textWrap: 'InFrontOfText',
            vertRelTo: 'Para',
            horzRelTo: 'Para',
            vertAlign: 'Top',
            horzAlign: align,
            vertOffset: 0,
            horzOffset: align === 'Left' ? 12000 : 0,
            marginLeft: 0,
            marginRight: 0,
            marginTop: 0,
            marginBottom: 0,
          }),
        )

        const made = JSON.parse(doc.createTable(0, 0, 0, 1, 1)) as {
          paraIdx: number
          controlIdx: number
        }
        doc.applyParaFormat(
          0,
          made.paraIdx,
          JSON.stringify({ marginLeft: 3000, marginRight: 1500 }),
        )
        doc.setTableCellExtents(
          0,
          made.paraIdx,
          made.controlIdx,
          false,
          JSON.stringify([{ cellIdx: 0, start: 0, end: 15000 }]),
        )
        doc.setTableProperties(
          0,
          made.paraIdx,
          made.controlIdx,
          JSON.stringify({
            treatAsChar: false,
            textWrap: 'InFrontOfText',
            vertRelTo: 'Para',
            horzRelTo: 'Para',
            vertAlign: 'Top',
            horzAlign: align,
            vertOffset: 0,
            horzOffset: align === 'Left' ? 12000 : 0,
            outerLeft: 0,
            outerRight: 0,
            outerTop: 0,
            outerBottom: 0,
          }),
        )

        const tree = JSON.parse(doc.getPageRenderTree(0)) as Node
        const image = collect(tree, 'Image').find((n) => n.pi === 0)!
        const table = collect(tree, 'Table').find((n) => n.pi === made.paraIdx)!
        expect(table.bbox!.x).toBeCloseTo(image.bbox!.x, 1)
      } finally {
        doc.free()
      }
    }
  })

  it('does not shift Column, Page, or Paper-anchored InFrontOfText tables by paragraph margins', () => {
    for (const rel of ['Column', 'Page', 'Paper'] as const) {
      const doc = HwpDocument.createEmpty()
      try {
        doc.createBlankDocument()
        const made = JSON.parse(doc.createTable(0, 0, 0, 1, 1)) as {
          paraIdx: number
          controlIdx: number
        }
        doc.setTableCellExtents(
          0,
          made.paraIdx,
          made.controlIdx,
          false,
          JSON.stringify([{ cellIdx: 0, start: 0, end: 15000 }]),
        )
        doc.setTableProperties(
          0,
          made.paraIdx,
          made.controlIdx,
          JSON.stringify({
            treatAsChar: false,
            textWrap: 'InFrontOfText',
            vertRelTo: 'Para',
            horzRelTo: rel,
            vertAlign: 'Top',
            horzAlign: 'Left',
            vertOffset: 0,
            horzOffset: 10000,
            outerLeft: 283,
            outerRight: 283,
          }),
        )
        const xBefore = collect(JSON.parse(doc.getPageRenderTree(0)) as Node, 'Table')[0]!.bbox!.x
        doc.applyParaFormat(
          0,
          made.paraIdx,
          JSON.stringify({ marginLeft: 4000, marginRight: 2000 }),
        )
        const xAfter = collect(JSON.parse(doc.getPageRenderTree(0)) as Node, 'Table')[0]!.bbox!.x
        expect(xAfter).toBeCloseTo(xBefore, 1)
      } finally {
        doc.free()
      }
    }
  })

  it('applies host paragraph margins to BehindText tables and nested InFrontOfText tables in a cell', () => {
    // 1. BehindText table on a paragraph with left margin
    const doc = HwpDocument.createEmpty()
    try {
      doc.createBlankDocument()
      const made = JSON.parse(doc.createTable(0, 0, 0, 1, 1)) as {
        paraIdx: number
        controlIdx: number
      }
      doc.applyParaFormat(0, made.paraIdx, JSON.stringify({ marginLeft: 3000 }))
      doc.setTableCellExtents(
        0,
        made.paraIdx,
        made.controlIdx,
        false,
        JSON.stringify([{ cellIdx: 0, start: 0, end: 15000 }]),
      )
      doc.setTableProperties(
        0,
        made.paraIdx,
        made.controlIdx,
        JSON.stringify({
          treatAsChar: false,
          textWrap: 'BehindText',
          vertRelTo: 'Para',
          horzRelTo: 'Para',
          vertAlign: 'Top',
          horzAlign: 'Left',
          vertOffset: 0,
          horzOffset: 10000,
          outerLeft: 0,
          outerRight: 0,
        }),
      )
      const tree = JSON.parse(doc.getPageRenderTree(0)) as Node
      const body = tree.children!.find((c) => c.type === 'Body')!
      const table = collect(tree, 'Table').find((n) => n.pi === made.paraIdx)!
      expect(table.bbox!.x).toBeCloseTo(body.bbox!.x + px(1500) + px(10000), 1)
    } finally {
      doc.free()
    }

    // 2. Nested InFrontOfText table inside a cell paragraph with left margin (depth > 0)
    const nested = HwpDocument.createEmpty()
    try {
      nested.createBlankDocument()
      const outer = JSON.parse(nested.createTable(0, 0, 0, 1, 1)) as {
        paraIdx: number
        controlIdx: number
      }
      const outerCellPath = JSON.stringify([
        { controlIndex: outer.controlIdx, cellIndex: 0, cellParaIndex: 0 },
      ])
      const inner = JSON.parse(
        nested.createTableInCellByPath(
          0,
          outer.paraIdx,
          outerCellPath,
          0,
          JSON.stringify({ rows: 1, cols: 1 }),
        ),
      ) as { ok: boolean; controlIdx: number }
      expect(inner.ok).toBe(true)
      const innerPath = JSON.stringify([
        { controlIndex: outer.controlIdx, cellIndex: 0, cellParaIndex: 0 },
        { controlIndex: inner.controlIdx, cellIndex: 0, cellParaIndex: 0 },
      ])
      nested.setTableCellExtentsByPath(
        0,
        outer.paraIdx,
        innerPath,
        false,
        JSON.stringify([{ cellIdx: 0, start: 0, end: 12000 }]),
      )
      nested.setTablePropertiesByPath(
        0,
        outer.paraIdx,
        innerPath,
        JSON.stringify({
          treatAsChar: false,
          textWrap: 'InFrontOfText',
          vertRelTo: 'Para',
          horzRelTo: 'Para',
          vertAlign: 'Top',
          horzAlign: 'Left',
          vertOffset: 0,
          horzOffset: 6000,
          outerLeft: 0,
          outerRight: 0,
        }),
      )
      const beforeTables = collect(JSON.parse(nested.getPageRenderTree(0)) as Node, 'Table')
      expect(beforeTables.length).toBeGreaterThanOrEqual(2)
      const innerXBefore = beforeTables[1]!.bbox!.x

      nested.applyParaFormatInCellByPath(
        0,
        outer.paraIdx,
        outerCellPath,
        JSON.stringify({ marginLeft: 3000 }),
      )
      const afterTables = collect(JSON.parse(nested.getPageRenderTree(0)) as Node, 'Table')
      const innerXAfter = afterTables[1]!.bbox!.x
      expect(innerXAfter - innerXBefore).toBeCloseTo(px(1500), 1)
    } finally {
      nested.free()
    }
  })
})
