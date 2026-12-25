/**
 * The browser-safe half of the proof of work: the challenge as the service
 * sends it, the leading-zero count and the expiry error. The search itself is
 * in `pow.ts` (Node: a worker thread); a host without Node hands the client
 * its own `solvePow` and uses these.
 */
export interface PowChallenge {
  /** the signed string, sent back exactly as received */
  challenge: string
  difficulty_bits: number
  /** Unix seconds */
  expires_at: number
}

/** a challenge as the 428 body carries it (top level, not inside `error`); null when malformed */
export function powChallengeOf(body: unknown): PowChallenge | null {
  const c = (body as { challenge?: unknown } | null)?.challenge as
    { challenge?: unknown; difficulty_bits?: unknown; expires_at?: unknown } | undefined
  if (!c || typeof c !== 'object') return null
  const bits = c.difficulty_bits
  if (
    typeof c.challenge !== 'string' ||
    c.challenge.length === 0 ||
    c.challenge.length > 1024 ||
    typeof bits !== 'number' ||
    !Number.isInteger(bits) ||
    // past 32 bits the search would run for hours: a broken answer, not a challenge
    bits < 0 ||
    bits > 32 ||
    typeof c.expires_at !== 'number' ||
    !Number.isFinite(c.expires_at)
  ) {
    return null
  }
  return { challenge: c.challenge, difficulty_bits: bits, expires_at: c.expires_at }
}

/** Leading zero bits of a digest, from the first byte's highest bit */
export function leadingZeroBits(digest: Uint8Array): number {
  let bits = 0
  for (const byte of digest) {
    if (byte === 0) {
      bits += 8
      continue
    }
    return bits + Math.clz32(byte) - 24
  }
  return bits
}

export class PowExpiredError extends Error {
  constructor() {
    super('proof of work challenge expired')
    this.name = 'PowExpiredError'
  }
}
