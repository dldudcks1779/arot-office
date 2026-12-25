import { parseDocx } from '@genoffice/docx-engine'
import { assertZipInflatesWithinLimits } from '@genoffice/zip-gate'
import type { DocxParsed } from '../contract'
import { DOCX_READ_MAX_BYTES } from './limits'

const LIMITS = {
  maxParts: 2048,
  maxPartBytes: DOCX_READ_MAX_BYTES,
  maxTotalBytes: 128 * 1024 * 1024,
}

export type DocxReadFailure = 'docxReadDamaged' | 'docxReadTooLarge' | 'docxReadUnavailable'

export class DocxReadError extends Error {
  constructor(readonly key: DocxReadFailure) {
    super(key)
  }
}

export async function parseDocxForRead(bytes: Uint8Array): Promise<DocxParsed> {
  if (bytes.byteLength > DOCX_READ_MAX_BYTES) throw new DocxReadError('docxReadTooLarge')
  try {
    new DecompressionStream('deflate-raw')
  } catch {
    throw new DocxReadError('docxReadUnavailable')
  }
  try {
    await assertZipInflatesWithinLimits(bytes, LIMITS)
  } catch (error) {
    const reason = String(error)
    throw new DocxReadError(
      /(?:exceeds the \d+ limit|uncompressed bytes \(limit \d+\))$/.test(reason)
        ? 'docxReadTooLarge'
        : 'docxReadDamaged',
    )
  }
  try {
    return await parseDocx(bytes, { expandAltChunks: false })
  } catch {
    throw new DocxReadError('docxReadDamaged')
  }
}
