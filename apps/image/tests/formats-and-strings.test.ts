import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { LANGS } from '@genoffice/i18n'
import { describe, expect, it } from 'vitest'
import { strings } from '../src/renderer/i18n/strings'
import {
  baseNameOf,
  formatOfPath,
  saveFormatOfPath,
  sniffFormat,
  withFormatExt,
} from '../src/shared/formats'

describe('file formats', () => {
  it('opens pictures, and leaves drawings to their own editors', () => {
    expect(formatOfPath('C:\\사진\\a.JPG')).toBe('jpeg')
    expect(formatOfPath('x.bmp')).toBe('bmp')
    expect(formatOfPath('plan.drawio.png')).toBeNull()
    expect(formatOfPath('board.excalidraw.png')).toBeNull()
    expect(formatOfPath('a.svg')).toBeNull()
    expect(formatOfPath('png')).toBeNull()
  })

  it('writes three formats and names the file after the one chosen', () => {
    expect(saveFormatOfPath('a.gif')).toBeNull()
    expect(withFormatExt('a.jpeg', 'jpeg')).toBe('a.jpeg')
    expect(withFormatExt('a.v2', 'png')).toBe('a.v2.png')
    expect(withFormatExt('a.png', 'jpeg')).toBe('a.png.jpg')
    expect(baseNameOf('C:\\x\\my.photo.png')).toBe('my.photo')
  })

  it('knows a file by its bytes', () => {
    const of = (text: string) => sniffFormat(Uint8Array.from(text, (c) => c.charCodeAt(0)))
    expect(of('\x89PNG\r\n')).toBe('png')
    expect(of('\xff\xd8\xff\xe0')).toBe('jpeg')
    expect(of('RIFF1234WEBPVP8 ')).toBe('webp')
    expect(of('RIFF1234WAVE')).toBeNull()
    expect(of('GIF89a')).toBe('gif')
    expect(of('')).toBeNull()
  })
})

describe('interface texts', () => {
  it('exist in every language', () => {
    for (const lang of LANGS) {
      expect(Object.keys(strings[lang]), lang).toEqual(Object.keys(strings.zh))
      expect(Object.values(strings[lang]).every((text) => text.trim() !== '')).toBe(true)
    }
    const files = readdirSync(join(__dirname, '../src/main/i18n'))
    expect(files.map((f) => f.replace('.ts', '')).sort()).toEqual([...LANGS].sort())
  })
})
