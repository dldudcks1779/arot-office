// Arot Office. A conversion or a loss-warning copy must never replace another document.
import { randomUUID } from 'node:crypto'
import { open, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { copyFileExclusive } from '@genoffice/electron-utils/copy-file'

export async function writeNewFile(path: string, data: Uint8Array): Promise<void> {
  const temporary = join(dirname(path), `.${randomUUID()}.tmp`)
  const handle = await open(temporary, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await copyFileExclusive(temporary, path)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

/** Create the next free backup without replacing any earlier session's copy. */
export async function keepBackup(
  path: string,
  write: (destination: string) => Promise<void>,
): Promise<string> {
  for (let index = 0; index <= 10000; index++) {
    const candidate = index === 0 ? path : path.replace(/\.bak$/i, `.${index}.bak`)
    try {
      await write(candidate)
      return candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
    }
  }
  throw new Error('백업 파일을 저장할 새 위치를 선택해 주세요.')
}
