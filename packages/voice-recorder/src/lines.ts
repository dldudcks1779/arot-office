import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'

/**
 * Calls back for every line of JSON. An error of the stream is left to whoever
 * owns it: without a listener of its own, `readline` would throw it again, and
 * a recorder that died would take the app with it.
 */
export function readLines<T>(input: Readable, take: (message: T) => void): void {
  const lines = createInterface({ input })
  lines.on('error', () => {})
  lines.on('line', (line) => {
    let message: T
    try {
      message = JSON.parse(line) as T
    } catch {
      return
    }
    take(message)
  })
}
