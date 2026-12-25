// Captions from speech: the app's way of hearing in the editing kit's place for
// one. How a recording is heard is tested in packages/speech.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { heardSpeech } from '../src/main/heard-speech'
// @ts-expect-error plain JavaScript of the host, without types
import { hearWith } from '../host/speech.mjs'

const app = vi.hoisted(() => ({
  isPackaged: true,
  getAppPath: () => '',
  getPath: () => '',
}))
vi.mock('electron', () => ({ app, dialog: {}, net: {}, utilityProcess: {} }))

const dir = 'C:/films/one'

describe('what was heard', () => {
  it('is one text, with the words at their seconds of the whole', () => {
    const pieces = [
      { text: 'part 1', words: [{ text: 'part', startMs: 500, endMs: 900 }] },
      { text: '', words: [] },
      { text: 'part 2', words: [{ text: 'part', startMs: 17_900, endMs: 18_250 }] },
    ]
    expect(heardSpeech(pieces)).toEqual({
      text: 'part 1 part 2',
      words: [
        { token: 'part', start: 0.5, end: 0.9 },
        { token: 'part', start: 17.9, end: 18.25 },
      ],
    })
  })
})

describe("the kit's place for a service of this computer", () => {
  const words = [{ token: 'hello', start: 0.2, end: 0.6 }]
  const setUp = (refuse = '') => {
    const asked: string[] = []
    const service = {} as {
      verbs: string[]
      ready(): boolean
      run(verb: string, args: object, context: object): Promise<{ index: unknown[] }>
    }
    const askShell = async (op: string) => {
      asked.push(op)
      if (op === refuse) throw new Error('no')
      return op === 'hearSpeech' ? { text: 'hello', words } : null
    }
    const ffmpeg = () => {
      asked.push('ffmpeg')
      return { done: Promise.resolve() }
    }
    return { asked, service, askShell, ffmpeg }
  }

  it('asks for the model before anything, and gives the timed words', async () => {
    const { asked, service, askShell, ffmpeg } = setUp()
    hearWith(service, { askShell, ffmpeg, available: true })
    expect([service.verbs, service.ready()]).toEqual([['asr'], true])
    const made = await service.run('asr', { src: 'assets/a.mp4' }, { root: dir })
    expect(made.index).toEqual([
      { src: 'assets/a.mp4', dur: 0.6, text: 'hello', words, transcribed: true },
    ])
    expect(asked).toEqual(['readySpeech', 'ffmpeg', 'hearSpeech', 'stopSpeech'])
  })

  it('does nothing more when the person says no, or the engine is not there', async () => {
    const no = setUp('readySpeech')
    hearWith(no.service, { ...no, available: true })
    await expect(no.service.run('asr', { src: 'a.mp4' }, { root: dir })).rejects.toThrow('no')
    expect(no.asked).toEqual(['readySpeech', 'stopSpeech'])
    const none = setUp()
    hearWith(none.service, { ...none, available: false })
    expect([none.service.verbs, none.service.ready()]).toEqual([[], false])
  })
})

describe('an installed app', () => {
  const resources = mkdtempSync(join(tmpdir(), 'ieum-video-speech-'))
  afterEach(() => {
    Reflect.deleteProperty(process, 'resourcesPath')
    rmSync(resources, { recursive: true, force: true })
  })

  it('makes captions only when the engine came with it, which voice notes bring', async () => {
    Object.assign(process, { resourcesPath: resources })
    const canHear = async () => {
      vi.resetModules()
      return (await import('../src/main/speech')).canHearSpeech()
    }
    expect(await canHear()).toBe(false)
    const kit = join(resources, 'speech', 'kit', `${process.platform}-${process.arch}`)
    mkdirSync(kit, { recursive: true })
    writeFileSync(join(kit, '.stamp'), '')
    expect(await canHear()).toBe(true)
  })
})
