/**
 * The font the PDF tools write form field values with when a file leaves them to its reader to
 * draw (Korean values, as the editor saves them): the PDF editor's own fallback, an installed
 * face that covers the text.
 */
import type { FieldTextFont } from '@genoffice/pdf-ops'
import { pdfLibFontkitFrom } from '@genoffice/pdf-ops/fontkit'
import { fallbackFontFor } from '../../../../pdf/src/main/text-edit'

export const installedFieldFont: FieldTextFont = async (doc, text) => {
  // a face for the rest when one sign (an emoji) is in none
  const bytes = fallbackFontFor(text) ?? fallbackFontFor('가') ?? fallbackFontFor('A')
  if (!bytes) throw new Error('no installed font can write the form values')
  const { create } = await import('fontkit')
  doc.registerFontkit(
    pdfLibFontkitFrom(create) as unknown as Parameters<typeof doc.registerFontkit>[0],
  )
  return doc.embedFont(bytes, { subset: true })
}
