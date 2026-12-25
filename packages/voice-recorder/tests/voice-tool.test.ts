import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// The built program as the app meets it. What it does with sounds is tested in
// native/tool/tests and native/core/tests.
const TOOL = join(
  __dirname,
  '../native/target/release',
  process.platform === 'win32' ? 'ieum-voice-tool.exe' : 'ieum-voice-tool',
)

const run = (args: string[], input?: Buffer) =>
  spawnSync(TOOL, args, { input, maxBuffer: 1 << 26, windowsHide: true })

describe('ieum-voice-tool', () => {
  let dir = ''
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), '녹음-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('turns samples into Opus and gives a stretch of them back', () => {
    const seconds = 3
    const pcm = Buffer.alloc(48_000 * 2 * seconds)
    for (let i = 0; i < pcm.length / 2; i++) {
      pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 19)), i * 2)
    }
    const file = join(dir, '0001.opus')
    const made = run(
      ['convert', '--pcm', 's16', '--rate', '48000', '--channels', '1', '--opus', file],
      pcm,
    )
    expect(made.stderr.toString()).toBe('')
    expect(JSON.parse(made.stdout.toString())).toMatchObject({ durationMs: 3000, damaged: false })

    const part = run(['range', '--in', file, '--from-ms', '1000', '--to-ms', '1500'])
    expect(part.status).toBe(0)
    expect(part.stdout.length).toBe(500 * 16 * 2)
  })

  it('fails with a code and one line that names no file', () => {
    const missing = run(['probe', '--in', join(dir, 'secret.mp3')])
    expect(missing.status).toBe(3)
    expect(missing.stderr.toString()).not.toContain('secret')
    expect(JSON.parse(missing.stderr.toString())).toMatchObject({ error: 'io' })
  })
})
