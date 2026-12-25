/**
 * The /InkList fingerprint stored as `/GenOfficeInk /FP` (spec S13 "fingerprint").
 *
 * Every number of the ink list is rounded to two decimals (negative zero becomes
 * 0); paths are joined with ';' and the numbers of a path with ','; the UTF-8 of
 * that text is hashed with 64-bit FNV-1a and written as 16 lowercase hex digits.
 *
 * One module for every side: the PC main-process save, the mobile engine worker
 * save and the readers. The save also writes /InkList with `roundInkPaths`, so the
 * fingerprint of a freshly written annotation always matches; a mismatch on read
 * means another app changed /InkList (the per-point widths are then dropped).
 * Plain TS with no imports: runs in Node, the renderer and web workers.
 */

/** Rounds one ink coordinate to two decimals; -0 becomes 0. */
export function roundInkCoord(value: number): number {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Every path with every number rounded by `roundInkCoord` (new arrays). */
export function roundInkPaths(paths: readonly (readonly number[])[]): number[][] {
  return paths.map((path) => path.map(roundInkCoord))
}

/** The text the fingerprint hashes: rounded numbers, ',' within a path, ';' between paths. */
export function inkFingerprintText(paths: readonly (readonly number[])[]): string {
  return paths.map((path) => path.map((n) => String(roundInkCoord(n))).join(',')).join(';')
}

const FNV64_OFFSET = 0xcbf29ce484222325n
const FNV64_PRIME = 0x100000001b3n
const MASK64 = 0xffffffffffffffffn

/** 64-bit FNV-1a of the UTF-8 of `text`, as 16 lowercase hex digits. */
export function fnv1a64Hex(text: string): string {
  let hash = FNV64_OFFSET
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte)
    hash = (hash * FNV64_PRIME) & MASK64
  }
  return hash.toString(16).padStart(16, '0')
}

/** The `/FP` value of an /InkList (rounded first, so raw and rounded paths agree). */
export function inkFingerprint(paths: readonly (readonly number[])[]): string {
  return fnv1a64Hex(inkFingerprintText(paths))
}
