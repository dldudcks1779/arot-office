import type { DocxSaveApi, DocxSaveInput } from '../contract'
import { DocxEditError, requireEditable, sameBytes } from './editability'
import { editorDocument, serializeDocx, type MobileDocxSaveInput } from './pc-save'
import { verifyDocx } from './verify'

export { DOCX_EDIT_MAX_BYTES } from './editability'
export type { MobileDocxSaveInput } from './pc-save'

export const docxSave: DocxSaveApi = {
  async checkEditable(bytes, parsed) {
    try {
      await requireEditable(bytes, parsed)
      return { editable: true }
    } catch (error) {
      return {
        editable: false,
        reason: error instanceof DocxEditError ? error.reason : 'unsupported',
      }
    }
  },

  async buildBytes(input, originalBytes) {
    const doc = editorDocument(input)
    const snapshot = (input as Partial<MobileDocxSaveInput>).parsed
    const parsed = await requireEditable(originalBytes, snapshot)
    if (!snapshot || !sameBytes(snapshot.internal.originalBytes, originalBytes)) {
      throw new Error('The Word editor state does not belong to the original file')
    }
    return serializeDocx(parsed, doc, (input as Partial<MobileDocxSaveInput>).numbering)
  },

  verify: verifyDocx,
}

/** Recovery uses the same self-contained Word file and validation as an explicit save. */
export async function buildDocxRecoveryBytes(
  input: DocxSaveInput,
  originalBytes: Uint8Array,
): Promise<Uint8Array> {
  const saved = await docxSave.buildBytes(input, originalBytes)
  await docxSave.verify(saved, input)
  return saved
}
