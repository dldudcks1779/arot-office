/** /F bits ReadOnly, Locked and LockedContents */
const LOCKED_FLAGS = 64 | 128 | 512

/**
 * Whoever made the annotation locked it (/F): no editor and no tool of this app changes,
 * moves or deletes it. Permanent redaction, deleting its page and saving a copy without
 * annotations still take it.
 */
export const isLockedAnnot = (flags: number | null | undefined): boolean =>
  ((flags ?? 0) & LOCKED_FLAGS) !== 0
