/**
 * Per-file "where was I" memory: the selected cell and the scroll origin the
 * user last had in a workbook, so opening the same file again lands there
 * instead of the first sheet's A1.
 *
 * Kept in the app (localStorage), never written into the file: the save is a
 * narrow patch that leaves untouched parts byte-for-byte, and a sheetView
 * rewrite would break that. The entry is tied to the file's content hash, so a
 * file changed elsewhere (Excel, another PC) opens as the file itself says.
 * One path-keyed map under one key with LRU pruning, like the PDF editor's
 * view-state. Pure module — storage is injectable for tests.
 */

export type SheetViewMemory = {
  sheetId: string
  row: number
  column: number
  /** Scroll origin (top-left cell of the viewport). */
  viewRow: number
  viewColumn: number
}

type StoredEntry = SheetViewMemory & { sha256: string; at: number }

export const SHEET_VIEW_MEMORY_KEY = 'genoffice-sheets-view-memory'
export const MAX_SHEET_VIEW_ENTRIES = 100

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function readAll(storage: StorageLike): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SHEET_VIEW_MEMORY_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

/** Entries come from disk and may be from an older build or corrupted — never trust them. */
function sanitize(entry: unknown): StoredEntry | null {
  if (!entry || typeof entry !== 'object') return null
  const e = entry as Record<string, unknown>
  if (typeof e.sheetId !== 'string' || e.sheetId.length === 0) return null
  if (typeof e.sha256 !== 'string' || e.sha256.length === 0) return null
  if (!isIndex(e.row) || !isIndex(e.column) || !isIndex(e.viewRow) || !isIndex(e.viewColumn)) {
    return null
  }
  return {
    sheetId: e.sheetId,
    row: e.row,
    column: e.column,
    viewRow: e.viewRow,
    viewColumn: e.viewColumn,
    sha256: e.sha256,
    at: typeof e.at === 'number' && Number.isFinite(e.at) ? e.at : 0,
  }
}

/** The remembered view for this file, only while the file is still the one it was taken on. */
export function loadSheetViewMemory(
  path: string | undefined,
  sha256: string,
  storage: StorageLike = localStorage,
): SheetViewMemory | null {
  if (!path) return null
  const entry = sanitize(readAll(storage)[path])
  if (!entry || entry.sha256 !== sha256) return null
  const { sheetId, row, column, viewRow, viewColumn } = entry
  return { sheetId, row, column, viewRow, viewColumn }
}

export function saveSheetViewMemory(
  path: string | undefined,
  sha256: string,
  view: SheetViewMemory,
  storage: StorageLike = localStorage,
  now: number = Date.now(),
): void {
  if (!path || !sha256) return
  const all = readAll(storage)
  const entries: [string, StoredEntry][] = []
  for (const [key, value] of Object.entries(all)) {
    if (key === path) continue
    const entry = sanitize(value)
    if (entry) entries.push([key, entry])
  }
  entries.push([path, { ...view, sha256, at: now }])
  entries.sort((a, b) => b[1].at - a[1].at)
  const kept = Object.fromEntries(entries.slice(0, MAX_SHEET_VIEW_ENTRIES))
  try {
    storage.setItem(SHEET_VIEW_MEMORY_KEY, JSON.stringify(kept))
  } catch {
    // A full or blocked storage only loses the convenience.
  }
}
