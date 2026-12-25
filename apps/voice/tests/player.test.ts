// @vitest-environment jsdom
/** Sounds that are only made when they are wanted, as on phones. */
import { beforeEach, describe, expect, it } from 'vitest'
import { Player } from '../src/renderer/player/player'
import { FakeAudio, fakeBrowser } from './fake-page'

const settled = () => new Promise((done) => setTimeout(done, 5))

describe('a sound that has to be made first', () => {
  let asked: string[]
  let give: Map<string, (url: string | null) => void>
  const sound = (name: string, startMs: number) => ({
    startMs,
    durationMs: 10_000,
    url: () =>
      new Promise<string>((done, fail) => {
        asked.push(name)
        give.set(name, (url) => (url === null ? fail(new Error('gone')) : done(url)))
      }),
  })
  const make = () => new Player([sound('a', 0), sound('b', 10_000)], 20_000)

  beforeEach(() => {
    fakeBrowser()
    asked = []
    give = new Map()
  })

  it('plays from the place that was asked for once it is there', async () => {
    const player = make()
    player.play(13_000)
    expect([asked, FakeAudio.last.paused]).toEqual([['b'], true])
    give.get('b')!('blob:b')
    await settled()
    expect(FakeAudio.last).toMatchObject({ src: 'blob:b', currentTime: 3, paused: false })
    player.close()
  })

  it('opens the one that was wanted last, whichever is made first', async () => {
    const player = make()
    player.play(13_000)
    player.play(2_000)
    give.get('a')!('blob:a')
    await settled()
    give.get('b')!('blob:b')
    await settled()
    expect(FakeAudio.last).toMatchObject({ src: 'blob:a', currentTime: 2, paused: false })
    player.close()
  })

  it('says when it cannot be made, and asks anew the next time', async () => {
    const player = make()
    player.play(0)
    give.get('a')!(null)
    await settled()
    expect(player.getState()).toEqual({ playing: false, failed: true })
    player.play(0)
    expect(asked).toEqual(['a', 'a'])
    give.get('a')!('blob:a')
    await settled()
    expect(player.getState()).toEqual({ playing: true, failed: false })
    expect(FakeAudio.last.paused).toBe(false)
    player.close()
  })

  it('says nothing of an answer that comes after a person stopped it, and asks anew', async () => {
    for (const answer of [null, 'blob:a']) {
      const player = make()
      player.play(0)
      player.pause()
      give.get('a')!(answer)
      await settled()
      expect(player.getState(), String(answer)).toEqual({ playing: false, failed: false })
      expect(FakeAudio.last.src).not.toBe('blob:a')
      asked.length = 0
      player.play(4_000)
      expect(asked).toEqual(['a'])
      give.get('a')!('blob:a2')
      await settled()
      expect(FakeAudio.last).toMatchObject({ src: 'blob:a2', currentTime: 4, paused: false })
      player.close()
    }
  })

  it('does not begin after a person stopped it', async () => {
    const player = make()
    player.play(0)
    player.pause()
    give.get('a')!('blob:a')
    await settled()
    expect(FakeAudio.last.paused).toBe(true)
    player.close()
  })
})
