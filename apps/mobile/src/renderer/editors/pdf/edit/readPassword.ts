// The password a read of the document's own file needs (the saved annotations, the page margins).
// An encrypted file is always read with a password: the one that opened it, or the empty user
// password of a file locked by an owner password alone (no password asked when it opened). No
// password at all tells the reader the file is plain, and an encrypted file then reads as empty.
import type { PdfOpenedDocument } from '../view'

export function documentReadPassword(
  model: Pick<PdfOpenedDocument, 'encrypted' | 'password'>,
): string | undefined {
  return model.encrypted ? (model.password ?? '') : undefined
}
