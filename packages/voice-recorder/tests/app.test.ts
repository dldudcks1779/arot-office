import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findRecording, MicrophoneMeter, startRecording, type Recording } from '../src'
import { clearRooms, finish, isRunning, kill, RawLine, Room, room, until, wait } from './room/room'

const recordings: Recording[] = []

/** In the surroundings of one room: the recorders that are started play its sound. */
const enter = (options?: ConstructorParameters<typeof Room>[0]): Room => {
  const place = room(options)
  process.env.IEUM_VOICE_TEST_INPUT = place.env.IEUM_VOICE_TEST_INPUT
  return place
}

afterEach(async () => {
  // or they would start their recorders again
  for (const recording of recordings.splice(0)) recording.detach()
  delete process.env.IEUM_VOICE_TEST_INPUT
  await clearRooms()
})

describe('an app', () => {
  const start = async (place: Room, microphone: string | null = null): Promise<Recording> => {
    const order = { session: place.session, microphone }
    const recording = await startRecording(place.host, order)
    recordings.push(recording)
    return recording
  }

  it('that leaves on purpose is not started again', async () => {
    const place = enter()
    const recording = await start(place, 'test-2')
    const pid = await place.recorderPid()
    const other = await RawLine.attached(place)
    await recording.leave()
    other.hangUp()
    await wait(3_000)
    expect(place.processes()).toHaveLength(1)
    expect(place.news()).toEqual([])
    const again = (await findRecording(place.host))!
    expect(again.status).toMatchObject({ state: 'recording', microphone: { id: 'test-2' } })
    const finished = new Promise((r) => again.on('finished', r))
    await again.finish()
    expect(await finished).toEqual({ reason: 'person', complete: true })
    await until('the end of the recorder', () => !isRunning(pid))
    expect(await findRecording(place.host)).toBeNull()
    expect(place.processes()).toEqual([])
  }, 90_000)

  it('cannot begin a second recording, or one in another folder', async () => {
    const place = enter()
    const recording = await start(place)
    const order = { session: 'another', microphone: null }
    await expect(startRecording(place.host, order)).rejects.toMatchObject({ code: 'busy' })
    recording.detach()
    const pid = await place.recorderPid()

    const outside = enter()
    mkdirSync(join(outside.home, 'sessions'))
    for (const session of ['../elsewhere', outside.home, '..', 'a/b', '']) {
      const refused = startRecording(outside.host, { session, microphone: null })
      await expect(refused).rejects.toMatchObject({ code: 'internal' })
    }
    const refused = startRecording(
      { ...outside.host, mayUseMicrophone: () => Promise.resolve(false) },
      order,
    )
    await expect(refused).rejects.toMatchObject({ code: 'not-allowed' })
    expect(outside.processes()).toEqual([])

    for (const session of ['another', '../x', outside.home, undefined]) {
      const line = await RawLine.to(place.home)
      line.say({ type: 'attach', session })
      expect(await line.next('refused')).toMatchObject({ why: 'wrong-session' })
      await until('the end of the line', () => line.closed)
    }
    const line = await RawLine.attached(place)
    line.say({ type: 'finish', id: 3, session: '../x' })
    expect(await line.next('refused')).toMatchObject({ id: 3, why: 'wrong-session' })
    line.say({ type: 'discard-and-finish', id: 4, confirmFromMs: 0 })
    expect(await line.next('refused')).toMatchObject({ id: 4, why: 'out-of-date' })
    line.hangUp()
    await finish(place, pid)
  }, 90_000)

  it('hears what happens to the microphone, the computer and the disk', async () => {
    // The recorder takes a stream that gives nothing for 2 s of its clock for one that stands still,
    // and that is 2000 / speed ms of real time: at 4, a runner that is held up for half a second.
    const place = enter({ speed: 4 })
    const recording = await start(place, 'test-1')
    const pid = await place.recorderPid()
    const rig = await RawLine.attached(place)
    await rig.status((s) => s.state === 'recording' && s.level > 0.2 && s.durationMs > 3_000)
    expect(recording.status.power).toMatchObject({ screenKeptOn: expect.any(Boolean) })

    rig.change('unplug', { microphone: 'test-1' })
    expect((await rig.next('switched')).notice.device.id).toBe('test-2')
    rig.change('plug', { microphone: 'test-1' })
    expect((await rig.next('switched')).notice.device.id).toBe('test-1')

    await recording.pause()
    await rig.status((s) => s.state === 'paused' && s.openGap.reason === 'pause')
    await recording.resume()
    await rig.status((s) => s.state === 'recording' && s.openGap === null)

    const { durationMs } = recording.status
    rig.change('sleep', { ms: 5 * 60_000 })
    await rig.status((s) => s.state === 'recording' && s.durationMs > durationMs + 5_000)
    rig.change('sleep', { ms: 11 * 60_000 })
    await rig.next('ask-after-sleep')
    // An app that comes now learns of it.
    const late = (await findRecording(place.host))!
    expect(late.status.state).toBe('asking')
    expect(late.status.notices[0]).toMatchObject({ type: 'ask-after-sleep' })
    late.detach()
    await recording.resume()
    await rig.status((s) => s.state === 'recording' && s.openGap === null)

    rig.change('unplug', { microphone: 'test-1' })
    rig.change('unplug', { microphone: 'test-2' })
    await rig.next('no-microphone')
    rig.change('sleep', { ms: 0 })
    rig.change('plug', { microphone: 'test-2' })
    await rig.status((s) => s.state === 'recording' && s.microphone.id === 'test-2')
    rig.change('mute', { microphone: 'test-2' })
    // A minute of its clock after sound: 15 s at this speed.
    await rig.next('no-sound', 30_000)

    rig.change('disk-free', { bytes: 300 << 20 })
    await rig.next('disk-low')
    const finished = new Promise((r) => recording.on('finished', r))
    rig.change('disk-free', { bytes: 100 << 20 })
    expect(await finished).toEqual({ reason: 'disk', complete: true })
    await until('the end of the recorder', () => !isRunning(pid))
    const { gaps } = place.sessionJson()
    const reasons = gaps.map((g: { reason: string }) => g.reason)
    expect(reasons, JSON.stringify(gaps)).toEqual([
      'microphone',
      'pause',
      'sleep',
      'sleep',
      'microphone',
    ])
  }, 90_000)

  it('lets the person pick another microphone for one that gives no sound', async () => {
    const place = enter({ speed: 4 })
    const recording = await start(place, 'test-1')
    const pid = await place.recorderPid()
    const rig = await RawLine.attached(place)
    rig.change('mute', { microphone: 'test-1' })
    const { others } = await rig.status((s) => s.noSound, 30_000)
    expect(others).toEqual([{ id: 'test-2', name: 'Microphone test-2' }])

    await recording.pick('test-2')
    expect((await rig.next('switched')).notice.device.id).toBe('test-2')
    const after = await rig.status((s) => s.microphone.id === 'test-2' && s.level > 0.2)
    expect(after).toMatchObject({ noSound: false, others: [], pick: null })
    const late = await RawLine.to(place.home)
    late.say({ type: 'attach', session: place.session })
    expect(await late.next('attached')).toMatchObject({ microphone: 'test-2' })

    // The next recorder goes on with it as well.
    const resumed = new Promise<void>((r) => recording.once('resumed', () => r()))
    kill(pid)
    await resumed
    await until('sound', () => recording.status.level > 0.2)
    expect(recording.status.microphone).toMatchObject({ id: 'test-2' })
    await recording.finish()
  }, 90_000)

  it('sees the microphones and how loud they are before it records', async () => {
    const place = enter()
    const meter = await MicrophoneMeter.start(place.host, 'test-1')
    const seen: Record<string, any> = {}
    for (const what of ['microphones', 'opened', 'failed', 'computer'] as const) {
      meter.on(what, (news: unknown) => (seen[what] = news))
    }
    meter.on('level', (level) => (seen.level = Math.max(seen.level ?? 0, level)))
    await until('a level', () => seen.level > 0.2 && seen.computer && seen.microphones)
    expect(seen.microphones.map((m: { id: string }) => m.id)).toEqual(['test-1', 'test-2'])
    expect(seen.opened.id).toBe('test-1')
    expect(seen.computer).toEqual({ power: expect.any(Object), diskLow: false })
    meter.choose('gone')
    expect(await until('a failure', () => seen.failed)).toBe('failed')
    meter.choose(null)
    await until('the first of them', () => seen.opened.id === 'test-1')
    const before = place.processes()
    expect(before).toHaveLength(1)
    await meter.close()
    expect(isRunning(Number(before[0]!.split(' ')[0]))).toBe(false)
  }, 90_000)

  it('is told when the system ends everything, and everything is saved', async () => {
    const place = enter()
    const recording = await start(place)
    const pid = await place.recorderPid()
    await wait(1_500)
    const finished = new Promise((r) => recording.on('finished', r))
    if (process.platform === 'win32') sayGoodbye(pid)
    else kill(pid, 'SIGTERM')
    expect(await finished).toEqual({ reason: 'system', complete: true })
    await until('the end of the recorder', () => !isRunning(pid))
    expect(place.sessionJson()).toMatchObject({ state: 'finished', finishReason: 'system' })
    expect(place.stretches()).toHaveLength(1)
  }, 90_000)
})

/** Tells one recorder what Windows tells every program at a sign-out. */
function sayGoodbye(pid: number): void {
  const code = `
    Add-Type -Namespace W -Name U -MemberDefinition '
      [DllImport("user32.dll", CharSet = CharSet.Unicode)]
      public static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string c, string n);
      [DllImport("user32.dll")]
      public static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
      [DllImport("user32.dll")]
      public static extern IntPtr SendMessage(IntPtr w, uint m, IntPtr a, IntPtr b);'
    $w = [IntPtr]::Zero
    while (($w = [W.U]::FindWindowEx([IntPtr]::Zero, $w, 'IeumVoiceRecorder', [NullString]::Value)) -ne [IntPtr]::Zero) {
      $owner = 0
      [void][W.U]::GetWindowThreadProcessId($w, [ref]$owner)
      if ($owner -eq ${pid}) {
        [void][W.U]::SendMessage($w, 0x11, [IntPtr]::Zero, [IntPtr]::Zero)
        [void][W.U]::SendMessage($w, 0x16, [IntPtr]1, [IntPtr]::Zero)
        exit 0
      }
    }
    exit 1`
  execFileSync('powershell', ['-NoProfile', '-Command', code])
}
