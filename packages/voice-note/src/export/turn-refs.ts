/**
 * Short names for turns that an AI can repeat.
 *
 * A turn's place in the list moves when another one is split, and its id is
 * long and could be anything in a file made elsewhere. So the name is the start
 * of a digest of the id, as long as it takes to tell the turns apart.
 */

import type { Turn } from '../model/types'

const MIN_LENGTH = 4
/** No i, l, o or u, which are easily mistaken. */
const LETTERS = '0123456789abcdefghjkmnpqrstvwxyz'

/** The name of every turn, by turn id. */
export function turnRefs(turns: readonly Turn[]): Map<string, string> {
  const sorted = turns
    .map(({ id }) => ({ id, digest: digestOf(id) }))
    .sort((a, b) => (a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0))
  return new Map(
    sorted.map(({ id, digest }, i) => {
      const near = [sorted[i - 1], sorted[i + 1]].map((other) => shared(digest, other?.digest))
      return [id, digest.slice(0, Math.max(MIN_LENGTH, ...near.map((length) => length + 1)))]
    }),
  )
}

/**
 * The turn a name stands for, with or without its brackets. A name may have
 * become too short or longer than needed since it was given out; it counts as
 * long as it fits one turn only.
 */
export function findTurn(
  turns: readonly Turn[],
  refs: ReadonlyMap<string, string>,
  ref: string,
): Turn | undefined {
  const name = ref.toLowerCase().replace(/[^0-9a-z]/g, '')
  if (name.length < MIN_LENGTH) return undefined
  const exact = turns.find(({ id }) => refs.get(id) === name)
  if (exact) return exact
  const fitting = turns.filter(({ id }) => digestOf(id).startsWith(name))
  return fitting.length === 1 ? fitting[0] : undefined
}

function shared(a: string, b = ''): number {
  let length = 0
  while (length < a.length && a[length] === b[length]) length++
  return length
}

/** Ten letters of 5 bits from two 32-bit hashes. Only has to spread, not to keep a secret. */
function digestOf(id: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < id.length; i++) {
    const code = id.charCodeAt(i)
    a = Math.imul(a ^ code, 0x9e3779b1)
    b = Math.imul(b ^ code, 0x5f356495)
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ (b >>> 13)
  b = Math.imul(b ^ (b >>> 16), 0xc2b2ae35) ^ (a >>> 13)
  let out = ''
  for (const hash of [a, b]) {
    for (let shift = 0; shift < 25; shift += 5) out += LETTERS[(hash >>> shift) & 31]
  }
  return out
}
