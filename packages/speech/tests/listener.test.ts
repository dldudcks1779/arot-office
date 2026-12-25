/** How long a process stays that listens to a recording. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Listener } from '../src/listener'
import type { Host, Hosts } from '../src/process'
import type { Work } from '../src/messages'

const MINUTE = 60_000
const work = (minutes: number): Work => ({
  ...{ step: 'voices', kit: '', model: '', tool: '', sounds: [], gaps: [], language: null },
  ...{ fromMs: 0, durationMs: minutes * MINUTE },
})

const ask = vi.fn<Host['ask']>(() => Promise.resolve())
const close = vi.fn(() => Promise.resolve())
const listener = () => new Listener('r', { open: () => ({ ask, close }) } as unknown as Hosts)

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

it('is asked for a minute at a time, and rests as soon as somebody else comes', async () => {
  const one = listener()
  const other = new AbortController()
  ask.mockImplementation(() => {
    if (ask.mock.calls.length === 3) other.abort()
    return Promise.resolve()
  })
  await one.more(work(5), other.signal)
  const asked = () => ask.mock.calls.map(([{ durationMs, grows }]) => [durationMs / MINUTE, grows])
  expect(asked()).toEqual([1, 2, 3].map((minute) => [minute, true]))
  expect(one.heardMs).toBe(3 * MINUTE)
  await one.more(work(5.5), new AbortController().signal)
  expect(asked().slice(3)).toEqual([4, 5].map((minute) => [minute, true]))
  expect(close).not.toHaveBeenCalled()
})

it('goes when nobody comes back to it, and at once when it fails', async () => {
  const signal = new AbortController().signal
  const one = listener()
  await one.more(work(1), signal)
  await vi.advanceTimersByTimeAsync(29 * MINUTE)
  await one.more(work(2), signal)
  await vi.advanceTimersByTimeAsync(29 * MINUTE)
  expect(one.isOpen).toBe(true)
  await vi.advanceTimersByTimeAsync(MINUTE)
  expect([one.isOpen, close.mock.calls.length]).toEqual([false, 1])

  const other = listener()
  ask.mockRejectedValueOnce(new Error('it ended'))
  await expect(other.more(work(1), signal)).rejects.toThrow('it ended')
  expect([other.isOpen, close.mock.calls.length]).toEqual([false, 2])
})
