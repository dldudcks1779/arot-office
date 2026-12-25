/**
 * Byte baseline of the save path (spec S13 "byte-identical baseline", S16 1):
 * requests that use none of the ink/freetext/margin/move fields must keep
 * writing exactly the bytes origin/main wrote. The hashes in
 * fixtures/save-baseline.sha256.json were made on the code before that
 * contract was added (origin/main e390b15bf) and are not to be regenerated to
 * make a change pass: a mismatch means an existing save result changed.
 *
 * Outside inputs are fixed: the clock and time zone, node:crypto randomBytes (a
 * seeded stream restarted per case, so protected saves are byte-exact too) and
 * Electron's image decoder (a stand-in that turns the PNG bytes into a fixed
 * bitmap; the save code after the decode is what the hash pins).
 *
 * To record them on unchanged code only: SAVE_BASELINE_WRITE=1 npx vitest run tests/save-baseline.test.ts
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { applySaveRequest } from '../src/main/save-pdf'
import { buildBaselineCases, type BaselineCase } from './helpers/save-baseline-cases'
import { deterministicRandom, installFixedClock } from './helpers/fixed-clock'

const random = vi.hoisted(() => ({ next: null as null | ((length: number) => Uint8Array) }))

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  const randomBytes = ((size: number, cb?: (e: Error | null, b: Buffer) => void) => {
    const out = random.next ? Buffer.from(random.next(size)) : real.randomBytes(size)
    if (cb) {
      queueMicrotask(() => cb(null, out))
      return undefined
    }
    return out
  }) as typeof real.randomBytes
  return { ...real, default: { ...real, randomBytes }, randomBytes }
})

/** Stand-in decoder: a 2x2 BGRA bitmap derived from the image bytes */
vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: (buf: Buffer) => {
      const bgra = Buffer.alloc(16)
      for (let i = 0; i < 16; i++) bgra[i] = i % 4 === 3 ? 255 : buf[(i * 7) % buf.length]!
      return {
        isEmpty: () => false,
        getSize: () => ({ width: 2, height: 2 }),
        toBitmap: () => Buffer.from(bgra),
      }
    },
  },
}))

const FIXTURE = join(__dirname, 'fixtures', 'save-baseline.sha256.json')
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

let restoreClock: () => void = () => {}
let cases: BaselineCase[] = []
const results = new Map<string, string>()

beforeAll(async () => {
  restoreClock = installFixedClock()
  cases = await buildBaselineCases()
  for (const [index, c] of cases.entries()) {
    random.next = deterministicRandom(0x5eed0000 + index)
    const out = await applySaveRequest(c.source, c.request)
    // the skip report is part of the result: nothing in these cases is skipped
    const skips = JSON.stringify({
      text: out.skippedTextEdits,
      inserts: out.skippedTextInserts,
      images: out.skippedImageEdits,
    })
    results.set(
      c.name,
      `${sha(c.source)}:${sha(out.bytes)}:${sha(new TextEncoder().encode(skips))}`,
    )
  }
  if (process.env.SAVE_BASELINE_WRITE === '1') {
    writeFileSync(FIXTURE, `${JSON.stringify(Object.fromEntries(results), null, 2)}\n`)
  }
}, 120_000)

afterAll(() => {
  random.next = null
  restoreClock()
})

describe('save results stay byte-identical to the recorded baseline', () => {
  const recorded = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, string>

  it('covers exactly the recorded cases', () => {
    expect(cases.map((c) => c.name).sort()).toEqual(Object.keys(recorded).sort())
  })

  it.each(Object.keys(recorded))('%s', (name) => {
    expect(results.get(name)).toBe(recorded[name])
  })
})
