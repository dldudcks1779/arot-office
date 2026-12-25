import type { DocxParsed } from '../contract'
import type { DocxReadFailure } from './parse'

export type DocxReadResult = { parsed: DocxParsed } | { error: DocxReadFailure }

export function parseDocxOffThread(bytes: Uint8Array): {
  result: Promise<DocxReadResult | null>
  dispose(): void
} {
  let worker: Worker | undefined
  let complete: (result: DocxReadResult | null) => void
  const result = new Promise<DocxReadResult | null>((resolve) => {
    complete = (outcome) => {
      worker?.terminate()
      worker = undefined
      resolve(outcome)
    }
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<DocxReadResult>) => complete(event.data)
      worker.onerror = () => complete({ error: 'docxReadUnavailable' })
      worker.onmessageerror = () => complete({ error: 'docxReadUnavailable' })
      worker.postMessage(bytes, bytes.buffer instanceof ArrayBuffer ? [bytes.buffer] : [])
    } catch {
      complete({ error: 'docxReadUnavailable' })
    }
  })
  return { result, dispose: () => complete(null) }
}
