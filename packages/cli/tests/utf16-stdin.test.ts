import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { buildBlankDocx } from '@genoffice/docx-engine'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { run } from './helpers'

const stdin = vi.hoisted(() => ({ fd: undefined as number | undefined }))

// Feed controlled bytes to fd 0 without reading the test runner's own stdin.
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    readSync(
      fd: number,
      buffer: Uint8Array,
      offset: number,
      length: number,
      position: number | null,
    ) {
      if (fd === 0 && stdin.fd === undefined) throw new Error('test stdin was not prepared')
      return fs.readSync(fd === 0 ? stdin.fd! : fd, buffer, offset, length, position)
    },
  }
})

const dirs: string[] = []
const utf16le = (text: string) =>
  Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
const utf16be = (text: string) =>
  Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()])

function input(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'ieumoffice-stdin-'))
  dirs.push(dir)
  const file = join(dir, 'stdin.bin')
  writeFileSync(file, bytes)
  stdin.fd = openSync(file, 'r')
  return dir
}

function env(dir: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GENOFFICE_HOME: dir,
    GENOFFICE_USER_DATA: dir,
    GENOFFICE_AI_SETTINGS: '',
    GENOFFICE_ALLOWED_ROOTS: '',
    GENOFFICE_AUDIT_LOG: 'off',
  }
}

afterEach(() => {
  if (stdin.fd !== undefined) closeSync(stdin.fd)
  stdin.fd = undefined
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function template(dir: string): Promise<string> {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    xml.replace(
      /<w:body>[\s\S]*<\/w:body>/,
      '<w:body><w:p><w:r><w:t>{{name}}</w:t></w:r></w:p><w:sectPr/></w:body>',
    ),
  )
  const file = join(dir, 'template.docx')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

async function documentXml(file: string): Promise<string> {
  return (await JSZip.loadAsync(readFileSync(file))).file('word/document.xml')!.async('string')
}

const value = '한글 😀 A\ufeffB'
const encodings = [
  ['UTF-16LE', utf16le],
  ['UTF-16BE', utf16be],
] as const

describe('BOM-declared UTF-16 stdin', () => {
  it.each(encodings)(
    'fills merge --data - from %s and preserves the source',
    async (_name, encode) => {
      const dir = input(encode(JSON.stringify({ name: value })))
      const source = await template(dir)
      const before = readFileSync(source)
      const output = join(dir, 'merged.docx')
      const result = await run(
        ['merge', source, '--data', '-', '--out', output, '--strict', '--json'],
        {
          env: env(dir),
        },
      )
      expect(result.code, result.stdout).toBe(0)
      expect(result.json().detail.filled).toBe(1)
      expect(await documentXml(output)).toContain(value)
      expect(readFileSync(source)).toEqual(before)
    },
  )

  it.each(encodings)(
    'applies docs --ops - from %s and preserves the source',
    async (_name, encode) => {
      const dir = input(
        encode(
          JSON.stringify([{ op: 'insert_content', html: `<p>${value}</p>`, afterBlockIndex: -1 }]),
        ),
      )
      const source = await template(dir)
      const before = readFileSync(source)
      const output = join(dir, 'edited.docx')
      const result = await run(['docs', 'apply', source, '--ops', '-', '--out', output, '--json'], {
        env: env(dir),
      })
      expect(result.code, result.stdout).toBe(0)
      expect(await documentXml(output)).toContain(value)
      expect(readFileSync(source)).toEqual(before)
    },
  )

  it('rejects UTF-32 stdin without writing an output', async () => {
    const dir = input(Buffer.from([0xff, 0xfe, 0, 0, 0x7b, 0, 0, 0]))
    const source = await template(dir)
    const before = readFileSync(source)
    const output = join(dir, 'rejected.docx')
    const result = await run(['merge', source, '--data', '-', '--out', output, '--json'], {
      env: env(dir),
    })
    expect(result.json()).toMatchObject({ code: 1, error: 'unsupported' })
    expect(existsSync(output)).toBe(false)
    expect(readFileSync(source)).toEqual(before)
  })
})
