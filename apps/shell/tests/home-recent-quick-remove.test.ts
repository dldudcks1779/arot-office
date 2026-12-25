import { describe, expect, it } from 'vitest'
import {
  canQuickRemoveRecentRow,
  isRecentRowRemoveKey,
  nextRecentFocusIndex,
} from '../src/renderer/src/recent-list-actions'

describe('Home recent list quick-remove helpers', () => {
  it('enables quick-remove only on the global Recent list without selection or active rename', () => {
    expect(
      canQuickRemoveRecentRow({
        context: 'global',
        view: 'recent',
        selectedCount: 0,
        isRenaming: false,
      }),
    ).toBe(true)
    expect(
      canQuickRemoveRecentRow({
        context: 'global',
        view: 'starred',
        selectedCount: 0,
        isRenaming: false,
      }),
    ).toBe(false)
    expect(
      canQuickRemoveRecentRow({
        context: 'folder',
        view: 'recent',
        selectedCount: 0,
        isRenaming: false,
      }),
    ).toBe(false)
    expect(
      canQuickRemoveRecentRow({
        context: 'global',
        view: 'recent',
        selectedCount: 2,
        isRenaming: false,
      }),
    ).toBe(false)
    expect(
      canQuickRemoveRecentRow({
        context: 'global',
        view: 'recent',
        selectedCount: 0,
        isRenaming: true,
      }),
    ).toBe(false)
  })

  it('recognizes unmodified Delete and Backspace outside IME composition', () => {
    const plain = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }
    expect(isRecentRowRemoveKey({ ...plain, key: 'Delete' })).toBe(true)
    expect(isRecentRowRemoveKey({ ...plain, key: 'Backspace' })).toBe(true)
    expect(isRecentRowRemoveKey({ ...plain, key: 'Enter' })).toBe(false)
    expect(isRecentRowRemoveKey({ ...plain, key: 'Delete', isComposing: true })).toBe(false)
    expect(isRecentRowRemoveKey({ ...plain, key: 'Delete', ctrlKey: true })).toBe(false)
    expect(isRecentRowRemoveKey({ ...plain, key: 'Backspace', metaKey: true })).toBe(false)
    expect(isRecentRowRemoveKey({ ...plain, key: 'Delete', shiftKey: true })).toBe(false)
  })

  it('computes the next focus index after removing a row', () => {
    expect(nextRecentFocusIndex(4, 0)).toBe(0)
    expect(nextRecentFocusIndex(4, 2)).toBe(2)
    expect(nextRecentFocusIndex(4, 3)).toBe(2)
    expect(nextRecentFocusIndex(1, 0)).toBe(-1)
    expect(nextRecentFocusIndex(0, 0)).toBe(-1)
    expect(nextRecentFocusIndex(3, -1)).toBe(-1)
    expect(nextRecentFocusIndex(3, 3)).toBe(-1)
  })
})
