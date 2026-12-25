import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react'
import { CoveredBackLayers } from './backStack'

const EditorCoveredContext = createContext(false)

/** The settings are open over this editor. */
export function useEditorCovered(): boolean {
  return useContext(EditorCoveredContext)
}

/**
 * Whether a key pressed now is for this editor (for key listeners of the whole window): not while
 * the settings or a modal is open over it. `own` is the editor's own modal, if it is one.
 */
export function useEditorKeys(own?: RefObject<Element | null>): () => boolean {
  const coveredRef = useRef(false)
  coveredRef.current = useEditorCovered()
  return useCallback(() => {
    if (coveredRef.current) return false
    const modals = document.querySelectorAll('[aria-modal="true"]')
    return Array.from(modals).every((modal) => modal === own?.current)
  }, [own])
}

/**
 * Holds the open document's editor. While the settings are open over it, it stays as it is with
 * everything not saved yet, but out of sight and out of reach.
 */
export function EditorLayer({
  covered,
  children,
}: {
  readonly covered: boolean
  readonly children: ReactNode
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const focused = document.activeElement
    // not left to inert: the keyboard goes at once
    if (covered && focused instanceof HTMLElement && ref.current?.contains(focused)) focused.blur()
  }, [covered])
  return (
    <div
      ref={ref}
      className="mobile-editor-layer"
      data-covered={covered ? 'true' : undefined}
      inert={covered || undefined}
      aria-hidden={covered || undefined}
    >
      <EditorCoveredContext.Provider value={covered}>
        <CoveredBackLayers covered={covered}>{children}</CoveredBackLayers>
      </EditorCoveredContext.Provider>
    </div>
  )
}
