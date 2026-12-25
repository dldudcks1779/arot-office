/**
 * fontkit 3 for pdf-lib, whose subset embedder still calls fontkit 1's
 * `subset.encodeStream()` (data, end, error events); fontkit 3 encodes in one
 * call, so the adapter replays that as one data event. fontkit itself stays
 * with the caller, who gives its `create`.
 */
interface SubsetLike {
  encode(): Uint8Array
  encodeStream?: () => unknown
}
interface FontLike {
  createSubset(): SubsetLike
}

export function pdfLibFontkitFrom<F extends FontLike>(
  createFont: (bytes: Uint8Array) => F,
): { create(bytes: Uint8Array): F } {
  return {
    create(bytes) {
      const font = createFont(bytes)
      const createSubset = font.createSubset.bind(font)
      Object.defineProperty(font, 'createSubset', {
        configurable: true,
        value: () => {
          const subset = createSubset()
          subset.encodeStream = () => singleChunkStream(() => subset.encode())
          return subset
        },
      })
      return font
    },
  }
}

type StreamEvent = 'data' | 'end' | 'error'

function singleChunkStream(produce: () => Uint8Array) {
  const handlers: Record<StreamEvent, ((value?: unknown) => void)[]> = {
    data: [],
    end: [],
    error: [],
  }
  queueMicrotask(() => {
    try {
      const bytes = produce()
      for (const handler of handlers.data) handler(bytes)
      for (const handler of handlers.end) handler()
    } catch (error: unknown) {
      for (const handler of handlers.error) handler(error)
    }
  })
  const stream = {
    on(event: StreamEvent, handler: (value?: unknown) => void) {
      handlers[event].push(handler)
      return stream
    },
  }
  return stream
}
