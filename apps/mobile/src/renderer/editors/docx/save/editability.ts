import { assertZipInflatesWithinLimits, parseDocx } from '@genoffice/docx-engine'
import JSZip from 'jszip'
import type { DocxEditBlock, DocxParsed } from '../contract'

const MiB = 1024 * 1024
export const DOCX_EDIT_MAX_BYTES = 32 * MiB
const MOBILE_ZIP_LIMITS = { maxParts: 10_000, maxPartBytes: 32 * MiB, maxTotalBytes: 128 * MiB }
const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

export class DocxEditError extends Error {
  constructor(
    readonly reason: DocxEditBlock,
    cause?: unknown,
  ) {
    super(`Word editing refused: ${reason}`, { cause })
    this.name = 'DocxEditError'
  }
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a === b || (a.length === b.length && a.every((byte, i) => byte === b[i]))
}

export function parseXml(text: string): XMLDocument {
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  if (xml.getElementsByTagNameNS('*', 'parsererror').length) throw new Error('Invalid Word XML')
  return xml
}

export async function checkZip(bytes: Uint8Array): Promise<void> {
  if (CFB_MAGIC.every((byte, i) => bytes[i] === byte)) throw new DocxEditError('encrypted')
  if (bytes.length > DOCX_EDIT_MAX_BYTES) throw new DocxEditError('tooLarge')
  try {
    await assertZipInflatesWithinLimits(bytes, MOBILE_ZIP_LIMITS)
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const reason = message.includes('encrypted entries')
      ? 'encrypted'
      : /zip rejected:.*(?:exceeds|uncompressed bytes .*limit)/.test(message)
        ? 'tooLarge'
        : 'unsupported'
    throw new DocxEditError(reason, error)
  }
}

export async function requireEditable(
  bytes: Uint8Array,
  supplied?: DocxParsed,
): Promise<DocxParsed> {
  await checkZip(bytes)
  try {
    const zip = await JSZip.loadAsync(bytes)
    const types = await zip.file('[Content_Types].xml')?.async('string')
    if (
      !types ||
      /macroEnabled|digital-signature/i.test(types) ||
      Object.keys(zip.files).some((name) => /^_xmlsignatures\//i.test(name))
    ) {
      throw new DocxEditError('unsupported')
    }

    const parsed =
      supplied && sameBytes(supplied.internal.originalBytes, bytes)
        ? supplied
        : await parseDocx(bytes, { expandAltChunks: false })
    if (parsed.protection?.enforced || parsed.writeProtection?.hash) {
      throw new DocxEditError('protected')
    }
    if (parsed.trackRevisions) throw new DocxEditError('trackedChanges')

    const xml = parseXml(parsed.internal.documentXml)
    if (
      xml.documentElement.namespaceURI !== W_NS ||
      xml.documentElement.localName !== 'document' ||
      xml.getElementsByTagNameNS(W_NS, 'body').length !== 1 ||
      xml.getElementsByTagNameNS(W_NS, 'altChunk').length ||
      xml.getElementsByTagNameNS(W_NS, 'subDoc').length ||
      parsed.extras.lazyMediaHashes.length
    ) {
      throw new DocxEditError('unsupported')
    }
    return parsed
  } catch (error) {
    if (error instanceof DocxEditError) throw error
    throw new DocxEditError('unsupported', error)
  }
}
