import { spawn } from 'node:child_process'
import { availableParallelism, constants, setPriority } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import {
  clearRooms,
  kill,
  finish,
  isRunning,
  killTree,
  RawLine,
  room,
  until,
  wait,
  type AppNews,
} from './room/room'

// Section 16 of the specification: a sound is played to the recorder as if
// through a microphone, and what it wrote is laid beside what was played.
// Another process takes the app's place, so that it can be killed.

afterEach(clearRooms)

const bytesOf = ({ buffer, byteOffset, byteLength }: Int16Array): Buffer =>
  Buffer.from(buffer, byteOffset, byteLength)

describe('a recording', () => {
  it('loses nothing while the app is busy, gets company, and the computer is loaded', async () => {
    const place = room()
    const app = place.startApp()
    await place.heard('started')
    const pid = await place.recorderPid()
    // every core busy, at the priority programs have
    const load = Array.from({ length: 12 }, () =>
      spawn(process.execPath, ['-e', 'for (const end = Date.now() + 6000; Date.now() < end; );']),
    )
    // an app that reads nothing for a while, and others that come and go
    const deaf = await RawLine.attached(place)
    for (let i = 0; i < 20; i++) {
      const line = await RawLine.attached(place)
      line.say({ type: 'resume' })
      await wait(100)
      line.hangUp()
    }
    await wait(3_000)
    load.forEach((l) => l.kill())
    deaf.hangUp()
    await finish(place, pid)
    const found = place.stretches()
    expect(found).toHaveLength(1)
    expect(found[0]!.lengthMs).toBeGreaterThan(place.sessionJson().durationMs - 60)
    expect(place.sessionJson()).toMatchObject({ state: 'finished', gaps: [] })
    await until('the end of the app', () => app.exitCode !== null)
    expect(place.processes()).toEqual([])
  }, 60_000)

  it('loses nothing while it is written down, and what is read of it by then is what stays', async () => {
    const place = room()
    const app = place.startApp()
    await place.heard('started')
    const pid = await place.recorderPid()
    // As the engine does it: at the lowest priority, here on every core, and with the file
    // read again and again up to a second before its end (apps/voice/src/main/ahead.ts).
    const load = Array.from({ length: availableParallelism() }, () => {
      const busy = spawn(process.execPath, ['-e', 'for (;;);'])
      setPriority(busy.pid!, constants.priority.PRIORITY_LOW)
      return busy
    })
    const reads: { fromMs: number; toMs: number; sound: Int16Array }[] = []
    try {
      await wait(1_500)
      for (const end = Date.now() + 8_000; Date.now() < end;) {
        const toMs = place.lengthMs() - 1_000
        const fromMs = Math.max(0, toMs - 3_333)
        if (toMs > fromMs) reads.push({ fromMs, toMs, sound: place.sound(fromMs, toMs) })
        await wait(20)
      }
    } finally {
      load.forEach((busy) => busy.kill())
    }
    await finish(place, pid)
    expect(reads.length).toBeGreaterThan(3)
    for (const { fromMs, toMs, sound } of reads) {
      expect(sound.length).toBe((toMs - fromMs) * 16)
      expect(Buffer.compare(bytesOf(sound), bytesOf(place.sound(fromMs, toMs)))).toBe(0)
    }
    const found = place.stretches()
    expect(found).toHaveLength(1)
    expect(found[0]!.lengthMs).toBeGreaterThan(place.sessionJson().durationMs - 60)
    expect(place.sessionJson()).toMatchObject({ state: 'finished', gaps: [] })
    await until('the end of the app', () => app.exitCode !== null)
  }, 60_000)

  it('loses nothing when the app is killed, and brings the app back', async () => {
    const place = room()
    const app = place.startApp()
    const started = await place.heard('started')
    const pid = await place.recorderPid()
    await wait(2_500)
    killTree(app.pid)
    const back = await place.heard('attached-again')
    expect(back.pid).not.toBe(started.pid)
    // the same recorder, which has gone on meanwhile
    expect(await place.recorderPid()).toBe(pid)
    expect(back.data.durationMs).toBeGreaterThan(2_400)
    // Again, and this time nobody but the recorder knows that app.
    await wait(1_500)
    kill(back.pid)
    const third = await place.heard('attached-again', 2)
    await wait(1_000)
    await finish(place, pid)
    const found = place.stretches()
    expect(found).toHaveLength(1)
    expect(found[0]!.lengthMs).toBeGreaterThan(place.sessionJson().durationMs - 60)
    expect(place.sessionJson().gaps).toEqual([])
    await until('the end of the app', () => !isRunning(third.pid))
    expect(place.processes()).toEqual([])
  }, 60_000)

  it('loses less than a second when the recorder is killed, and goes on by itself', async () => {
    const place = room()
    place.startApp()
    await place.heard('started')
    const killed: number[] = []
    for (const after of [2_300, 2_000]) {
      await wait(after)
      const pid = await place.recorderPid()
      kill(pid)
      killed.push(Date.now() - place.origin)
      const back: AppNews = await place.heard('resumed', killed.length)
      expect(back.data.state).toBe('recording')
    }
    await wait(2_000)
    const pid = await place.recorderPid()
    await finish(place, pid)
    const { gaps } = place.sessionJson()
    expect(gaps).toHaveLength(2)
    expect(place.files()).toHaveLength(3)
    const found = place.stretches()
    expect(found).toHaveLength(3)
    for (const [i, at] of killed.entries()) {
      const [before, after] = [found[i]!, found[i + 1]!]
      const end = before.playedMs + before.lengthMs
      expect(at - end).toBeLessThan(1_000)
      expect(gaps[i].reason).toBe('recorder')
      // the break says how long it really was
      expect(Math.abs(gaps[i].lengthMs - (after.playedMs - end))).toBeLessThan(120)
      // and it was started again at once
      expect(after.playedMs - at).toBeLessThan(5_000)
    }
    await until('the end of the app', () => place.processes().length === 0)
  }, 60_000)

  it('ends after ten minutes when the app cannot come back', async () => {
    // A minute passes in a second, and what is started again ends at once.
    const place = room({ speed: 60, relaunch: [process.execPath, '-e', '0'] })
    const app = place.startApp()
    await place.heard('started')
    const pid = await place.recorderPid()
    await wait(1_000)
    // On a busy computer the killing itself takes seconds: minutes in here.
    const inside = (): number => place.origin + (Date.now() - place.origin) * 60
    const before = inside()
    killTree(app.pid)
    const after = inside()
    await wait(7_000)
    expect(isRunning(pid)).toBe(true)
    await until('the end of the recorder', () => !isRunning(pid), 8_000)
    const session = place.sessionJson()
    expect(session).toMatchObject({ state: 'finished', finishReason: 'app-absent' })
    const end = Date.parse(session.soundUntil)
    expect(end - before).toBeGreaterThan(9 * 60_000)
    expect(end - after).toBeLessThan(13 * 60_000)
    expect(place.processes()).toEqual([])
  }, 60_000)
})
