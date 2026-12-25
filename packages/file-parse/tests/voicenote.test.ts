import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bytesSource, createNote, writeNote, type VoiceNote } from '@genoffice/voice-note'
import { allowVoiceNotes, attachableMaxBytes, isAttachableExt, parseFileToText } from '../src'

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ieum-voicenote-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function noteFile(): Promise<string> {
  const made = createNote({
    segments: [{ file: 'audio/0001.opus', durationMs: 90_000, source: 'recorded' }],
    createdAt: '2026-12-20T05:30:00.000Z',
    items: [{ id: 'm1', kind: 'memo', atMs: 61_000, text: 'ask about the budget' }],
  })
  const note: VoiceNote = {
    ...made,
    transcript: {
      ...made.transcript,
      state: 'done',
      speakers: [{ id: 's1', name: '김하늘' }],
      turns: [
        {
          id: 't1',
          speaker: 's1',
          startMs: 0,
          endMs: 4_000,
          text: '시작하겠습니다.',
          words: [],
          edited: false,
          overlap: false,
        },
      ],
    },
  }
  const chunks: Uint8Array[] = []
  await writeNote({
    note,
    sounds: new Map([['audio/0001.opus', bytesSource(new TextEncoder().encode('SOUND-BYTES'))]]),
    sink: { write: async (chunk) => void chunks.push(chunk.slice()) },
  })
  const path = join(dir, '회의.voicenote')
  writeFileSync(path, Buffer.concat(chunks))
  return path
}

describe('a voice note as material', () => {
  it('can be attached only by an app that offers voice notes', () => {
    expect(isAttachableExt('voicenote')).toBe(false)
    allowVoiceNotes()
    expect(isAttachableExt('voicenote')).toBe(true)
    // its size is its sound, which is not read
    expect(attachableMaxBytes('voicenote')).toBe(Number.POSITIVE_INFINITY)
  })

  it('is what was said, by whom and when, and nothing of its sound', async () => {
    const read = await parseFileToText(await noteFile())
    expect(read).toMatchObject({ ok: true })
    const text = (read as { text: string }).text
    expect(text).toContain('김하늘')
    expect(text).toContain('시작하겠습니다.')
    expect(text).toContain('ask about the budget')
    expect(text).not.toContain('SOUND-BYTES')
    expect(text).not.toContain('audio/')
    expect(text).not.toContain(dir)
  })

  it('that is none is said so', async () => {
    const path = join(dir, 'broken.voicenote')
    writeFileSync(path, 'not a note')
    expect(await parseFileToText(path)).toMatchObject({ ok: false })
  })
})
