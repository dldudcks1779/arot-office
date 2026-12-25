// Which annotation author names the screen shows. The PC save writes 'GenOffice' as
// /T when no name was given (apps/pdf/src/main/save-pdf.ts `DEFAULT_ANNOT_AUTHOR`, not
// exported there); that is the program's internal name, not a person, so it is never
// shown as an author. Tests pin the copy below to the PC value.

/** The PC default annotation author (mirror of save-pdf.ts `DEFAULT_ANNOT_AUTHOR`). */
export const PC_DEFAULT_ANNOT_AUTHOR = 'GenOffice'

/** The author to show, or null when there is none worth showing. */
export function shownAuthor(name: string | null | undefined): string | null {
  const trimmed = name?.trim() ?? ''
  if (!trimmed || trimmed === PC_DEFAULT_ANNOT_AUTHOR) return null
  return trimmed
}
