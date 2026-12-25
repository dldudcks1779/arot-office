// What the AI panel shows of each run next to its messages: the steps the AI took, and the
// reply while it is being written.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AiWorkStep } from '@genoffice/ui'

export interface AiTurn {
  readonly runId: number
  /** shown in place of what was sent (a quick request sends a long instruction) */
  readonly label?: string
  /** the part of the document the message is about */
  readonly scope?: string
  readonly steps: readonly AiWorkStep[]
  readonly running: boolean
  /** the reply so far; empty once it is a message of the conversation */
  readonly liveText: string
}

/** Text arrives many times a second; the panel draws it at most this often. */
const LIVE_TEXT_MS = 60

export interface AiTurnStore {
  readonly turns: ReadonlyMap<number, AiTurn>
  start(runId: number, shown?: { label?: string; scope?: string }): void
  text(runId: number, text: string): void
  stepStarted(runId: number, name: string): void
  stepDone(runId: number, step: AiWorkStep): void
  /** The run is over: nothing of it is under way any more. */
  end(runId: number): void
  remove(runId: number): void
  /** Finished turns of a kept conversation. */
  restore(turns: readonly AiTurn[]): void
  clear(): void
  /** The turns as they are now (`turns` lags a render behind). */
  latest(): ReadonlyMap<number, AiTurn>
}

export function useAiTurns(): AiTurnStore {
  const ref = useRef<ReadonlyMap<number, AiTurn>>(new Map())
  const [turns, setTurns] = useState(ref.current)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const publish = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    setTurns(ref.current)
  }, [])
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  const patch = useCallback((runId: number, change: (turn: AiTurn) => Partial<AiTurn>) => {
    const turn = ref.current.get(runId)
    if (!turn) return false
    ref.current = new Map(ref.current).set(runId, { ...turn, ...change(turn) })
    return true
  }, [])

  const store = useRef<Omit<AiTurnStore, 'turns'> | null>(null)
  store.current ??= {
    start(runId, shown) {
      ref.current = new Map(ref.current).set(runId, {
        runId,
        ...shown,
        steps: [],
        running: true,
        liveText: '',
      })
      publish()
    },
    text(runId, text) {
      if (patch(runId, () => ({ liveText: text })))
        timer.current ??= setTimeout(publish, LIVE_TEXT_MS)
    },
    stepStarted(runId, name) {
      patch(runId, (turn) => ({ steps: [...turn.steps, { name, summary: name, running: true }] }))
      publish()
    },
    stepDone(runId, step) {
      patch(runId, (turn) => {
        const at = turn.steps.findIndex((s) => s.running && s.name === step.name)
        return {
          steps: at < 0 ? [...turn.steps, step] : turn.steps.map((s, i) => (i === at ? step : s)),
        }
      })
      publish()
    },
    end(runId) {
      patch(runId, (turn) => ({
        running: false,
        liveText: '',
        steps: turn.steps.filter((s) => !s.running),
      }))
      publish()
    },
    remove(runId) {
      const next = new Map(ref.current)
      next.delete(runId)
      ref.current = next
      publish()
    },
    restore(kept) {
      ref.current = new Map([...ref.current, ...kept.map((turn) => [turn.runId, turn] as const)])
      publish()
    },
    clear() {
      ref.current = new Map()
      publish()
    },
    latest: () => ref.current,
  }
  return { ...store.current, turns }
}
