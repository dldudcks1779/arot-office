/** The few ZIP records this package reads and writes. ZIP64 starts past the size limits. */

export const LOCAL_SIG = 0x04034b50
export const CENTRAL_SIG = 0x02014b50
export const END_SIG = 0x06054b50
export const LOCAL_BYTES = 30
export const CENTRAL_BYTES = 46
export const END_BYTES = 22

export const STORED = 0
export const DEFLATED = 8

export const FLAG_ENCRYPTED = 0x1
/** Sizes follow the data instead of standing in the local header. */
export const FLAG_SIZES_AFTER = 0x8
export const FLAG_UTF8 = 0x800

export interface EntryHeader {
  name: Uint8Array
  flags: number
  method: number
  /** DOS time in the low half, date in the high half. */
  modified: number
  crc: number
  packedSize: number
  size: number
}

export const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

export function localHeader(entry: EntryHeader): Uint8Array {
  const out = new Uint8Array(LOCAL_BYTES + entry.name.length)
  const view = viewOf(out)
  view.setUint32(0, LOCAL_SIG, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, entry.flags, true)
  view.setUint16(8, entry.method, true)
  view.setUint32(10, entry.modified, true)
  view.setUint32(14, entry.crc, true)
  view.setUint32(18, entry.packedSize, true)
  view.setUint32(22, entry.size, true)
  view.setUint16(26, entry.name.length, true)
  out.set(entry.name, LOCAL_BYTES)
  return out
}

export function centralHeader(entry: EntryHeader, localOffset: number): Uint8Array {
  const out = new Uint8Array(CENTRAL_BYTES + entry.name.length)
  const view = viewOf(out)
  view.setUint32(0, CENTRAL_SIG, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 20, true)
  view.setUint16(8, entry.flags, true)
  view.setUint16(10, entry.method, true)
  view.setUint32(12, entry.modified, true)
  view.setUint32(16, entry.crc, true)
  view.setUint32(20, entry.packedSize, true)
  view.setUint32(24, entry.size, true)
  view.setUint16(28, entry.name.length, true)
  view.setUint32(42, localOffset, true)
  out.set(entry.name, CENTRAL_BYTES)
  return out
}

export function endRecord(count: number, centralSize: number, centralOffset: number): Uint8Array {
  const out = new Uint8Array(END_BYTES)
  const view = viewOf(out)
  view.setUint32(0, END_SIG, true)
  view.setUint16(8, count, true)
  view.setUint16(10, count, true)
  view.setUint32(12, centralSize, true)
  view.setUint32(16, centralOffset, true)
  return out
}

export function dosTime(date: Date): number {
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  return ((day << 16) | time) >>> 0
}
