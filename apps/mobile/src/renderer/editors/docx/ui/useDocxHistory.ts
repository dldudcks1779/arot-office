import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorQuickActionItem } from '../../../shell/EditorShell'
import type { DocxEditorHandle, DocxSelectionState } from '../contract'
import { createDocxCompositionGuard } from './compositionGuard'

/**
 * Undo and redo of the Word editor as app-bar actions, like every other editor's
 * (apps/mobile/DESIGN.md: one editor top bar). A press waits for a Hangul composition to end,
 * as the toolbar's buttons do, so the syllable being typed is never split.
 */
export function useDocxHistory(
  handle: DocxEditorHandle | null,
  labels: { readonly undo: string; readonly redo: string },
): EditorQuickActionItem[] {
  const [state, setState] = useState(() => ({ canUndo: false, canRedo: false }))
  const guard = useRef<ReturnType<typeof createDocxCompositionGuard> | null>(null)

  useEffect(() => {
    if (!handle) return
    const composition = createDocxCompositionGuard(document)
    guard.current = composition
    const update = (next: DocxSelectionState) =>
      setState((old) =>
        old.canUndo === next.canUndo && old.canRedo === next.canRedo
          ? old
          : { canUndo: next.canUndo, canRedo: next.canRedo },
      )
    const unsubscribe = handle.onSelectionChange(update)
    update(handle.getSelectionState())
    return () => {
      unsubscribe()
      composition.dispose()
      guard.current = null
    }
  }, [handle])

  return useMemo(() => {
    if (!handle) return []
    const run = (action: () => void, allowed: (s: DocxSelectionState) => boolean) => {
      const go = () => {
        if (allowed(handle.getSelectionState())) action()
      }
      if (guard.current) guard.current.run(go)
      else go()
    }
    return [
      {
        id: 'undo',
        label: labels.undo,
        disabled: !state.canUndo,
        onPress: () =>
          run(
            () => handle.commands.undo(),
            (s) => s.canUndo,
          ),
      },
      {
        id: 'redo',
        label: labels.redo,
        disabled: !state.canRedo,
        onPress: () =>
          run(
            () => handle.commands.redo(),
            (s) => s.canRedo,
          ),
      },
    ]
  }, [handle, labels.undo, labels.redo, state])
}
