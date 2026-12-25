// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
  type PDFObject,
  type PDFRef,
} from 'pdf-lib'
import {
  decryptDocument,
  encryptDocumentWithOriginalProtection,
  permissionsFromP,
} from '../src/main/pdf-crypt'
import { applySaveRequest } from '../src/main/save-pdf'
import type { SavePdfRequest } from '../src/shared/ipc'

/**
 * Page attributes that sit on page-tree nodes above the page (MediaBox, CropBox, Rotate,
 * Resources): a save that re-adds the pages in a new order keeps what a page had from a
 * node below the root, and a new blank page does not take what the root sets for all.
 */

const N = (s: string) => PDFName.of(s)
const request = (over: Partial<SavePdfRequest>): SavePdfRequest => ({
  path: '/tmp/tree.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  ...over,
})

/** Four pages; the last two hang under a node carrying box, crop, rotation and resources. */
async function nestedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const refs = Array.from({ length: 4 }, () => doc.addPage([612, 792]).ref)
  const root = doc.catalog.get(N('Pages')) as PDFRef
  const rootDict = ctx.lookup(root, PDFDict)
  const node = ctx.register(
    ctx.obj({
      Type: 'Pages',
      Parent: root,
      Count: 2,
      Kids: refs.slice(2),
      MediaBox: [0, 0, 1200, 850],
      CropBox: [10, 10, 1190, 840],
      Rotate: 90,
      Resources: {
        ColorSpace: { CS0: [N('Indexed'), N('DeviceRGB'), 1, PDFString.of('PALETTE')] },
      },
    } as never),
  )
  for (const ref of refs.slice(2)) {
    const page = ctx.lookup(ref, PDFDict)
    for (const key of ['MediaBox', 'CropBox', 'Rotate', 'Resources']) page.delete(N(key))
    page.set(N('Parent'), node)
  }
  rootDict.set(N('Kids'), ctx.obj([refs[0]!, refs[1]!, node]))
  return doc.save({ useObjectStreams: false })
}

const numbers = (v: PDFObject | undefined) =>
  v instanceof PDFArray ? v.asArray().map((n) => (n as PDFNumber).asNumber()) : null

async function shown(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  return doc.getPages().map(({ node }) => {
    const inherited = (key: string) => {
      const value = node.getInheritableAttribute(N(key))
      return value && doc.context.lookup(value)
    }
    const resources = inherited('Resources') as PDFDict | undefined
    const spaces = resources?.lookupMaybe(N('ColorSpace'), PDFDict)
    const palette = spaces?.lookup(N('CS0'), PDFArray).lookup(3) as PDFString | undefined
    return {
      media: numbers(inherited('MediaBox')),
      crop: numbers(inherited('CropBox')),
      rotate: (inherited('Rotate') as PDFNumber | undefined)?.asNumber() ?? 0,
      palette: palette?.decodeText(),
    }
  })
}

const BRANCH = {
  media: [0, 0, 1200, 850],
  crop: [10, 10, 1190, 840],
  rotate: 90,
  palette: 'PALETTE',
}

describe('pages under a page-tree node of their own', () => {
  it('keep its box, crop, rotation and resources when a note page goes in between', async () => {
    const source = await nestedPdf()
    expect((await shown(source))[2]).toEqual(BRANCH)
    const out = await applySaveRequest(
      source,
      request({
        blankPages: [{ pageIndex: 4, width: 612, height: 792, paper: 'lined' }],
        pageOrder: [0, 4, 1, 2, 3],
      }),
    )
    const pages = await shown(out.bytes)
    expect(pages.map((p) => p.media![2])).toEqual([612, 612, 612, 1200, 1200])
    expect(pages[3]).toEqual(BRANCH)
    expect(pages[4]).toEqual(BRANCH)
    expect(pages[1]).toMatchObject({ crop: null, rotate: 0 })
  })

  it('keep them when a page is deleted and the rest are reordered', async () => {
    const out = await applySaveRequest(
      await nestedPdf(),
      request({ deletedPages: [0], pageOrder: [3, 1, 2] }),
    )
    const pages = await shown(out.bytes)
    expect(pages[0]).toEqual(BRANCH)
    expect(pages[1]!.media).toEqual([0, 0, 612, 792])
    expect(pages[2]).toEqual(BRANCH)
  })

  it('keep readable resources in a save that also protects the file', async () => {
    const out = await applySaveRequest(
      await nestedPdf(),
      request({
        pageOrder: [3, 2, 1, 0],
        protectionDirty: true,
        encryption: {
          userPassword: 'pw',
          ownerPassword: 'owner',
          permissions: permissionsFromP(-4),
        },
      }),
    )
    const opened = await decryptDocument(out.bytes, 'pw')
    expect((await shown(opened.bytes)).slice(0, 2)).toEqual([BRANCH, BRANCH])
  })
})

describe('protecting pages that share resources and are drawn on', () => {
  const stamp = {
    image: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
    rect: [20, 20, 60, 60] as [number, number, number, number],
  }
  const stamps = [2, 3].map((pageIndex) => ({ ...stamp, pageIndex }))
  const fresh = {
    protectionDirty: true,
    encryption: { userPassword: 'pw', ownerPassword: 'owner', permissions: permissionsFromP(-4) },
  }

  it.each([undefined, [3, 2, 1, 0]])('keeps their strings readable (order %j)', async (order) => {
    const out = await applySaveRequest(
      await nestedPdf(),
      request({ ...fresh, stamps, ...(order ? { pageOrder: order } : {}) }),
    )
    const pages = await shown((await decryptDocument(out.bytes, 'pw')).bytes)
    expect(pages.map((p) => p.palette).filter(Boolean)).toEqual(['PALETTE', 'PALETTE'])
  })

  // before AES-256 each object has a key of its own, so two pages cannot share one ciphertext
  it('keeps them under the old protection of a file, page by page', async () => {
    const legacy = await decryptDocument(
      new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'enc-r4-aes128.pdf'))),
      's3cret',
    )
    const doc = await PDFDocument.load(await nestedPdf(), { updateMetadata: false })
    encryptDocumentWithOriginalProtection(doc, legacy.protection!)
    const sealed = await doc.save({ useObjectStreams: false })
    const out = await applySaveRequest(
      sealed,
      request({ protectionDirty: false, decryption: { userPassword: 's3cret' }, stamps }),
    )
    const pages = await shown((await decryptDocument(out.bytes, 's3cret')).bytes)
    expect(pages.map((p) => p.palette).filter(Boolean)).toEqual(['PALETTE', 'PALETTE'])
  })
})

describe('a new page in a document that sets rotation and crop for all pages', () => {
  const rootWith = async (fields: Record<string, number[] | number>) => {
    const doc = await PDFDocument.create()
    doc.addPage([400, 400])
    const root = doc.catalog.lookup(N('Pages'), PDFDict)
    for (const [key, value] of Object.entries(fields)) {
      root.set(N(key), doc.context.obj(value as number[]))
    }
    return doc.save({ useObjectStreams: false })
  }

  it('is saved upright and whole, as it was written on', async () => {
    const out = await applySaveRequest(
      await rootWith({ Rotate: 90, CropBox: [50, 50, 400, 400] }),
      request({ blankPages: [{ pageIndex: 1, width: 600, height: 800, paper: 'lined' }] }),
    )
    const [old, added] = await shown(out.bytes)
    expect(old).toMatchObject({ rotate: 90, crop: [50, 50, 400, 400] })
    expect(added).toMatchObject({ media: [0, 0, 600, 800], crop: [0, 0, 600, 800], rotate: 0 })
  })

  it('gets no keys of its own when nothing is inherited', async () => {
    const out = await applySaveRequest(
      await rootWith({}),
      request({ blankPages: [{ pageIndex: 1, width: 600, height: 800 }] }),
    )
    const page = (await PDFDocument.load(out.bytes)).getPage(1)
    expect(page.node.has(N('Rotate'))).toBe(false)
    expect(page.node.has(N('CropBox'))).toBe(false)
  })
})
