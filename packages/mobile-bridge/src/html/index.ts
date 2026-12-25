/**
 * Owned by mobile v1 track T4 (html/markdown).
 *
 * Holds the HTML editor Tauri command wrappers, built on
 * `invokeMobileCommand` from `../transport` with `client.transport`, so the track does not
 * widen `MobileClient`, and the text envelope (BOM, line ends) the HTML and Markdown
 * editors share, with the per-session record of it, and the HTML document's read, save, save as,
 * share and recovery copy. The root `src/index.ts` does not re-export this module.
 */
export {
  WEB_EXPORT_MIME,
  saveNewFile,
  type SaveNewFileParams,
  type SaveNewFileResult,
  type WebExportMime,
} from './save-new-file'
export {
  IDENTITY_TEXT_ENVELOPE,
  decodeUtf32,
  detectTextEncodingHeader,
  parseTextEnvelope,
  serializeTextEnvelope,
  type ParsedTextEnvelope,
  type TextEnvelope,
} from './text-envelope'
export {
  DEFAULT_INLINE_TEXT_MAX_BYTES,
  DEFAULT_LINE_SNAP_MAX_BYTES,
  DEFAULT_TEXT_CHUNK_BYTES,
  chunkCountFor,
  createTextChunkSource,
  detectTextChunkHeader,
  type MobileTextChunkSource,
  type TextChunkHeader,
} from './text-chunks'
export { createTextSessionStore, type OpenedText, type TextSessionStore } from './text-sessions'
export {
  base64ToBytes,
  createMobileHtmlApi,
  type MobileHtmlApi,
  type MobileHtmlOpenedText,
} from './html-document'
