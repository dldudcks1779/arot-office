/** The groups in `transcript.alike` and `notAlike`, read and changed without trusting what is there. */

import type { Transcript } from './types'

/**
 * Groups of two or more different members out of whatever `value` is. `read`
 * gives a member, or null for one that cannot be in a group.
 */
export function readGroups<T>(value: unknown, read: (member: unknown) => T | null): T[][] {
  const groups: T[][] = []
  for (const raw of Array.isArray(value) ? (value as unknown[]) : []) {
    const members = new Set<T>()
    for (const one of Array.isArray(raw) ? (raw as unknown[]) : []) {
      const member = read(one)
      if (member !== null) members.add(member)
    }
    if (members.size > 1) groups.push([...members])
  }
  return groups
}

type Groups = readonly (readonly string[])[]

/** The same object when nothing changes, and no key when no group is left. */
export function withGroups(transcript: Transcript, groups: Groups): Transcript {
  const { alike, ...rest } = transcript
  if (JSON.stringify(alike ?? []) === JSON.stringify(groups)) return transcript
  return groups.length > 0 ? { ...rest, alike: groups } : rest
}

type Pair = readonly [string, string]

const isPair = (group: string[]): group is [string, string] => group.length === 2

/** Pairs out of whatever `value` is, each of them once. */
export function readPairs(value: unknown, read: (member: unknown) => string | null): Pair[] {
  const pairs = new Map<string, Pair>()
  for (const pair of readGroups(value, read).filter(isPair)) {
    const key = JSON.stringify([...pair].sort())
    if (!pairs.has(key)) pairs.set(key, pair)
  }
  return [...pairs.values()]
}

/** As `withGroups`, for the pairs a person told apart. */
export function withPairs(transcript: Transcript, pairs: readonly Pair[]): Transcript {
  const { notAlike, ...rest } = transcript
  if (JSON.stringify(notAlike ?? []) === JSON.stringify(pairs)) return transcript
  return pairs.length > 0 ? { ...rest, notAlike: pairs } : rest
}

/** Follows a change of the speakers: `now` tells who somebody is now, null for nobody. */
export function regroup(transcript: Transcript, now: (id: string) => string | null): Transcript {
  const read = (id: unknown) => now(id as string)
  const { alike, notAlike } = transcript
  const regrouped = alike ? withGroups(transcript, readGroups(alike, read)) : transcript
  return notAlike ? withPairs(regrouped, readPairs(notAlike, read)) : regrouped
}

/**
 * The groups a person can still be asked about. Whoever is known to be somebody
 * else than one before them in the group is left out, and so is a group in which
 * the person has given two different names.
 */
export function stillOpen(transcript: Transcript, groups: Groups): string[][] {
  const { notAlike = [] } = transcript
  const apart = (a: string, b: string) =>
    notAlike.some((pair) => pair.includes(a) && pair.includes(b))
  return groups
    .map((group) =>
      group.reduce<string[]>(
        (kept, id) => (kept.some((one) => apart(one, id)) ? kept : [...kept, id]),
        [],
      ),
    )
    .filter((group) => group.length > 1 && !namedApart(transcript, group))
}

/** Whether a person has given two of them different names, and so told them apart. */
function namedApart({ speakers }: Transcript, group: readonly string[]): boolean {
  const names = speakers.flatMap(({ id, name }) =>
    name !== null && group.includes(id) ? name : [],
  )
  return new Set(names).size > 1
}
