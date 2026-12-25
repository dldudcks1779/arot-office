/**
 * Handing a built document (build_document) to a tab that loads it itself.
 * The main process changes what it keeps about a tab (title, unsaved flag,
 * "holds a result") only once that tab says it shows the new document.
 *
 * - This tab (`current`): the placement is held under a commit id until the
 *   editor reports its load; a failed load leaves the tab as it was.
 * - The earlier result's tab (`replace`): the tab claims the request before it
 *   loads. A tab that has not claimed it within the wait loses it (the result
 *   opens in a new tab), and a late claim is refused, so the late tab never
 *   loads it too.
 *
 * No Electron import, so the rules are tested on their own.
 */
import { randomUUID } from 'node:crypto'

export interface HandoffTimers {
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const realTimers: HandoffTimers = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

interface Waiter {
  wcId: number
  claimed: boolean
  finish(replaced: boolean): void
}

/** Replacements of an earlier result waiting for that tab, by request id */
export class BuiltReplaceWaiters {
  private waiters = new Map<string, Waiter>()

  constructor(
    private readonly answerMs: number,
    private readonly timers: HandoffTimers = realTimers,
    private readonly newId: () => string = randomUUID,
  ) {}

  /**
   * Sends the request to tab `wcId` and resolves whether it shows the new
   * document: false when the tab is gone, refuses, fails, or does not claim
   * the request in time.
   */
  ask(
    wcId: number,
    send: (requestId: string) => void,
    onGone: (gone: () => void) => () => void,
  ): Promise<boolean> {
    const requestId = this.newId()
    return new Promise((resolve) => {
      let settled = false
      let stopWatching = () => {}
      const finish = (replaced: boolean) => {
        if (settled) return
        settled = true
        this.timers.clearTimeout(timer)
        this.waiters.delete(requestId)
        stopWatching()
        resolve(replaced)
      }
      const timer = this.timers.setTimeout(() => {
        // once claimed, the tab is loading: its own answer (or its end) settles it
        if (!this.waiters.get(requestId)?.claimed) finish(false)
      }, this.answerMs)
      this.waiters.set(requestId, { wcId, claimed: false, finish })
      stopWatching = onGone(() => finish(false))
      send(requestId)
    })
  }

  /** The tab may load the new document: true only for its own request still waiting */
  claim(wcId: number, requestId: unknown): boolean {
    if (typeof requestId !== 'string') return false
    const waiter = this.waiters.get(requestId)
    if (!waiter || waiter.wcId !== wcId || waiter.claimed) return false
    waiter.claimed = true
    return true
  }

  /** The tab's answer; a "replaced" without a claim does not count */
  answer(wcId: number, requestId: unknown, replaced: unknown): void {
    if (typeof requestId !== 'string') return
    const waiter = this.waiters.get(requestId)
    if (!waiter || waiter.wcId !== wcId) return
    waiter.finish(replaced === true && waiter.claimed)
  }

  get size(): number {
    return this.waiters.size
  }
}

/** Placements into the asking tab, held until its editor reports the load */
export class PendingCurrentPlacements {
  private pending = new Map<number, { id: string; commit: () => void }>()

  constructor(private readonly newId: () => string = randomUUID) {}

  /** Holds `commit` for tab `wcId` (replacing one it held) and gives its id */
  hold(wcId: number, commit: () => void): string {
    const id = this.newId()
    this.pending.set(wcId, { id, commit })
    return id
  }

  /** The editor's report: runs the held commit after a load, drops it after a failure */
  settle(wcId: number, id: unknown, loaded: unknown): boolean {
    const held = this.pending.get(wcId)
    if (!held || typeof id !== 'string' || held.id !== id) return false
    this.pending.delete(wcId)
    if (loaded === true) held.commit()
    return loaded === true
  }

  drop(wcId: number): void {
    this.pending.delete(wcId)
  }

  has(wcId: number): boolean {
    return this.pending.has(wcId)
  }
}
