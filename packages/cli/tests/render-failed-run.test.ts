/**
 * A render that fails part way leaves the output folder's earlier files as
 * they were: pages land under a partial name until every page is done.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { tempDir, writeMinimalPdf } from './helpers'

const pages = vi.hoisted(() => ({ failAt: 2 }))

vi.mock('../src/formats/slide-spec', async (original) => ({
  ...(await original<typeof import('../src/formats/slide-spec')>()),
  forEachRasterizedPage: async (
    _bytes: Uint8Array,
    _scale: number,
    onPage: (page: { index: number; png: Uint8Array; width: number; height: number }) => void,
  ) => {
    for (let page = 1; page <= 3; page++) {
      if (page === pages.failAt) throw new Error(`page ${page} failed`)
      onPage({ index: page - 1, png: new Uint8Array([page]), width: 1, height: 1 })
    }
  },
}))

describe('render that fails part way', () => {
  beforeEach(() => {
    pages.failAt = 2
  })

  it('keeps a page image from an earlier run and leaves no partial file', async () => {
    const { renderToPngs } = await import('../src/formats/render')
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'), ['one', 'two'])
    const earlier = join(dir, 'report-01.png')
    writeFileSync(earlier, 'earlier run')
    await expect(
      renderToPngs(pdf, { cwd: dir, env: {} }, { outDir: dir, scale: 1, log: () => {} }),
    ).rejects.toThrow('page 2 failed')
    expect(readFileSync(earlier, 'utf8')).toBe('earlier run')
    expect(readdirSync(dir).sort()).toEqual(['report-01.png', 'report.pdf'])
  })

  it('leaves no partial file when a finished page cannot take its name', async () => {
    pages.failAt = 0
    const { renderToPngs } = await import('../src/formats/render')
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'), ['one', 'two', 'three'])
    // a folder in the way refuses the rename on every platform
    mkdirSync(join(dir, 'report-02.png'))
    await expect(
      renderToPngs(pdf, { cwd: dir, env: {} }, { outDir: dir, scale: 1, log: () => {} }),
    ).rejects.toThrow(/rename/)
    expect(readdirSync(dir).sort()).toEqual(['report-01.png', 'report-02.png', 'report.pdf'])
  })
})
