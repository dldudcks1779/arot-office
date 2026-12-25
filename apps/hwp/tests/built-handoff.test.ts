import { describe, expect, it, vi } from 'vitest'
import {
  BuiltReplaceWaiters,
  PendingCurrentPlacements,
  type HandoffTimers,
} from '../src/main/built-handoff'

/**
 * The main side of handing a built document to a tab: a result placed in the
 * asking tab is committed only after its editor loaded it, and a replacement
 * the earlier result's tab takes up too late is refused.
 */

function fakeTimers() {
  const due: Array<{ run: () => void; cleared: boolean }> = []
  const timers: HandoffTimers = {
    setTimeout: (run) => {
      const handle = { run, cleared: false }
      due.push(handle)
      return handle
    },
    clearTimeout: (handle) => {
      ;(handle as { cleared: boolean }).cleared = true
    },
  }
  const fire = () => {
    for (const handle of due.splice(0)) if (!handle.cleared) handle.run()
  }
  return { timers, fire }
}

function waitersWith(timers: HandoffTimers) {
  let n = 0
  return new BuiltReplaceWaiters(30_000, timers, () => `r${++n}`)
}

const noWatch = () => () => {}

describe('PendingCurrentPlacements', () => {
  it('commits only after the editor reports a load', () => {
    let n = 0
    const pending = new PendingCurrentPlacements(() => `c${++n}`)
    const commit = vi.fn()
    const id = pending.hold(7, commit)
    expect(commit).not.toHaveBeenCalled()
    expect(pending.settle(7, id, true)).toBe(true)
    expect(commit).toHaveBeenCalledTimes(1)
    // settled once: a second report does nothing
    expect(pending.settle(7, id, true)).toBe(false)
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('drops the placement when the load failed, so the tab keeps its title and state', () => {
    const pending = new PendingCurrentPlacements(() => 'c1')
    const commit = vi.fn()
    pending.hold(7, commit)
    expect(pending.settle(7, 'c1', false)).toBe(false)
    expect(commit).not.toHaveBeenCalled()
    expect(pending.has(7)).toBe(false)
  })

  it('takes a report only from its own tab and for its latest placement', () => {
    let n = 0
    const pending = new PendingCurrentPlacements(() => `c${++n}`)
    const first = vi.fn()
    const second = vi.fn()
    const old = pending.hold(7, first)
    const latest = pending.hold(7, second)
    expect(pending.settle(8, latest, true)).toBe(false)
    expect(pending.settle(7, old, true)).toBe(false)
    expect(pending.settle(7, 42, true)).toBe(false)
    expect(pending.settle(7, latest, true)).toBe(true)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('forgets a closed tab', () => {
    const pending = new PendingCurrentPlacements(() => 'c1')
    const commit = vi.fn()
    pending.hold(7, commit)
    pending.drop(7)
    expect(pending.settle(7, 'c1', true)).toBe(false)
    expect(commit).not.toHaveBeenCalled()
  })
})

describe('BuiltReplaceWaiters', () => {
  it('replaces when the tab claims in time and then loads', async () => {
    const { timers } = fakeTimers()
    const waiters = waitersWith(timers)
    const sent: string[] = []
    const done = waiters.ask(5, (id) => sent.push(id), noWatch)
    expect(waiters.claim(5, sent[0])).toBe(true)
    waiters.answer(5, sent[0], true)
    expect(await done).toBe(true)
    expect(waiters.size).toBe(0)
  })

  it('refuses a claim after the wait ran out, so the late tab does not load it', async () => {
    const { timers, fire } = fakeTimers()
    const waiters = waitersWith(timers)
    const sent: string[] = []
    const done = waiters.ask(5, (id) => sent.push(id), noWatch)
    fire()
    // the caller opens a new tab now
    expect(await done).toBe(false)
    expect(waiters.claim(5, sent[0])).toBe(false)
    // a late "replaced" changes nothing either
    waiters.answer(5, sent[0], true)
    expect(waiters.size).toBe(0)
  })

  it('keeps waiting for a tab that claimed before the wait ran out', async () => {
    const { timers, fire } = fakeTimers()
    const waiters = waitersWith(timers)
    const sent: string[] = []
    let settled: boolean | undefined
    const done = waiters.ask(5, (id) => sent.push(id), noWatch).then((v) => (settled = v))
    expect(waiters.claim(5, sent[0])).toBe(true)
    fire()
    await Promise.resolve()
    expect(settled).toBeUndefined()
    waiters.answer(5, sent[0], false)
    await done
    expect(settled).toBe(false)
  })

  it('does not count a "replaced" that came without a claim, or from another tab', async () => {
    const { timers } = fakeTimers()
    const waiters = waitersWith(timers)
    const sent: string[] = []
    const done = waiters.ask(5, (id) => sent.push(id), noWatch)
    expect(waiters.claim(6, sent[0])).toBe(false)
    waiters.answer(6, sent[0], true)
    expect(waiters.size).toBe(1)
    waiters.answer(5, sent[0], true)
    expect(await done).toBe(false)
  })

  it('gives up when the tab goes away', async () => {
    const { timers } = fakeTimers()
    const waiters = waitersWith(timers)
    let gone: () => void = () => {}
    const stop = vi.fn()
    const done = waiters.ask(
      5,
      () => {},
      (cb) => {
        gone = cb
        return stop
      },
    )
    gone()
    expect(await done).toBe(false)
    expect(stop).toHaveBeenCalled()
  })
})
