import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createConnection, createServer, Socket } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findRecording, resumeRecording, startRecording, type Recording } from '../src'
import { readReach } from '../src/line'
import {
  clearRooms,
  kill,
  finish,
  isRunning,
  killTree,
  RawLine,
  Room,
  room,
  until,
  wait,
} from './room/room'

// Things that end at the worst possible moment.

const recordings: Recording[] = []
const follow = (recording: Recording): { recording: Recording; events: string[] } => {
  recordings.push(recording)
  const events: string[] = []
  for (const what of ['interrupted', 'resumed', 'lost', 'finished'] as const) {
    recording.on(what, () => events.push(what))
  }
  return { recording, events }
}

/** In the surroundings of one room: the recorders that are started play its sound. */
const enter = (options?: ConstructorParameters<typeof Room>[0]): Room => {
  const place = room(options)
  process.env.IEUM_VOICE_TEST_INPUT = place.env.IEUM_VOICE_TEST_INPUT
  return place
}
const start = async (place: Room): Promise<ReturnType<typeof follow>> =>
  follow(await startRecording(place.host, { session: place.session, microphone: 'test-1' }))

afterEach(async () => {
  for (const recording of recordings.splice(0)) recording.detach()
  delete process.env.IEUM_VOICE_TEST_INPUT
  await clearRooms()
})

/** Puts a script in the place of the recorder. `argv` holds what it is asked. */
const pretend = (place: Room, script: string): void => {
  // `node record …`, with the room for its working folder
  writeFileSync(join(place.home, 'record.js'), `const argv = process.argv.slice(2); ${script}`)
  place.host.program = process.execPath
}
const theRealOne = (place: Room): string =>
  `const { status } = require('child_process').spawnSync(
     ${JSON.stringify(place.recorder)}, ['record', ...argv], { windowsHide: true });
   process.exit(status ?? 1)`

/** Something that says it is a recorder, and then nothing more. */
async function silentRecorder(place: Room): Promise<{ heard: string[]; close: () => void }> {
  const channel =
    process.platform === 'win32' ? `\\\\.\\pipe\\test-${randomUUID()}` : join(place.home, 'sock')
  const heard: string[] = []
  const sockets: Socket[] = []
  const server = createServer((socket) => {
    sockets.push(socket)
    socket.on('error', () => {})
    socket.on('data', (data) => {
      if (heard.push(...String(data).trim().split('\n')) > 1) return
      const status = { state: 'recording', durationMs: 0, notices: [] }
      const attached = { type: 'attached', session: place.session, pid: process.pid, begun: false }
      socket.write(`${JSON.stringify({ ...attached, microphone: null, at: 0, status })}\n`)
    })
  })
  await new Promise<void>((r) => server.listen(channel, r))
  const reach = { version: 1, session: place.session, pid: process.pid, channel }
  pretend(
    place,
    `require('fs').writeFileSync('recorder.json', ${JSON.stringify(JSON.stringify(reach))})`,
  )
  const close = (): void => {
    server.close()
    sockets.forEach((s) => s.destroy())
  }
  return { heard, close }
}

describe('a start that is said to have failed', () => {
  it('records nothing, though the recorder had answered', async () => {
    const place = enter()
    // The app stands still from the moment it is connected, for longer than it waits.
    const connect = Socket.prototype.connect
    Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
      Socket.prototype.connect = connect
      const stand = (): void => {
        for (const end = Date.now() + 5_600; Date.now() < end;);
      }
      this.once('connect', () => setImmediate(stand))
      return (connect as (...args: unknown[]) => Socket).apply(this, args)
    } as typeof connect
    await expect(start(place)).rejects.toMatchObject({ code: 'unreachable' })
    expect(await findRecording(place.host)).toBeNull()
    await until('the end of the recorder', () => place.processes().length === 0)
    expect(existsSync(join(place.home, 'sessions', place.session))).toBe(false)
  }, 40_000)

  it('is never one that was told to begin', async () => {
    const place = enter()
    const silent = await silentRecorder(place)
    const { recording } = await start(place)
    expect(silent.heard.map((line) => JSON.parse(line).type)).toEqual(['attach', 'begin'])
    recording.detach()
    silent.close()
  }, 30_000)

  it('says why', async () => {
    const place = enter()
    // where the recorder wants to put a file
    mkdirSync(join(place.home, 'sessions', place.session, 'recorder.lock'), { recursive: true })
    // Windows says of a folder in the way what it says of a file that is in use.
    const code = process.platform === 'win32' ? 'in-use' : 'io'
    await expect(start(place)).rejects.toMatchObject({ code })
    await until('the end of the recorder', () => place.processes().length === 0)
    expect(await findRecording(place.host)).toBeNull()
  }, 30_000)

  it('waits for the word of the one who starts it', async () => {
    const place = enter()
    expect(launch(place, process.pid)).toBe(0)
    const line = await RawLine.to(place.home)
    line.say({ type: 'attach', session: place.session })
    expect(await line.next('attached')).toMatchObject({ begun: false })
    line.say({ type: 'resume', id: 1 })
    expect(await line.next('refused')).toMatchObject({ id: 1 })
    // Somebody who only looks does not start it, and does not end it.
    expect(await findRecording(place.host)).toBeNull()
    await wait(800)
    expect(existsSync(join(place.home, 'sessions', place.session, 'audio'))).toBe(false)
    line.say({ type: 'begin', id: 2 })
    expect(await line.next('begun')).toMatchObject({ id: 2, status: { state: 'recording' } })
    await line.status((s) => s.durationMs > 300)
    await finish(place, await place.recorderPid())
  }, 30_000)
})

const launch = (place: Room, app: number, resume = false): number | null => {
  const args = ['record', '--home', place.home, '--session', place.session, '--app', String(app)]
  if (resume) args.push('--resume')
  return spawnSync(place.recorder, args, { env: place.env }).status
}

describe('a recorder that cannot be started again', () => {
  it('ends what was asked to end, and is found when it comes after all', async () => {
    const [ending, late] = [enter(), room()]
    const first = await start(ending)
    process.env.IEUM_VOICE_TEST_INPUT = late.env.IEUM_VOICE_TEST_INPUT
    const second = await start(late)
    await wait(1_000)
    for (const place of [ending, late]) pretend(place, 'process.exit(3)')
    // Known before the order goes out: on a slow computer the recorder would carry it out meanwhile.
    const pids = [await ending.recorderPid(), await late.recorderPid()]
    const end = first.recording.finish()
    const failed = expect(end).rejects.toMatchObject({ code: 'io' })
    pids.forEach((pid) => kill(pid))
    await until('the bad news', () => second.events.at(-1) === 'lost', 50_000)
    await failed
    expect(first.events).toEqual(['lost'])
    expect(second.events).toEqual(['interrupted', 'lost'])
    expect(await findRecording(late.host)).toBeNull()

    // One of those that were given up appears now.
    expect(launch(late, process.pid, true)).toBe(0)
    await until('it', () => second.events.at(-1) === 'resumed')
    await until('sound', () => second.recording.status.state === 'recording')
    const pid = await late.recorderPid()
    await second.recording.finish()
    expect(second.recording.ended).toEqual({ reason: 'person', complete: true })
    await until('its end', () => !isRunning(pid))
  }, 90_000)

  it('is followed by one only after the person has it started again', async () => {
    const place = enter()
    const { recording, events } = await start(place)
    await wait(600)
    pretend(place, 'process.exit(3)')
    kill(await place.recorderPid())
    await until('the bad news', () => events.at(-1) === 'lost', 50_000)
    place.host.program = place.recorder
    const order = { session: place.session, microphone: 'test-1' }
    const again = follow(await resumeRecording(place.host, order))
    await wait(4_000)
    expect(events).toEqual(['interrupted', 'lost'])
    expect(recording.ended).toBeNull()
    await again.recording.finish()
    expect(again.events).toEqual(['finished'])
  }, 90_000)

  it('is told when the last one was heard, not when that was read', async () => {
    // Ten seconds pass in one, so the recorder's clock is far ahead.
    const place = enter({ speed: 10 })
    await start(place)
    await wait(2_500)
    pretend(place, `require('fs').writeFileSync('asked', argv.join('\\n')); process.exit(3)`)
    const then = place.origin + (Date.now() - place.origin) * 10
    kill(await place.recorderPid())
    const asked = await until('the next one', () =>
      existsSync(join(place.home, 'asked')) ? readFileSync(join(place.home, 'asked'), 'utf8') : '',
    )
    const args = asked.split('\n')
    expect(Math.abs(Number(args[args.indexOf('--seen') + 1]) - then)).toBeLessThan(6_000)
  }, 30_000)
})

describe('what a dead recorder leaves behind', () => {
  it('does not take down the app that looks for a recording', async () => {
    const place = enter()
    const { recording } = await start(place)
    recording.detach()
    const pid = await place.recorderPid()
    kill(pid)
    await until('its end', () => !isRunning(pid))
    expect(await readReach(place.home)).not.toBeNull()
    // An error nobody listens to fails this run, as it ended the app.
    expect(await findRecording(place.host)).toBeNull()
    // The same with a number that belongs to another program by now.
    const reach = JSON.parse(readFileSync(join(place.home, 'recorder.json'), 'utf8'))
    writeFileSync(join(place.home, 'recorder.json'), JSON.stringify({ ...reach, pid: process.pid }))
    expect(await findRecording(place.host)).toBeNull()
    await wait(200)
  }, 30_000)
})

describe('what the person asked for last', () => {
  /** Asks, and kills the recorder before it can do it or say so. */
  const cutShort = async (place: Room, ask: () => Promise<void>): Promise<void> => {
    const pid = await place.recorderPid()
    const asked = ask()
    kill(pid)
    await asked
  }

  it('ends a recording whose recorder dies meanwhile, and records nothing more', async () => {
    const place = enter()
    const { recording, events } = await start(place)
    await wait(1_500)
    const asked = Date.now() - place.origin
    await cutShort(place, () => recording.finish())
    await until('the end', () => recording.ended)
    expect(events).toEqual(['finished'])
    expect(place.sessionJson()).toMatchObject({
      ...{ state: 'finished', finishReason: 'person' },
      // Whoever ends it misses nothing after that.
      gaps: [],
    })
    const [only, ...more] = place.stretches()
    expect(more).toEqual([])
    expect(only!.playedMs + only!.lengthMs).toBeLessThan(asked + 100)
    await until('the last process', () => place.processes().length === 0)
  }, 30_000)

  it('can be asked for twice, and once more when it is done', async () => {
    const place = enter()
    const { recording, events } = await start(place)
    await wait(1_000)
    await Promise.all([recording.finish(), recording.finish()])
    expect(events).toEqual(['finished'])
    await recording.finish()
    // That is not what was done.
    await expect(recording.discardAndFinish(0)).rejects.toMatchObject({ code: 'unreachable' })
  }, 60_000)

  it('leaves it paused', async () => {
    const place = enter()
    const { recording, events } = await start(place)
    for (let i = 0; i < 4; i++) {
      await wait(600)
      await cutShort(place, () => recording.pause())
      await until('the next recorder', () => events.at(-1) === 'resumed')
      await wait(300)
      expect(recording.status.state).toBe('paused')
      const { durationMs } = recording.status
      await wait(300)
      expect(recording.status.durationMs).toBe(durationMs)
      await recording.resume()
      await until('sound', () => recording.status.durationMs > durationMs)
      events.length = 0
    }
    await finish(place, await place.recorderPid())
  }, 40_000)

  it('cuts off what was to be discarded', async () => {
    const place = enter({ speed: 30 })
    const { recording } = await start(place)
    const rig = await RawLine.attached(place)
    await rig.status((s) => s.durationMs > 10_000)
    // Away for eleven minutes: that takes a question, and an answer.
    rig.change('unplug', { microphone: 'test-1' })
    rig.change('unplug', { microphone: 'test-2' })
    await rig.next('no-microphone')
    await wait(21_500)
    rig.change('plug', { microphone: 'test-1' })
    const { notice } = await rig.next('ask-after-break')
    await rig.status((s) => s.durationMs > notice.confirmFromMs + 10_000)
    // Long enough for the question to be on disk.
    await until('it', () => place.sessionJson().confirmFromMs === notice.confirmFromMs)
    await cutShort(place, () => recording.discardAndFinish(notice.confirmFromMs))
    await until('the end', () => recording.ended)
    expect(place.sessionJson()).toMatchObject({
      state: 'finished',
      durationMs: notice.confirmFromMs,
    })
    expect(place.sessionJson().cutAtSample).toBeUndefined()
  }, 40_000)
})

describe('a recorder nobody is waiting for', () => {
  it('does not open the microphone, and goes', async () => {
    const place = enter()
    expect(launch(place, process.pid)).toBe(0)
    const pid = await place.recorderPid()
    await wait(1_500)
    expect(isRunning(pid)).toBe(true)
    expect(existsSync(join(place.home, 'sessions', place.session, 'audio'))).toBe(false)
    // The tests have shortened its patience.
    await until('its end', () => !isRunning(pid), 10_000)
    expect(existsSync(join(place.home, 'sessions', place.session))).toBe(false)
    expect(await readReach(place.home)).toBeNull()
  }, 30_000)

  it('goes with the app that started it and never came', async () => {
    const place = enter({ relaunch: [process.execPath, '-e', '0'] })
    const gone = spawnSync(process.execPath, ['-e', '0'])
    expect(launch(place, gone.pid)).toBe(0)
    const pid = await readReach(place.home)
    if (pid) await until('its end', () => !isRunning(pid.pid), 2_500)
    expect(place.processes()).toEqual([])
  }, 30_000)
})

describe('two who follow the same recording', () => {
  it('do not remember a pause that the other one has ended', async () => {
    const place = enter()
    const first = await start(place)
    const second = follow((await findRecording(place.host))!)
    for (let i = 0; i < 4; i++) {
      await wait(500)
      await first.recording.pause()
      await second.recording.resume()
      await wait(400)
      kill(await place.recorderPid())
      await until('both', () => [first, second].every(({ events }) => events.at(-1) === 'resumed'))
      const { durationMs } = first.recording.status
      await until('sound', () => first.recording.status.durationMs > durationMs + 200)
      for (const { events } of [first, second]) events.length = 0
    }
    await finish(place, await place.recorderPid())
  }, 60_000)

  it('both come back when the recorder dies', async () => {
    const place = enter()
    const first = await start(place)
    const second = follow((await findRecording(place.host))!)
    for (let i = 0; i < 2; i++) {
      await wait(800)
      kill(await place.recorderPid())
      for (const { events } of [first, second]) {
        await until('both', () => events.at(-1) === 'resumed')
        expect(events.splice(0)).toEqual(['interrupted', 'resumed'])
      }
    }
    expect(place.processes()).toHaveLength(1)
    await finish(place, await place.recorderPid())
    for (const { events } of [first, second]) {
      await until('both', () => events.length > 0)
      expect(events).toEqual(['finished'])
    }
  }, 40_000)
})

describe('an app that leaves', () => {
  it('does not come back when a recorder takes long to start', async () => {
    const place = enter()
    const slow = `setTimeout(() => { ${theRealOne(place)} }, argv.includes('--resume') ? 8000 : 0)`
    pretend(place, slow)
    const back = join(place.home, 'back.txt')
    place.host.relaunch = [
      process.execPath,
      '-e',
      `require('fs').writeFileSync(${JSON.stringify(back)}, '')`,
    ]
    const app = place.startApp(0)
    await place.heard('started')
    const dead = await place.recorderPid()
    kill(dead)
    await until('the end of the app', () => app.exitCode !== null, 9_000)
    const pid = await until('the late recorder', async () => {
      const reach = await readReach(place.home)
      return reach && reach.pid !== dead ? reach.pid : null
    })
    await wait(4_000)
    expect(isRunning(pid)).toBe(true)
    expect(existsSync(back)).toBe(false)
    await finish(place, pid)
  }, 60_000)

  it('with the system that then does not end is back after a minute', async () => {
    // ten minutes in one
    const place = enter({ speed: 10 })
    const app = place.startApp(undefined, true)
    await place.heard('said')
    killTree(app.pid)
    const gone = Date.now()
    const back = await until('the app', () => place.news().find((n) => n.what === 'attached-again'))
    expect(back.at - gone).toBeGreaterThan(5_900)
    await finish(place, await place.recorderPid())
  }, 60_000)

  it('is not held up by a recorder that does not answer', async () => {
    const place = enter()
    const silent = await silentRecorder(place)
    const { recording } = await start(place)
    const t = performance.now()
    await recording.leave()
    expect(performance.now() - t).toBeLessThan(6_500)
    silent.close()
  }, 30_000)

  it('while a recorder is being started again does not come back', async () => {
    for (const after of [0, 120]) {
      const mark = `back-${after}.txt`
      const place: Room = enter()
      const note = `require('fs').writeFileSync(${JSON.stringify(join(place.home, mark))}, '')`
      place.host.relaunch = [process.execPath, '-e', note]
      const app = place.startApp(after)
      await place.heard('started')
      kill(await place.recorderPid())
      await until('the end of the app', () => app.exitCode !== null)
      await wait(3_000)
      expect(existsSync(join(place.home, mark))).toBe(false)
      const left = await findRecording(place.host)
      if (left) {
        follow(left)
        await finish(place, await place.recorderPid())
      }
    }
  }, 40_000)
})

describe('a recorder', () => {
  it('loses nothing while starting the app takes long', async () => {
    // Longer than the ring holds.
    const place = enter({ slowStartMs: 12_000 })
    const app = place.startApp()
    await place.heard('started')
    const pid = await place.recorderPid()
    await wait(300)
    killTree(app.pid)
    const killed = performance.now()
    // Nobody looks in meanwhile: whoever attaches is an app, and then it is there.
    await until('the app', () => place.news().find((n) => n.what === 'attached-again'), 25_000)
    expect(performance.now() - killed).toBeGreaterThan(12_000)
    await finish(place, pid)
    expect(place.sessionJson().gaps).toEqual([])
    expect(place.stretches()).toHaveLength(1)
  }, 60_000)

  it('writes down what was missed when it ends without a microphone', async () => {
    const place = enter()
    const { recording } = await start(place)
    const pid = await place.recorderPid()
    const rig = await RawLine.attached(place)
    await rig.status((s) => s.durationMs > 1_000)
    for (const microphone of ['test-1', 'test-2']) rig.change('unplug', { microphone })
    await rig.next('no-microphone')
    await wait(2_000)
    rig.hangUp()
    await recording.finish()
    await until('the end of the recorder', () => !isRunning(pid))

    const ended = place.sessionJson()
    expect(ended.gaps).toEqual([
      { atMs: ended.durationMs, lengthMs: expect.any(Number), reason: 'microphone' },
    ])
    expect(ended.gaps[0].lengthMs).toBeGreaterThanOrEqual(2_000)
    // Whoever opens the folder later finds the same.
    const tool = place.recorder.replace('ieum-voice-recorder', 'ieum-voice-tool')
    const folder = join(place.home, 'sessions', place.session)
    expect(spawnSync(tool, ['recover', '--dir', folder], { windowsHide: true }).status).toBe(0)
    expect(place.sessionJson()).toEqual(ended)
  }, 60_000)

  it('does not let strangers who say nothing keep the app out', async () => {
    const place = enter()
    const { recording } = await start(place)
    const { channel } = (await readReach(place.home))!
    let closed = 0
    const strangers = Array.from({ length: 31 }, () => {
      const socket = createConnection(channel)
      socket.on('error', () => {})
      return socket.on('close', () => closed++)
    })
    await until('the end of their patience', () => closed === 31, 9_000)
    strangers.forEach((s) => s.destroy())
    const other = (await findRecording(place.host))!
    expect(other.status.state).toBe('recording')
    other.detach()
    expect(recording.status.state).toBe('recording')
    await finish(place, await place.recorderPid())
  }, 30_000)

  it('can be started right after another has finished', async () => {
    const place = enter()
    const { recording } = await start(place)
    // One that reads nothing holds up the old one's goodbye.
    const deaf = createConnection((await readReach(place.home))!.channel)
    deaf.on('error', () => {})
    deaf.write(`${JSON.stringify({ type: 'attach', session: place.session })}\n`)
    deaf.pause()
    await wait(1_000)
    const finished = new Promise((r) => recording.once('finished', r))
    await recording.finish()
    await finished
    const next = await startRecording(place.host, { session: 'the-next', microphone: null })
    follow(next)
    deaf.destroy()
    const pid = await place.recorderPid()
    // But a recording that runs is said to run at once.
    const t = Date.now()
    const third = startRecording(place.host, { session: 'a-third', microphone: null })
    await expect(third).rejects.toMatchObject({ code: 'busy' })
    expect(Date.now() - t).toBeLessThan(2_000)
    await next.finish()
    await until('its end', () => !isRunning(pid))
  }, 30_000)

  it('says whether the computer is kept awake', async () => {
    const place = enter()
    const { recording } = await start(place)
    const keeps = (awake: boolean) => () => recording.status.power.awake === awake
    if (process.platform === 'win32') await until('that', keeps(true))
    else expect(recording.status.power.awake).toEqual(expect.any(Boolean))
    await recording.pause()
    await until('rest', keeps(false))
    await finish(place, await place.recorderPid())
  }, 30_000)
})
