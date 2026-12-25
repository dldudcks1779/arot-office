// Arot Office: local document safeguards for Word, Excel and PowerPoint.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { lstat, open, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { atomicWriteVia, withDocumentWriteLock } from './atomic-write'
import { copyFileExclusive } from './copy-file'
import { fileHasCfbHeader } from './office-encryption'

// Save and Save As always keep the editable document in its current family.
// Explicit exports (PDF, CSV, images, etc.) have their own commands.
export function officeTarget(path: string, ext: 'docx' | 'xlsx' | 'pptx' | 'hwpx'): string {
  const old = ext.slice(0, -1)
  const suffix = new RegExp('\\.' + old + '(?:\\.' + ext + ')?$', 'i')
  if (suffix.test(path)) return path.replace(suffix, '.' + ext)
  if (extname(path).toLowerCase() === '.' + ext) return path
  return path + '.' + ext
}

/** A suggested name only. The save dialog still authorizes the final path. */
export function availableOfficePath(path: string): string {
  const ext = extname(path)
  const stem = path.slice(0, path.length - ext.length)
  for (let i = 0; i < 10000; i++) {
    const candidate = i ? stem + ' (' + i + ')' + ext : path
    if (!existsSync(candidate)) return candidate
  }
  throw new Error('사용할 수 있는 파일 이름을 찾지 못했습니다. 다른 이름으로 저장해 주세요.')
}

/** A dialog cannot have confirmed a collision on a name we changed after it closed. */
export async function confirmOfficeExtension(
  picked: string,
  final: string,
  ask: (options: {
    type: 'warning'
    message: string
    detail: string
    buttons: string[]
    defaultId: number
    cancelId: number
    noLink: boolean
  }) => Promise<{ response: number }>,
): Promise<boolean> {
  if (picked === final || !existsSync(final)) return true
  const answer = await ask({
    type: 'warning',
    message: '같은 이름의 파일이 있습니다. 기존 파일을 바꿀까요?',
    detail: final,
    buttons: ['덮어쓰기', '취소'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  })
  return answer.response === 0
}

async function signature(path: string): Promise<string | null> {
  try {
    const s = await lstat(path, { bigint: true })
    if (!s.isFile()) throw new Error('일반 파일만 바꿀 수 있습니다.')
    return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function digest(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

// Once per open document. A different file arriving at the same path is a new original.
const saved = new WeakMap<object, { path: string; signature: string }>()

async function backUp(path: string): Promise<void> {
  const expected = await digest(path)
  for (let i = 0; i < 10000; i++) {
    const backup = path + (i ? '.' + i : '') + '.bak'
    try {
      await copyFileExclusive(path, backup)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    if ((await digest(backup)) !== expected) throw new Error('백업 파일이 원본과 다릅니다.')
    return
  }
  throw new Error('사용할 수 있는 백업 이름을 찾지 못했습니다.')
}

interface OfficeWriteOptions {
  encrypted?: boolean
  beforeReplace?: () => Promise<void>
  /** Streamed slides are ZIP archives. Other writers verify their prepared bytes. */
  slides?: boolean
  source?: string
}

async function checkDeck(path: string): Promise<void> {
  const file = await open(path, 'r')
  try {
    const size = (await file.stat()).size
    const tail = Buffer.alloc(Math.min(size, 65557))
    const read = await file.read(tail, 0, tail.length, size - tail.length)
    for (let i = read.bytesRead - 22; i >= 0; i--) {
      if (
        tail.readUInt32LE(i) === 0x06054b50 &&
        i + 22 + tail.readUInt16LE(i + 20) === tail.length &&
        tail.readUInt16LE(i + 10) > 0 &&
        tail.readUInt32LE(i + 12) + tail.readUInt32LE(i + 16) === size - tail.length + i
      )
        return
    }
    throw new Error('프레젠테이션 파일이 완성되지 않았습니다.')
  } finally {
    await file.close()
  }
}

/** The caller holds the document lock, including for the password-change callback. */
export async function writeOfficeFile(
  owner: object,
  path: string,
  output: Buffer | ((temp: string) => Promise<void>),
  options: OfficeWriteOptions = {},
): Promise<void> {
  try {
    const original = await signature(path)
    if (original && options.encrypted && !(await fileHasCfbHeader(path))) {
      throw new Error('암호를 설정할 때는 암호 없는 원본을 보존하기 위해 새 파일이 필요합니다.')
    }
    const previous = saved.get(owner)
    await atomicWriteVia(
      path,
      async (temp) => {
        if (typeof output === 'function') await output(temp)
        else await writeFile(temp, output, { mode: 0o600, flag: 'wx' })
        if (options.slides) await checkDeck(temp)
        const expected = Buffer.isBuffer(output)
          ? createHash('sha256').update(output).digest('hex')
          : options.source
            ? await digest(options.source)
            : undefined
        if (expected && (await digest(temp)) !== expected) {
          throw new Error('저장할 파일이 준비한 내용과 다릅니다.')
        }
      },
      {
        requireRename: true,
        beforeReplace: async () => {
          if (original && (previous?.path !== path || previous.signature !== original)) {
            await backUp(path)
          }
          if ((await signature(path)) !== original)
            throw new Error('저장 중 원본이 변경되었습니다.')
          await options.beforeReplace?.()
        },
      },
    )
    const current = await signature(path).catch(() => null)
    if (current) saved.set(owner, { path, signature: current })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message + '\n원본은 그대로 두었습니다. 다른 이름으로 저장해 주세요.', {
      cause: error,
    })
  }
}

export function writeWordFile(owner: object, path: string, bytes: Buffer, encrypted: boolean) {
  return withDocumentWriteLock(path, () => writeOfficeFile(owner, path, bytes, { encrypted }))
}
