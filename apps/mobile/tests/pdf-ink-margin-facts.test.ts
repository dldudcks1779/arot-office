// Removing a margin may write saved fountain pen strokes again, and their outlines come from the
// handwriting engine. The person may never have used a pen in this session, so the facts the
// removal waits for bring the engine along, and only then.
import { afterEach, expect, it, vi } from 'vitest'

const engine = vi.hoisted(() => ({ init: vi.fn(async () => {}) }))
vi.mock('@genoffice/ink-engine', async (original) => ({
  ...(await original<typeof import('@genoffice/ink-engine')>()),
  initInkEngine: engine.init,
}))

import type { SavedInkRead, SavedPageAnnots } from '../../pdf/src/shared/saved-annots'
import { loadMarginFacts } from '../src/renderer/editors/pdf/features/ink/pageTools/marginFacts'

const pageWith = (over: Partial<SavedInkRead>): SavedPageAnnots => ({
  pageIndex: 0,
  annots: [
    {
      type: 'ink',
      pageIndex: 0,
      objNum: 5,
      rect: [0, 0, 10, 10],
      hasReplies: false,
      signature: false,
      paths: [[1, 1, 9, 9]],
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      ours: true,
      inkHighlight: false,
      ...over,
    },
  ],
  originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
  marginBoxChanged: false,
  marginAnnots: [],
})

const factsOf = (page: SavedPageAnnots) => {
  const model = { originalBytes: new Uint8Array(1), pages: [{}], encrypted: false }
  const services = { engine: () => ({ readSavedAnnots: async () => [page] }) }
  return loadMarginFacts(services as never, model as never, [0])
}

afterEach(() => engine.init.mockClear())

it('loads the engine where saved fountain pen strokes may be written again', async () => {
  expect((await factsOf(pageWith({}))).get(0)?.saved?.annots).toHaveLength(1)
  expect(engine.init).not.toHaveBeenCalled()
  await factsOf(pageWith({ tool: 'fountain', widths: [[1, 2]] }))
  expect(engine.init).toHaveBeenCalledTimes(1)
})

it('fails like a read that fails when the engine cannot be loaded', async () => {
  engine.init.mockRejectedValueOnce(new Error('no engine'))
  await expect(factsOf(pageWith({ tool: 'fountain', widths: [[1, 2]] }))).rejects.toThrow(
    'no engine',
  )
})
