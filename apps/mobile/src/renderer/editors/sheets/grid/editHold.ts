/**
 * While a save runs, the workbook is not edited. The desktop's save takes the edits, writes the file
 * and opens it in place of the edited workbook; of what was edited in between it carries over only
 * cells (save-actions.ts `reopenCarryingLateEdits`), so rows, merges, filters and the rest would be
 * gone, from the screen and from the next save.
 */
export interface EditHold {
  held(): boolean
  /** Edits of several steps (an AI tool): after a save under way, and not cut by the next one. */
  run<T>(edits: () => Promise<T>): Promise<T>
  /**
   * Holds the edits, once the cell being typed in is committed. Returns what lets them go; null when
   * that cell could not be committed (it is still being typed in, and nothing may be saved over it).
   */
  hold(): Promise<(() => void) | null>
}

export function createEditHold(
  commitOpenCell: () => Promise<boolean>,
  /** Edits wait for this too (a data-validation rule's answer, validationStop.ts). */
  idle: () => Promise<unknown> = async () => undefined,
): EditHold {
  let held: Promise<void> | null = null
  const running = new Set<Promise<unknown>>()
  return {
    held: () => held !== null,
    async run(edits) {
      do {
        while (held) await held
        await idle()
      } while (held)
      const work = edits()
      running.add(work)
      try {
        return await work
      } finally {
        running.delete(work)
      }
    },
    async hold() {
      do {
        while (held) await held
        while (running.size > 0) await Promise.allSettled([...running])
        if (!(await commitOpenCell().catch(() => false))) return null
      } while (held || running.size > 0)
      let letGo = () => {}
      held = new Promise<void>((resolve) => {
        letGo = resolve
      })
      return () => {
        held = null
        letGo()
      }
    },
  }
}
