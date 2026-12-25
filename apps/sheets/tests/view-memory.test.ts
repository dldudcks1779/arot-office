import { describe, expect, it } from 'vitest'
import {
  loadSheetViewMemory,
  MAX_SHEET_VIEW_ENTRIES,
  saveSheetViewMemory,
  SHEET_VIEW_MEMORY_KEY,
} from '../src/renderer/view-memory'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  }
}

const view = { sheetId: '2', row: 1203, column: 4, viewRow: 1190, viewColumn: 0 }

describe('sheet view memory', () => {
  it('reopens the unchanged file where the user left it', () => {
    const storage = memoryStorage()
    saveSheetViewMemory('C:/a.xlsx', 'hash-1', view, storage)
    expect(loadSheetViewMemory('C:/a.xlsx', 'hash-1', storage)).toEqual(view)
  })

  it('forgets the spot once the file changed elsewhere', () => {
    const storage = memoryStorage()
    saveSheetViewMemory('C:/a.xlsx', 'hash-1', view, storage)
    expect(loadSheetViewMemory('C:/a.xlsx', 'hash-2', storage)).toBeNull()
  })

  it('keeps nothing for a workbook that has no path', () => {
    const storage = memoryStorage()
    saveSheetViewMemory(undefined, 'hash-1', view, storage)
    expect(storage.data.size).toBe(0)
    expect(loadSheetViewMemory(undefined, 'hash-1', storage)).toBeNull()
  })

  it('the latest save of a file replaces the earlier one', () => {
    const storage = memoryStorage()
    saveSheetViewMemory('C:/a.xlsx', 'hash-1', view, storage, 1)
    const later = { ...view, row: 7, viewRow: 0 }
    saveSheetViewMemory('C:/a.xlsx', 'hash-2', later, storage, 2)
    expect(loadSheetViewMemory('C:/a.xlsx', 'hash-1', storage)).toBeNull()
    expect(loadSheetViewMemory('C:/a.xlsx', 'hash-2', storage)).toEqual(later)
  })

  it('drops the least recently used files past the limit', () => {
    const storage = memoryStorage()
    for (let i = 0; i <= MAX_SHEET_VIEW_ENTRIES; i += 1) {
      saveSheetViewMemory(`C:/f${i}.xlsx`, 'h', view, storage, i)
    }
    expect(loadSheetViewMemory('C:/f0.xlsx', 'h', storage)).toBeNull()
    expect(loadSheetViewMemory(`C:/f${MAX_SHEET_VIEW_ENTRIES}.xlsx`, 'h', storage)).toEqual(view)
    const stored = JSON.parse(storage.data.get(SHEET_VIEW_MEMORY_KEY) ?? '{}')
    expect(Object.keys(stored)).toHaveLength(MAX_SHEET_VIEW_ENTRIES)
  })

  it('ignores broken or foreign entries', () => {
    const storage = memoryStorage()
    storage.setItem(
      SHEET_VIEW_MEMORY_KEY,
      JSON.stringify({ 'C:/a.xlsx': { sheetId: '1', sha256: 'h', row: -1, column: 0 } }),
    )
    expect(loadSheetViewMemory('C:/a.xlsx', 'h', storage)).toBeNull()
    storage.setItem(SHEET_VIEW_MEMORY_KEY, 'not json')
    expect(loadSheetViewMemory('C:/a.xlsx', 'h', storage)).toBeNull()
    saveSheetViewMemory('C:/a.xlsx', 'h', view, storage)
    expect(loadSheetViewMemory('C:/a.xlsx', 'h', storage)).toEqual(view)
  })
})
