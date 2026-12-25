import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { imageEditorOn, isPlainPicture } from './image-editor-on'
import { isVoiceNote, voiceNotesOn } from './voice-notes-on'

/** Every extension the suite opens; also the contract the packaged file
 *  associations must advertise (tests/file-associations.test.ts), so a file
 *  the app accepts is one the OS can send it. */
export const LAUNCHABLE_EXTS = [
  'docx',
  'odt',
  'xlsx',
  'xlsm',
  'xls',
  'csv',
  'tsv',
  'ods',
  'pptx',
  'pdf',
  'md',
  'markdown',
  'txt',
  'json',
  'html',
  'htm',
  'xmind',
  'hwp',
  'hwpx',
  'epub',
  'drawio',
  'dio',
  'vsdx',
  'whiteboard',
  'voicenote',
  'excalidraw',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
] as const

/**
 * draw.io and Excalidraw pictures the suite opens, known by their double
 * extension. Their last extension is a picture's, so no file association
 * claims them; they reach the app from a drop, the open dialog or a command
 * line that names them.
 */
export const LAUNCHABLE_DOUBLE_EXTS = [
  'drawio.svg',
  'drawio.png',
  'excalidraw.svg',
  'excalidraw.png',
] as const

/**
 * Formats the suite imports without registering an OS association: FreeMind,
 * Freeplane, and ThinkWise mind maps, and legacy Word or PowerPoint.
 * They reach the app the same ways as a draw.io picture.
 */
export const LAUNCHABLE_UNCLAIMED_EXTS = ['mm', 'twd', 'doc', 'dot', 'ppt'] as const

const SUPPORTED_LAUNCH_RE = new RegExp(
  `\\.(${[
    ...LAUNCHABLE_EXTS,
    ...LAUNCHABLE_UNCLAIMED_EXTS,
    ...LAUNCHABLE_DOUBLE_EXTS.map((ext) => ext.replace('.', '\\.')),
  ].join('|')})$`,
  'i',
)
const UNSUPPORTED_LAUNCH_RE = /\.(rtf|pps|odp|xlsb|pages|key|numbers)$/i

interface LaunchPayload {
  launchPaths?: unknown
  launchPath?: unknown
}

function payloadLaunchPaths(additionalData: unknown): string[] {
  if (!additionalData || typeof additionalData !== 'object') return []
  const data = additionalData as LaunchPayload
  const paths = Array.isArray(data.launchPaths)
    ? data.launchPaths.filter((path): path is string => typeof path === 'string' && path.length > 0)
    : []
  if (typeof data.launchPath === 'string' && data.launchPath.length > 0) paths.push(data.launchPath)
  return paths
}

/** A desktop entry with %U hands files over as file:// URLs instead of paths. */
function launchArgPath(arg: string): string {
  if (!/^file:\/\//i.test(arg)) return arg
  try {
    return fileURLToPath(arg)
  } catch {
    return arg
  }
}

/** A picture or a voice note named on the command line is no document while its editor is not offered. */
function launchable(path: string): boolean {
  return (
    SUPPORTED_LAUNCH_RE.test(path) &&
    (imageEditorOn() || !isPlainPicture(path)) &&
    (voiceNotesOn() || !isVoiceNote(path))
  )
}

export function collectLaunchPaths(
  argv: readonly string[],
  additionalData?: unknown,
  exists: (path: string) => boolean = existsSync,
): string[] {
  const args = argv.map(launchArgPath)
  const supported = args.filter((path) => launchable(path) && exists(path))
  const payload = payloadLaunchPaths(additionalData)
  const fallback =
    supported.length === 0 && payload.length === 0
      ? args.find((path) => UNSUPPORTED_LAUNCH_RE.test(path) && exists(path))
      : undefined
  return [...new Set([...supported, ...payload, ...(fallback ? [fallback] : [])])]
}
