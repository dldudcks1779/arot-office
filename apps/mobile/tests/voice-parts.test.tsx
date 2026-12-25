import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NoteItem } from '@genoffice/voice-note'
import { SPEECH_LANGUAGES } from '../../../packages/speech/src/models'
import { partOf, sizeText } from '../src/renderer/editors/voice/format'
import { RecordingDesk } from '../src/renderer/editors/voice/host/recorder'
import { into } from '../src/renderer/editors/voice/speakers/people'
import { VOICE_LANGUAGES } from '../src/renderer/editors/voice/start/languages'
import { barsOf } from '../src/renderer/editors/voice/start/StartScreen'

describe('the small parts of the voice screens', () => {
  it('offers the languages that the model knows', () => {
    expect([...VOICE_LANGUAGES].sort()).toEqual([...SPEECH_LANGUAGES].sort())
  })

  it('never divides by a size that is not known yet', () => {
    expect([partOf(0, 0), partOf(5, 0), partOf(5, 10), partOf(20, 10)]).toEqual([0, 0, 0.5, 1])
  })

  it('puts the right ending to a name that others are merged into', () => {
    const named = ['화자 1', '화자 3', '화자 10', '민서', '이도윤', '서울', 'Kim']
    expect(named.map(into)).toEqual(['로', '으로', '으로', '로', '으로', '로', '(으)로'])
  })

  it('shows sizes as a phone counts them', () => {
    expect([10_100, 386_400_000, 1_240_000_000].map((bytes) => sizeText(bytes, 'ko'))).toEqual([
      '11KB',
      '386MB',
      '1.2GB',
    ])
  })

  it('shows loudness in steps of equal ratio', () => {
    expect([0, 0.0001, 0.01, 0.1, 1, 2].map(barsOf)).toEqual([0, 0, 3, 12, 20, 20])
  })
})

describe('the memos of a recording on the disk', () => {
  let hidden = false
  afterEach(() => {
    hidden = false
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('are written once for many letters, and at once when the app goes out of sight', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const written: string[] = []
    let isFull = false
    const folders = {
      readNote: async () => null,
      readItems: async () => [],
      writeItems: async (_session: string, items: readonly NoteItem[]) => {
        if (isFull) throw new Error('no space')
        written.push(items.map(({ text }) => text).join())
      },
    }
    const recorder = { available: true, session: 's', status: { durationMs: 9_000 }, news: [] }
    const bridge = { onRecorder: () => () => {}, recorder: async () => recorder }
    const desk = new RecordingDesk(bridge as never, folders as never, () => 'ko')
    const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    await desk.look()

    desk.addItem('memo', '사', { id: 'm' })
    for (const text of ['사진', '사진은']) desk.editItem('m', text)
    await pass(0)
    expect(written).toEqual(['사'])
    await pass(500)
    expect(written).toEqual(['사', '사진은'])

    desk.editItem('m', '사진은 새로')
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await pass(0)
    expect(written.at(-1)).toBe('사진은 새로')

    // A full disk is asked again, also when nothing more is written.
    await pass(500)
    isFull = true
    desk.editItem('m', '사진은 새로 찍기')
    await pass(1_000)
    isFull = false
    expect(written).toHaveLength(3)
    await pass(2_000)
    expect(written.at(-1)).toBe('사진은 새로 찍기')
    desk.stop()
  })
})
