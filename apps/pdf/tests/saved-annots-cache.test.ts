// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SavedAnnotsCache } from '../src/main/saved-annots-cache'
import type { SavedPageAnnots } from '../src/shared/saved-annots'

const page = (pageIndex: number, from: string): SavedPageAnnots =>
  ({ pageIndex, annots: [], from }) as unknown as SavedPageAnnots

/** A cache over a fake disk; reads finish only while the test lets them */
function setup() {
  const disk = new Map([
    ['a.pdf', { version: '1', text: 'a1' }],
    ['b.pdf', { version: '1', text: 'b1' }],
  ])
  const reads: string[] = []
  let running = 0
  let mostAtOnce = 0
  const waiting: (() => void)[] = []
  const cache = new SavedAnnotsCache({
    version: async (path) => disk.get(path)!.version,
    readFile: async (path) => new TextEncoder().encode(disk.get(path)!.text),
    readAll: async (bytes, password) => {
      const text = new TextDecoder().decode(bytes)
      reads.push(password ? `${text}:${password}` : text)
      mostAtOnce = Math.max(mostAtOnce, ++running)
      await new Promise<void>((resolve) => waiting.push(resolve))
      running--
      if (text === 'broken') throw new Error('cannot read')
      return new Map([0, 1, 2].map((i) => [i, page(i, text)]))
    },
  })
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r))
      waiting.shift()?.()
    }
  }
  return { cache, disk, reads, settle, atOnce: () => mostAtOnce }
}

const A = { path: 'a.pdf', copy: null }
const B = { path: 'b.pdf', copy: null }

describe('SavedAnnotsCache', () => {
  it('answers every later page from the first read, in the asked order', async () => {
    const { cache, reads, settle } = setup()
    const asks = [cache.pages(1, A, [2, 0, 2, 9]), cache.pages(1, A, [1])]
    await settle()
    expect((await asks[0]!).map((p) => p.pageIndex)).toEqual([2, 0])
    expect((await asks[1]!).map((p) => p.pageIndex)).toEqual([1])
    expect(await cache.pages(1, A, [0, 1])).toHaveLength(2)
    expect(reads).toEqual(['a1'])
  })

  it('never reads two files at a time', async () => {
    const { cache, reads, settle, atOnce } = setup()
    const asks = [cache.pages(1, A, [0]), cache.pages(2, B, [0])]
    await settle()
    await Promise.all(asks)
    expect(reads).toEqual(['a1', 'b1'])
    expect(atOnce()).toBe(1)
  })

  it('reads again when the file, the password or the shown copy changed', async () => {
    const { cache, disk, reads, settle } = setup()
    const ask = async (source: Parameters<typeof cache.pages>[1]) => {
      const answer = cache.pages(1, source, [0])
      await settle()
      return ((await answer)[0] as unknown as { from: string }).from
    }
    expect(await ask(A)).toBe('a1')
    disk.set('a.pdf', { version: '2', text: 'a2' })
    expect(await ask(A)).toBe('a2')
    await ask({ ...A, password: 'pw' })
    const copy = new TextEncoder().encode('copy')
    expect(await ask({ ...A, copy })).toBe('copy')
    expect(await ask({ ...A, copy })).toBe('copy')
    expect(reads).toEqual(['a1', 'a2', 'a2:pw', 'copy'])
  })

  it('forgets a file this app wrote, even at the same size and time', async () => {
    const { cache, disk, reads, settle } = setup()
    void cache.pages(1, A, [0])
    await settle()
    disk.set('a.pdf', { version: '1', text: 'saved' })
    cache.dropPath('a.pdf')
    const answer = cache.pages(1, A, [0])
    await settle()
    expect(await answer).toEqual([page(0, 'saved')])
    expect(reads).toEqual(['a1', 'saved'])
  })

  it('does not start the waiting read of a view that closed', async () => {
    const { cache, reads, settle } = setup()
    const first = cache.pages(1, A, [0])
    const second = cache.pages(2, B, [0])
    await new Promise((r) => setTimeout(r))
    cache.dropView(2)
    await settle()
    expect(await first).toHaveLength(1)
    expect(await second).toEqual([])
    expect(reads).toEqual(['a1'])
  })

  it('reports a failed read and tries again when asked again', async () => {
    const { cache, disk, settle } = setup()
    disk.set('a.pdf', { version: '1', text: 'broken' })
    const failed = cache.pages(1, A, [0]).then(
      () => 'answered',
      (err: Error) => err.message,
    )
    await settle()
    expect(await failed).toBe('cannot read')
    disk.set('a.pdf', { version: '1', text: 'whole' })
    const again = cache.pages(1, A, [0])
    await settle()
    expect(await again).toEqual([page(0, 'whole')])
  })
})
