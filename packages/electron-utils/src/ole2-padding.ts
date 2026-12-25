const SECTOR = 512
const HEADER_FAT_SLOTS = 109
const END_OF_CHAIN = 0xfffffffe
const FREE = 0xffffffff
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])

/**
 * Copies an OLE2 container and rewrites unused FAT/MiniFAT slots from END_OF_CHAIN (0xfffffffe)
 * to FREE (0xffffffff), returning null if the bytes are not a valid OLE2 layout or nothing changed.
 * Needed because SheetJS cfb pads unused sector table slots with END_OF_CHAIN, which Hangul reads
 * but Rust's strict cfb crate rejects on open.
 */
export function normalizeOle2FreeSlots(file: Uint8Array): Uint8Array | null {
  if (file.byteLength < SECTOR) return null
  const view = Buffer.from(file.buffer, file.byteOffset, file.byteLength)
  if (!view.subarray(0, 8).equals(OLE2_MAGIC)) return null
  const sectorShift = view.readUInt16LE(30)
  const miniShift = view.readUInt16LE(32)
  if ((sectorShift !== 9 && sectorShift !== 12) || miniShift > sectorShift) return null
  const sectorSize = 1 << sectorShift
  const miniSectorSize = 1 << miniShift
  const fatPerSector = sectorSize / 4
  if (view.length < sectorSize || (view.length - sectorSize) % sectorSize !== 0) return null
  const sectors = (view.length - sectorSize) / sectorSize
  const sectorAt = (index: number): number => sectorSize + index * sectorSize

  const fatSectors: number[] = []
  for (let slot = 0; slot < HEADER_FAT_SLOTS; slot++) {
    const sector = view.readUInt32LE(76 + slot * 4)
    if (sector < sectors) fatSectors.push(sector)
  }
  let more = view.readUInt32LE(68)
  for (let guard = 0; more < sectors && guard < sectors; guard++) {
    const base = sectorAt(more)
    if (base + sectorSize > view.length) return null
    for (let slot = 0; slot < fatPerSector - 1; slot++) {
      const sector = view.readUInt32LE(base + slot * 4)
      if (sector < sectors) fatSectors.push(sector)
    }
    more = view.readUInt32LE(base + (fatPerSector - 1) * 4)
  }
  const next = (sector: number): number => {
    const table = fatSectors[Math.floor(sector / fatPerSector)]
    if (table === undefined) return END_OF_CHAIN
    const base = sectorAt(table)
    if (base + sectorSize > view.length) return END_OF_CHAIN
    return view.readUInt32LE(base + (sector % fatPerSector) * 4)
  }

  const miniSectors: number[] = []
  let mini = view.readUInt32LE(60)
  for (let guard = 0; mini < sectors && guard < sectors; guard++) {
    miniSectors.push(mini)
    mini = next(mini)
  }
  const dirFirst = view.readUInt32LE(48)
  if (dirFirst >= sectors) return null
  const dirBase = sectorAt(dirFirst)
  if (dirBase + 128 > view.length) return null
  const rootSize =
    sectorShift === 9
      ? view.readUInt32LE(dirBase + 120)
      : Number(view.readBigUInt64LE(dirBase + 120))
  const usedMini = Math.ceil(rootSize / miniSectorSize)

  const freeFrom = (
    tableSectors: number[],
    used: number,
    current: Buffer | null,
  ): Buffer | null => {
    let out = current
    tableSectors.forEach((sector, nth) => {
      const base = sectorAt(sector)
      if (base + sectorSize > view.length) return
      for (let slot = 0; slot < fatPerSector; slot++) {
        const at = base + slot * 4
        if (nth * fatPerSector + slot >= used && view.readUInt32LE(at) === END_OF_CHAIN) {
          out ??= Buffer.from(view)
          out.writeUInt32LE(FREE, at)
        }
      }
    })
    return out
  }
  let copy = freeFrom(miniSectors, usedMini, null)
  copy = freeFrom(fatSectors, sectors, copy)
  return copy ? new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength) : null
}
