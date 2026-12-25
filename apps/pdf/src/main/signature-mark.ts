/**
 * Signature mark (spec S13 "signature mark"): a hand-drawn signature saved as an
 * Ink annotation carries /GenOfficeSignature true, so the eraser and the lasso
 * can tell it from pen writing and leave it alone. Image (Stamp) signatures are
 * not marked; those tools never touch stamps.
 *
 * The one permitted change to an existing save result: checked by structure
 * (the object graph minus this key equals the one before), not by bytes.
 */
import { PDFBool, PDFName, type PDFDict } from 'pdf-lib'
import { GENOFFICE_INK_KEYS } from '../shared/ipc'

const SIGNATURE = PDFName.of(GENOFFICE_INK_KEYS.signature)

/** Mark an Ink annotation dictionary as a hand-drawn signature */
export function markSignature(annot: PDFDict): void {
  annot.set(SIGNATURE, PDFBool.True)
}

/** True when the annotation carries /GenOfficeSignature true (and nothing else counts) */
export function hasSignatureMark(annot: PDFDict): boolean {
  const value = annot.lookup(SIGNATURE)
  return value instanceof PDFBool && value.asBoolean()
}
