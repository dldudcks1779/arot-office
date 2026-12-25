// Pure PDF operations share a single implementation; this adapter keeps the PC's byte primitives.
import { createHash } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import type { PDFDocument } from 'pdf-lib'
import {
  auditPdfSpace as auditSpace,
  compressPdfV2Bytes as compressV2,
  deduplicateImages as deduplicate,
  recompressFlateStreams as recompress,
  type CompressV2Options,
  type ImageRecoder,
  type PdfCompressionCodecs,
} from '@genoffice/pdf-ops'

export {
  COMPRESS_LEVELS,
  COMPRESS_MODES,
  LEVEL_TARGETS,
  bgraToGrayscaleInPlace,
  compressPdfBytes,
  samplesToBgra,
  sourceOf,
  stripDocumentMetadata,
} from '@genoffice/pdf-ops'
export type {
  CompressLevel,
  CompressMode,
  CompressResult,
  CompressV2Options,
  CompressV2Result,
  ImageRecoder,
  PdfSpaceAudit,
  RecodeTarget,
  RecodedImage,
  SourceImage,
} from '@genoffice/pdf-ops'

export const desktopCompressionCodecs: PdfCompressionCodecs = {
  sha256Hex: (data) => createHash('sha256').update(data).digest('hex'),
  recompressFlate: (data) => new Uint8Array(deflateSync(inflateSync(data), { level: 9 })),
}

export function auditPdfSpace(bytes: Uint8Array) {
  return auditSpace(bytes, desktopCompressionCodecs.sha256Hex)
}

export function deduplicateImages(doc: PDFDocument) {
  return deduplicate(doc, desktopCompressionCodecs.sha256Hex)
}

export function recompressFlateStreams(doc: PDFDocument) {
  return recompress(doc, desktopCompressionCodecs.recompressFlate)
}

export function compressPdfV2Bytes(
  bytes: Uint8Array,
  options: CompressV2Options,
  recode: ImageRecoder,
  callbacks?: Parameters<typeof compressV2>[4],
) {
  return compressV2(bytes, options, recode, desktopCompressionCodecs, callbacks)
}
