import { extname } from 'node:path'
import type { DocumentTabKind } from '../shared/tabs-api'
import { imageEditorOn } from './image-editor-on'
import { voiceNotesOn } from './voice-notes-on'

// shared by the open route, the open-dialog filter and the rename gate so they cannot drift
const DOCX_RE = /\.docx$/i
// OpenDocument text opens in the Word tab too (apps/docs docFormatOfPath picks the format)
const ODT_RE = /\.odt$/i
// .ods opens as a converted .xlsx copy in the spreadsheet tab (decision 0119);
// ODS_RE lets the rename gate tell the ODF package from the other sheet forms
const ODS_RE = /\.ods$/i
const XLSX_RE = /\.(xlsx|xlsm|xls|csv|tsv|ods)$/i
const PPTX_RE = /\.pptx$/i
const PDF_RE = /\.pdf$/i
const HTML_RE = /\.html?$/i
// XMind maps and formats imported as a new map
const MINDMAP_RE = /\.(xmind|mm|twd)$/i
const HWP_RE = /\.hwpx?$/i
const EPUB_RE = /\.epub$/i
// draw.io diagrams, and a Visio drawing imported as a new diagram. A draw.io
// picture is known by its double extension: a plain .svg / .png is no document.
const DIAGRAM_RE = /\.(drawio|dio|vsdx|drawio\.svg|drawio\.png)$/i
const DIAGRAM_PICTURE_RE = /\.drawio\.(svg|png)$/i
// Whiteboards and Excalidraw imports (GUI import-only, never overwritten).
const WHITEBOARD_RE = /\.(whiteboard|excalidraw|excalidraw\.png|excalidraw\.svg)$/i
const EXCALIDRAW_PICTURE_RE = /\.excalidraw\.(svg|png)$/i
// Plain pictures. Tested after the diagram and whiteboard pictures, which end in .png too.
const IMAGE_RE = /\.(png|jpe?g|jfif|webp|gif|bmp)$/i

const VOICE_RE = /\.voicenote$/i

const TEXT_RE = /\.(md|markdown|txt|json)$/i
const SUBTITLES_RE = /\.srt$/i

export {
  DOCX_RE,
  ODT_RE,
  ODS_RE,
  XLSX_RE,
  PPTX_RE,
  PDF_RE,
  HTML_RE,
  MINDMAP_RE,
  HWP_RE,
  EPUB_RE,
  DIAGRAM_RE,
  WHITEBOARD_RE,
  IMAGE_RE,
  VOICE_RE,
  TEXT_RE,
}

/** What the text editor opens. Subtitles are plain text that only voice notes make. */
export const isTextFile = (path: string): boolean =>
  TEXT_RE.test(path) || (SUBTITLES_RE.test(path) && voiceNotesOn())

/**
 * A file's extension as the app names its format, lower-case without the dot:
 * `drawio.svg` / `drawio.png` / `excalidraw.svg` / `excalidraw.png` for
 * double-extension drawings, else the last extension (`docx`), or ''.
 */
export function documentExtension(name: string): string {
  const picture = DIAGRAM_PICTURE_RE.exec(name)
  if (picture) return `drawio.${picture[1].toLowerCase()}`
  const excal = EXCALIDRAW_PICTURE_RE.exec(name)
  if (excal) return `excalidraw.${excal[1].toLowerCase()}`
  return extname(name).slice(1).toLowerCase()
}

export function appForPath(path: string): DocumentTabKind | undefined {
  if (DOCX_RE.test(path) || ODT_RE.test(path)) return 'docs'
  if (XLSX_RE.test(path)) return 'sheets'
  if (PPTX_RE.test(path)) return 'slides'
  if (PDF_RE.test(path)) return 'pdf'
  if (isTextFile(path)) return 'markdown'
  if (HTML_RE.test(path)) return 'html'
  if (MINDMAP_RE.test(path)) return 'mindmap'
  if (HWP_RE.test(path)) return 'hwp'
  if (EPUB_RE.test(path)) return 'epub'
  if (DIAGRAM_RE.test(path)) return 'diagram'
  if (WHITEBOARD_RE.test(path)) return 'whiteboard'
  if (IMAGE_RE.test(path) && imageEditorOn()) return 'image'
  if (VOICE_RE.test(path) && voiceNotesOn()) return 'voice'
  return undefined
}

/** A legal name in an extension no app routes to would turn an openable file into an unopenable one. */
export function renameStaysInApp(from: string, newName: string): boolean {
  const current = appForPath(from)
  if (!current) return true
  // .docx and .odt share the Word tab but not the bytes: renaming one into the
  // other leaves a file the Word editor reads as corrupt
  if (current === 'docs' && ODT_RE.test(from) !== ODT_RE.test(newName)) return false
  // .ods is its own container (an ODF package, opened as a converted .xlsx
  // copy), so renaming it into or out of any other sheet form breaks the file
  if (current === 'sheets' && ODS_RE.test(from) !== ODS_RE.test(newName)) return false
  // each diagram / map / whiteboard / picture form keeps its own bytes: renaming one into
  // another leaves a file that no longer opens, or a picture other programs refuse
  if (
    ['diagram', 'mindmap', 'whiteboard', 'image'].includes(current) &&
    documentExtension(from) !== documentExtension(newName)
  ) {
    return false
  }
  return appForPath(newName) === current
}
