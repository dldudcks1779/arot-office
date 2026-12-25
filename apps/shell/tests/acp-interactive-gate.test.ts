/**
 * Every `ai:stream` handler hands the ACP callbacks over only for a turn of the
 * person's conversation (decision 0192). The handlers need a running Electron
 * main process, so this reads their source: without the condition a one-off
 * text request would run on Antigravity again and nothing else would notice.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const HANDLERS = [
  'apps/docs/src/main/docs-main.ts',
  'apps/sheets/src/main/sheets-main.ts',
  'apps/slides/src/main/ai-stream.ts',
]

describe('the ACP callbacks of the ai:stream handlers', () => {
  it.each(HANDLERS)('%s passes them only for an interactive request', (path) => {
    const source = readFileSync(resolve(__dirname, '../../..', path), 'utf8')
    const given = [...source.matchAll(/onAcpNativeDone: \(\) =>/g)]
    expect(given).toHaveLength(1)
    const before = source.slice(Math.max(0, given[0]!.index - 1200), given[0]!.index)
    expect(before).toMatch(/\.\.\.\([^?]*request\.interactive === true\s*\?/)
  })
})
