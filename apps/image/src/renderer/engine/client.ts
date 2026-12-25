import type { EngineCall, EngineCalls, EngineFailure, EngineReply, EngineRequest } from './protocol'

export class EngineCallError extends Error {
  constructor(
    readonly code: EngineFailure['code'],
    message: string,
    /** which command of the list was refused */
    readonly index?: number,
  ) {
    super(message)
    this.name = 'EngineCallError'
  }
}

interface Waiting {
  resolve(value: unknown): void
  reject(error: EngineCallError): void
}

/** The page's side of the worker. Calls are answered in the order they were made. */
export class EngineClient {
  private nextId = 1
  private readonly waiting = new Map<number, Waiting>()

  constructor(private readonly worker: Worker) {
    worker.onmessage = (event: MessageEvent<EngineReply>) => {
      const reply = event.data
      const waiting = this.waiting.get(reply.id)
      this.waiting.delete(reply.id)
      if ('failure' in reply) {
        const { code, message, index } = reply.failure
        waiting?.reject(new EngineCallError(code, message, index))
      } else waiting?.resolve(reply.value)
    }
    worker.onerror = (event) => {
      for (const w of this.waiting.values()) w.reject(new EngineCallError('crashed', event.message))
      this.waiting.clear()
    }
  }

  static start(): EngineClient {
    return new EngineClient(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
  }

  call<K extends EngineCall>(
    call: K,
    ...args: Parameters<EngineCalls[K]>
  ): Promise<ReturnType<EngineCalls[K]>> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      this.waiting.set(id, { resolve: resolve as Waiting['resolve'], reject })
      this.worker.postMessage({ id, call, args } satisfies EngineRequest)
    })
  }

  stop(): void {
    this.worker.terminate()
  }
}
