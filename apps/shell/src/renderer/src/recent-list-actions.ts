/**
 * Pure helpers for one-click and keyboard removal from the Home recent-files
 * list. Removing drops only the history entry; files on disk stay untouched.
 */

export interface QuickRemoveRowState {
  context: 'global' | 'folder'
  view: 'recent' | 'starred'
  selectedCount: number
  isRenaming: boolean
}

/** Quick-remove lives on Home's Recent list when no multi-select batch is active. */
export function canQuickRemoveRecentRow(state: QuickRemoveRowState): boolean {
  return (
    state.context === 'global' &&
    state.view === 'recent' &&
    state.selectedCount === 0 &&
    !state.isRenaming
  )
}

/** Delete or Backspace (no modifiers, not composing) removes a focused recent row from the list. */
export function isRecentRowRemoveKey(event: {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
}): boolean {
  if (event.isComposing) return false
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
  return event.key === 'Delete' || event.key === 'Backspace'
}

/** Index to focus in the post-removal list, or -1 when the last item was removed. */
export function nextRecentFocusIndex(totalBefore: number, removedIndex: number): number {
  if (totalBefore <= 1 || removedIndex < 0 || removedIndex >= totalBefore) return -1
  return Math.min(removedIndex, totalBefore - 2)
}
