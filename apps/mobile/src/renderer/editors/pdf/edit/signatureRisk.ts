// Whether writing over a PDF would end a certificate signature that still holds.
//
// A signature covers the byte ranges listed in its /ByteRange, and the one gap between
// them is the hex string of the signature itself. Saving writes the whole file again, so
// after it the listed offsets no longer frame that string. Checking the frame needs no
// certificate code (the engine worker has none), works on a password-protected file (a
// signature dictionary is never compressed and its numbers are never encrypted), and
// stops asking once the signature is already gone.

const MARK = [...'/ByteRange'].map((ch) => ch.charCodeAt(0))
/** `[0 1234567890 1234567890 1234567890]` with generous padding. */
const RANGE_WINDOW = 160
const RANGE = /^\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/

const isHexOrSpace = (c: number): boolean =>
  (c >= 0x30 && c <= 0x39) ||
  (c >= 0x41 && c <= 0x46) ||
  (c >= 0x61 && c <= 0x66) ||
  c === 0x3c ||
  c === 0x3e ||
  c === 0x20 ||
  c === 0x09 ||
  c === 0x0a ||
  c === 0x0c ||
  c === 0x0d ||
  c === 0x00

function framesSignature(bytes: Uint8Array, markEnd: number): boolean {
  const window = String.fromCharCode(...bytes.subarray(markEnd, markEnd + RANGE_WINDOW))
  const match = RANGE.exec(window)
  if (!match) return false
  const [, start1, length1, start2, length2] = match.map(Number) as [number, ...number[]]
  const gapStart = start1! + length1!
  if (start2! <= gapStart || start2! + length2! > bytes.length) return false
  for (let i = gapStart; i < start2!; i++) if (!isHexOrSpace(bytes[i]!)) return false
  return true
}

/** True when at least one signature of the file still frames its own bytes. */
export function hasIntactSignature(bytes: Uint8Array): boolean {
  let at = bytes.indexOf(MARK[0]!)
  while (at >= 0) {
    let k = 1
    while (k < MARK.length && bytes[at + k] === MARK[k]) k++
    if (k === MARK.length && framesSignature(bytes, at + k)) return true
    at = bytes.indexOf(MARK[0]!, at + 1)
  }
  return false
}
