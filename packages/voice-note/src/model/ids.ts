function randomHex(bytes: number): string {
  let out = ''
  for (const byte of globalThis.crypto.getRandomValues(new Uint8Array(bytes))) {
    out += byte.toString(16).padStart(2, '0')
  }
  return out
}

/**
 * An id for a speaker, turn, mark or memo.
 *
 * Random rather than counted: a merged speaker leaves the list, so a counter
 * read back from the file could hand its id out a second time.
 */
export function newId(): string {
  return randomHex(8)
}

/** The id of a note. `crypto.randomUUID` is missing before Safari 15.4. */
export function newNoteId(): string {
  const hex = randomHex(16)
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    variant + hex.slice(17, 20),
    hex.slice(20),
  ].join('-')
}
