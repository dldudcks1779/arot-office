/**
 * The first Antigravity check is asked once more when it came back with nothing:
 * a request held for the check is dropped when the answer is "not connected".
 */
import { describe, expect, it, vi } from 'vitest'
import { defaultAiSettings } from '../src/providers'
import { createSubscriptionStatusService, type SubscriptionDetection } from '../src/subscription'
import type { AiSubscriptionProviderId } from '../src/types'

function serviceOf(answers: Array<Omit<SubscriptionDetection, 'provider'>>) {
  let asked = 0
  const seen: string[] = []
  const service = createSubscriptionStatusService({
    getSettings: () => defaultAiSettings(),
    setMeteredAccepted: () => undefined,
    acceptanceStore: { read: async () => ({}), write: async () => undefined },
    detect: async (provider) => ({ provider, ...answers[Math.min(asked++, answers.length - 1)]! }),
    onChange: (statuses) =>
      seen.push(
        statuses.antigravity.state + (statuses.antigravity.rechecking ? ' rechecking' : ''),
      ),
  })
  return {
    service,
    seen,
    asked: () => asked,
    check: (provider: AiSubscriptionProviderId) => service.check([provider]),
  }
}

const FAILED = { state: 'error', error: 'failed: no answer' } as const
const TIMED_OUT = { state: 'error', error: 'timeout: no answer' } as const
const READY = { state: 'ready' } as const

describe('the first Antigravity check', () => {
  it.each([FAILED, TIMED_OUT])('is asked once more when it came back with %o', async (first) => {
    const s = serviceOf([first, READY])
    expect((await s.check('antigravity')).antigravity.state).toBe('ready')
    expect(s.asked()).toBe(2)
    // the failure is shown at once, marked as being looked at again
    expect(s.seen).toEqual(['error rechecking', 'ready'])
    expect(s.service.getStatuses().antigravity.rechecking).toBeUndefined()
  })

  it('reports the failure when the second answer is one too, and later checks ask once', async () => {
    const s = serviceOf([FAILED])
    expect((await s.check('antigravity')).antigravity.state).toBe('error')
    expect(s.asked()).toBe(2)
    await s.check('antigravity')
    expect(s.asked()).toBe(3)
  })

  it('is looked at again later by itself until an answer comes', async () => {
    vi.useFakeTimers()
    try {
      const s = serviceOf([FAILED, FAILED, FAILED, READY])
      expect((await s.check('antigravity')).antigravity.rechecking).toBeUndefined()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(s.asked()).toBe(3)
      await vi.advanceTimersByTimeAsync(40_000)
      expect(s.service.getStatuses().antigravity.state).toBe('ready')
      await vi.advanceTimersByTimeAsync(600_000)
      expect(s.asked()).toBe(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes a real answer as it is', async () => {
    for (const answer of [
      { state: 'signed-out' } as const,
      { state: 'error', error: 'needs-update: too old' } as const,
    ]) {
      const s = serviceOf([answer])
      await s.check('antigravity')
      expect(s.asked()).toBe(1)
    }
  })

  it('asks the other programs once', async () => {
    const s = serviceOf([FAILED])
    await s.check('codex')
    expect(s.asked()).toBe(1)
  })
})
