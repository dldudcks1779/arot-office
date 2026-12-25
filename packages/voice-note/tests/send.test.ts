import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import {
  bytesSource,
  openNote,
  writeNoteToSend,
  type OpenedNote,
  type SendChoice,
} from '../src/index'
import { manifest, notes, noteZip, sink, soundBytes, sounds, transcript } from './helpers'

async function send(opened: OpenedNote, choice: SendChoice) {
  const out = sink()
  await writeNoteToSend({ note: opened.note, base: opened, choice, sink: out })
  const bytes = out.bytes()
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
  const files = Object.values(zip.files).filter((file) => !file.dir)
  const names = files.map((file) => file.name).sort()
  return { bytes, names, copy: await openNote(bytesSource(bytes)) }
}

const contains = (bytes: Uint8Array, part: Uint8Array) =>
  Buffer.from(bytes).includes(Buffer.from(part.subarray(200, 240)))

describe('a copy to send', () => {
  const stray = soundBytes(3000, 21)
  const open = async (extra: Record<string, unknown> = {}) =>
    openNote(bytesSource(await noteZip({ 'audio/0009.opus': stray, 'later.bin': stray, ...extra })))

  it('holds no sound at all when only the text goes', async () => {
    const opened = await open()
    const { bytes, names, copy } = await send(opened, { sound: false, items: true })
    expect(names).toEqual(['manifest.json', 'notes.json', 'transcript.json'])
    for (const sound of [...Object.values(sounds), stray])
      expect(contains(bytes, sound)).toBe(false)
    expect(copy.issues).toEqual({ manifest: null, transcript: null, notes: null })
    expect(copy.note.manifest).toMatchObject({ soundRemoved: true, audio: [], durationMs: 10_000 })
    expect(copy.note.transcript).toEqual(opened.note.transcript)
    expect(copy.note.notes).toEqual(opened.note.notes)
    expect(opened.note.manifest).toEqual(manifest())
  })

  it('holds the sound, every entry and every memo when all of it goes', async () => {
    const { bytes, names, copy } = await send(await open(), { sound: true, items: true })
    expect(names).toEqual([
      'audio/0001.opus',
      'audio/0002.m4a',
      'audio/0009.opus',
      'later.bin',
      'manifest.json',
      'notes.json',
      'transcript.json',
    ])
    for (const sound of Object.values(sounds)) expect(contains(bytes, sound)).toBe(true)
    expect({ ...copy.note.manifest, id: manifest().id }).toEqual(manifest())
  })

  it.each([true, false])('leaves out marks and memos but not gaps (sound: %s)', async (sound) => {
    const opened = await open({ 'notes.json': notes({ draft: '비밀 메모' }) })
    const { bytes, copy } = await send(opened, { sound, items: false })
    expect(copy.note.notes).toEqual({ version: 1, items: [], gaps: notes().gaps })
    const json = await (await JSZip.loadAsync(bytes)).file('notes.json')!.async('string')
    expect(json).not.toMatch(/비밀|표지/)
    expect(copy.sounds.size).toBe(sound ? 2 : 0)
  })

  it('tells nothing about the voices, and nothing unknown, without the sound', async () => {
    const people = ['a', 'b', 'c']
    const own = {
      speakers: people.map((id) => ({ id, name: null })),
      alike: [['a', 'b']],
      notAlike: [['a', 'c']],
      alikeRuns: ['run'],
      futureVoices: [0.25],
    }
    const opened = await open({
      'manifest.json': manifest({ futurePath: '비밀' }),
      'transcript.json': transcript(own),
      'notes.json': notes({ futureDraft: '비밀' }),
    })
    const keysOf = async (choice: SendChoice) => {
      const zip = await JSZip.loadAsync((await send(opened, choice)).bytes)
      const names = ['manifest.json', 'transcript.json', 'notes.json']
      const texts = await Promise.all(names.map((name) => zip.file(name)!.async('string')))
      return texts.join().match(/future\w+|alike\w*|notAlike/g) ?? []
    }
    expect(await keysOf({ sound: false, items: true })).toEqual([])
    expect(await keysOf({ sound: true, items: false })).toEqual(['alike', 'notAlike', 'alikeRuns'])
    expect((await keysOf({ sound: true, items: true })).sort()).toEqual([
      'alike',
      'alikeRuns',
      'futureDraft',
      'futurePath',
      'futureVoices',
      'notAlike',
    ])
  })

  it('does not pass on memos inside a damaged notes.json', async () => {
    const opened = await open({ 'notes.json': '{"items":[{"text":"비밀"' })
    const { bytes } = await send(opened, { sound: true, items: false })
    const json = await (await JSZip.loadAsync(bytes)).file('notes.json')!.async('string')
    expect(JSON.parse(json)).toEqual({ version: 1, items: [], gaps: [] })
  })

  it('is another note, and does not wait for sound it does not have', async () => {
    const opened = await open({ 'transcript.json': transcript({ state: 'partial', nextMs: 7000 }) })
    const text = await send(opened, { sound: false, items: true })
    expect(text.copy.note.manifest.id).not.toBe(manifest().id)
    expect(text.copy.note.transcript).toMatchObject({ state: 'stopped', nextMs: 7000 })
    const whole = await send(opened, { sound: true, items: true })
    expect(whole.copy.note.transcript.state).toBe('partial')
  })
})
