import type { OpenedNote } from '../file/read-note'
import type { FileStamp } from './host'

export const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1]

/** For values as they come out of JSON. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x)
  const same = (key: string): boolean => key in y && sameJson(x[key], y[key])
  return keys.length === Object.keys(y).length && keys.every(same)
}

/** Filters with an answer that may take a moment. */
export async function those<T>(
  all: readonly T[],
  wanted: (one: T) => boolean | Promise<boolean>,
): Promise<T[]> {
  const found: T[] = []
  for (const one of all) if (await wanted(one)) found.push(one)
  return found
}

export const sameStamp = (a: FileStamp | null, b: FileStamp | null): boolean =>
  a !== null && b !== null && a.size === b.size && a.mtimeMs === b.mtimeMs

/** Whether two states of a note file have the same things at the same places. */
export function sameParts(a: OpenedNote, b: OpenedNote): boolean {
  const [x, y] = [a.archive.entries, b.archive.entries]
  return (
    x.length === y.length &&
    x.every(({ name, header, dataStart }, i) => {
      const other = y[i]!
      return (
        name === other.name &&
        dataStart === other.dataStart &&
        header.size === other.header.size &&
        header.crc === other.header.crc
      )
    })
  )
}

type Handler<Told extends unknown[]> = (...told: Told) => void

/** Tells whoever listens. */
export class Listeners<Events extends { [Name in keyof Events]: unknown[] }> {
  private readonly handlers: { [Name in keyof Events]?: Handler<Events[Name]>[] } = {}

  /** Returns the way to stop. */
  on<Name extends keyof Events>(name: Name, handler: Handler<Events[Name]>): () => void {
    this.handlers[name] = [...(this.handlers[name] ?? []), handler]
    return () => {
      this.handlers[name] = this.handlers[name]?.filter((one) => one !== handler)
    }
  }

  removeAllListeners(): void {
    for (const name of Object.keys(this.handlers)) delete this.handlers[name as keyof Events]
  }

  protected emit<Name extends keyof Events>(name: Name, ...told: Events[Name]): void {
    this.handlers[name]?.forEach((handler) => handler(...told))
  }
}
