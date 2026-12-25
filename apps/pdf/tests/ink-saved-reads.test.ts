/**
 * When the PC reads the saved annotations of the pages in view (useSavedInk): each page
 * once per document, one request at a time, no answer thrown away because the view moved.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useSavedInk } from '../src/renderer/ink/useSavedInk'
import type {
  SavedAnnotsRequest,
  SavedEditableAnnot,
  SavedPageAnnots,
} from '../src/shared/saved-annots'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

interface Ask {
  request: SavedAnnotsRequest
  answer: () => Promise<void>
  fail: () => Promise<void>
}

let asks: Ask[] = []
let got: ReadonlyMap<number, readonly { objNum: number }[]> = new Map()
let root: Root
const w = window as unknown as { pdfApi?: unknown }
const before = w.pdfApi

const page = (pageIndex: number): SavedPageAnnots =>
  ({ pageIndex, annots: [{ objNum: 100 + pageIndex }] }) as unknown as SavedPageAnnots

beforeEach(() => {
  asks = []
  w.pdfApi = {
    savedAnnots: (request: SavedAnnotsRequest) =>
      new Promise<SavedPageAnnots[]>((resolve, reject) => {
        asks.push({
          request,
          answer: () => act(async () => resolve(request.pages.map(page))),
          fail: () => act(async () => reject(new Error('unreadable'))),
        })
      }),
  }
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  w.pdfApi = before
})

function Probe(props: Parameters<typeof useSavedInk>[0]) {
  got = useSavedInk(props)
  return null
}

const DOC = {}
const view = (pages: number[], over: Partial<Parameters<typeof useSavedInk>[0]> = {}) =>
  act(() =>
    root.render(
      createElement(Probe, {
        doc: DOC,
        path: '/a.pdf',
        pages,
        password: null,
        enabled: true,
        ...over,
      }),
    ),
  )
const asked = () => asks.map((a) => a.request.pages)
const known = () => [...got.keys()].sort((a, b) => a - b)

describe('reading saved annotations while scrolling', () => {
  it('runs one request at a time and keeps answers of pages that scrolled away', async () => {
    view([0, 1])
    view([1, 2])
    view([5, 6])
    view([7, 8])
    expect(asked()).toEqual([[0, 1]])
    await asks[0]!.answer()
    expect(known()).toEqual([0, 1])
    // the pages passed on the way (2, 5, 6) are not asked
    expect(asked()).toEqual([
      [0, 1],
      [7, 8],
    ])
    await asks[1]!.answer()
    expect(known()).toEqual([0, 1, 7, 8])
    // going back asks only for what was never read
    view([1, 2])
    expect(asked()[2]).toEqual([2])
    await asks[2]!.answer()
    view([0, 1])
    view([7, 8])
    expect(asks).toHaveLength(3)
  })

  it('does not ask again after a failed read', async () => {
    view([0])
    await asks[0]!.fail()
    expect(got.get(0)).toEqual([])
    view([0, 1])
    expect(asked()[1]).toEqual([1])
  })

  it('starts over with a new document and never shows the old one’s annotations', async () => {
    view([0])
    await asks[0]!.answer()
    view([0, 1])
    const saved = {}
    view([0, 1], { doc: saved })
    expect(known()).toEqual([])
    // the old document's read of page 1 is still running: its answer is not the new one's
    await asks[1]!.answer()
    expect(known()).toEqual([])
    expect(asked()[2]).toEqual([0, 1])
    await asks[2]!.answer()
    expect(known()).toEqual([0, 1])
  })

  it('takes what the reload has read, and asks for the rest only', async () => {
    const saved = {}
    const known = new Map([[1, [{ objNum: 7 } as SavedEditableAnnot]]])
    view([0], { doc: saved, known })
    expect(got.get(1)).toEqual([{ objNum: 7 }])
    view([0, 1], { doc: saved, known })
    expect(asked()).toEqual([[0]])
    await asks[0]!.answer()
    expect(known.size).toBe(1)
    expect(got.get(0)![0]!.objNum).toBe(100)
    expect(got.get(1)![0]!.objNum).toBe(7)
  })

  it('does not take the file a save is writing for the document it was read from', async () => {
    view([0])
    view([0, 1], { held: true })
    // the read began before the save and ends during it: it may have seen either file
    await asks[0]!.answer()
    expect(known()).toEqual([])
    expect(asks).toHaveLength(1)
    view([0, 1])
    expect(asked()[1]).toEqual([0, 1])
    await asks[1]!.answer()
    expect(known()).toEqual([0, 1])
  })

  it('asks nothing for a read-only document, and passes the password on', () => {
    view([0], { enabled: false })
    expect(asks).toHaveLength(0)
    view([0], { password: 'pw' })
    expect(asks[0]!.request).toEqual({ path: '/a.pdf', pages: [0], password: 'pw' })
  })
})
