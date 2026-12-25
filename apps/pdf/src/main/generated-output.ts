import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'

/**
 * Pick a safe, unused path inside the configured GenOffice save directory. The name gets
 * `extension` when it does not end with it; a result that is not a PDF must say so.
 */
export function uniqueGeneratedPdfPath(
  dir: string,
  suggestedName: string,
  pathExists: (path: string) => boolean = existsSync,
  extension = '.pdf',
): string {
  // Control characters are intentionally rejected from generated file names.
  // eslint-disable-next-line no-control-regex
  const invalidFileNameCharacters = /[/\\:*?"<>|\u0000-\u001f]/g
  let fileName = basename(String(suggestedName || 'merged.pdf').replace(/:/g, '_'))
    .replace(invalidFileNameCharacters, '_')
    .trim()
  if (!fileName || fileName === '.' || fileName === '..') fileName = 'merged.pdf'
  if (!fileName.toLowerCase().endsWith(extension.toLowerCase())) fileName += extension

  const stem = fileName.slice(0, -extension.length)
  let candidate = join(dir, fileName)
  for (let i = 2; pathExists(candidate); i++) candidate = join(dir, `${stem}-${i}${extension}`)
  return candidate
}
