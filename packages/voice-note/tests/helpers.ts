import JSZip from 'jszip'

import type { ByteSink, ByteSource, VoiceNote } from '../src/index'

export const NOW = new Date('2026-12-20T05:30:00.000Z')

/** Bytes that look like sound: they do not compress and no two places are alike. */
export function soundBytes(length: number, seed = 1): Uint8Array {
  const out = new Uint8Array(length)
  let x = seed * 2654435761
  for (let i = 0; i < length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) | 0
    out[i] = x >>> 24
  }
  return out
}

/** A source that remembers the largest piece asked for. */
export function source(bytes: Uint8Array): ByteSource & { largest: number; total: number } {
  return {
    size: bytes.byteLength,
    largest: 0,
    total: 0,
    async read(start, end) {
      this.largest = Math.max(this.largest, end - start)
      this.total += end - start
      return bytes.slice(start, end)
    },
  }
}

export function sink(): ByteSink & { bytes(): Uint8Array; largest: number } {
  const chunks: Uint8Array[] = []
  return {
    largest: 0,
    async write(chunk) {
      this.largest = Math.max(this.largest, chunk.byteLength)
      chunks.push(chunk.slice())
    },
    bytes: () => new Uint8Array(Buffer.concat(chunks)),
  }
}

/** A ZIP made by another program. Objects are written as JSON. */
export async function zip(
  entries: Record<string, unknown>,
  method: 'STORE' | 'DEFLATE' = 'DEFLATE',
): Promise<Uint8Array> {
  const out = new JSZip()
  for (const [name, value] of Object.entries(entries)) {
    const raw = value instanceof Uint8Array || typeof value === 'string'
    const sound = name.startsWith('audio/') && method === 'DEFLATE' ? 'STORE' : method
    out.file(name, raw ? value : JSON.stringify(value), { compression: sound })
  }
  return out.generateAsync({ type: 'uint8array' })
}

export const manifest = (extra: object = {}): Record<string, unknown> => ({
  format: 'voicenote',
  version: 1,
  id: '0f1e2d3c-0000-4000-8000-000000000001',
  createdAt: '2026-12-20T05:00:00.000Z',
  durationMs: 10_000,
  language: 'ko',
  audio: [
    { file: 'audio/0001.opus', startMs: 0, durationMs: 6000, source: 'recorded' },
    {
      file: 'audio/0002.m4a',
      startMs: 6000,
      durationMs: 4000,
      source: 'imported',
      originalName: '회의.m4a',
    },
  ],
  soundRemoved: false,
  models: { transcribe: null, diarize: { file: 'd.gguf', sha256: 'ab' } },
  ...extra,
})

export const transcript = (extra: object = {}): Record<string, unknown> => ({
  version: 1,
  state: 'done',
  nextMs: 10_000,
  speakers: [
    { id: 'a', name: '김하나' },
    { id: 'b', name: null },
  ],
  turns: [
    turn('t1', 'a', 0, '오늘 회의를 시작합니다.'),
    turn('t2', 'b', 3000, '네 좋습니다.'),
    turn('t3', 'a', 7000, '다음 안건입니다.'),
  ],
  lanes: [
    { speaker: 'a', startMs: 0, endMs: 3000 },
    { speaker: 'b', startMs: 3000, endMs: 5000 },
    { speaker: 'a', startMs: 7000, endMs: 9000 },
  ],
  ...extra,
})

export const notes = (extra: object = {}): Record<string, unknown> => ({
  version: 1,
  items: [
    { id: 'm1', kind: 'mark', atMs: 1500, text: '' },
    { id: 'm2', kind: 'memo', atMs: 6500, text: '표지 사진은 새로' },
  ],
  gaps: [{ atMs: 6000, lengthMs: 180_000, reason: 'call' }],
  ...extra,
})

/** A turn whose words take one second each. */
export function turn(id: string, speaker: string, startMs: number, text: string) {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i) => ({
      text: word,
      startMs: startMs + i * 1000,
      endMs: startMs + i * 1000 + 800,
    }))
  const endMs = words[words.length - 1]?.endMs ?? startMs
  return { id, speaker, startMs, endMs, text, words, edited: false, overlap: false }
}

export const sounds = {
  'audio/0001.opus': soundBytes(300_000, 3),
  'audio/0002.m4a': soundBytes(120_000, 5),
}

export const noteZip = (extra: Record<string, unknown> = {}): Promise<Uint8Array> =>
  zip({
    'manifest.json': manifest(),
    'transcript.json': transcript(),
    'notes.json': notes(),
    ...sounds,
    ...extra,
  })

/** The sample note without a file, for the edits. */
export const sampleNote = (): VoiceNote =>
  ({ manifest: manifest(), transcript: transcript(), notes: notes() }) as unknown as VoiceNote
