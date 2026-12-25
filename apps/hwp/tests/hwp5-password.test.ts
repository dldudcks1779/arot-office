import { readFileSync } from 'node:fs'
import * as CFB from 'cfb'
import { describe, expect, it } from 'vitest'
import { HwpDocument, initSync } from '@rhwp/core'
import { transformHwp5Password, hwp5PasswordKind, legacyDesKeyOf } from '../src/main/hwp5-password'

initSync({
  module: readFileSync(new URL('../../../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)),
})

function entries(data: Buffer) {
  const file = CFB.read(data, { type: 'buffer' })
  return Object.fromEntries(
    file.FullPaths.flatMap((path, index) => {
      if (path.endsWith('/\u0001Sh33tJ5')) return []
      const entry = file.FileIndex[index]
      return entry?.type === 2 && entry.content
        ? [[path, Buffer.from(entry.content as Uint8Array)]]
        : []
    }),
  )
}

describe('HWP5 password envelope', () => {
  for (const name of [
    'nested-form.hwp',
    'memo-short-header-tail.hwp',
    'master-page-duplex-even-odd.hwp',
  ]) {
    it('preserves every stream and opens encrypted: ' + name, () => {
      const plain = readFileSync(new URL('./fixtures/' + name, import.meta.url))
      expect(hwp5PasswordKind(plain)).toBe('plain')
      const locked = transformHwp5Password(plain, 'sample secret', true)
      expect(hwp5PasswordKind(locked)).toBe('protected')
      expect(() => new HwpDocument(locked)).toThrow()
      expect(() => transformHwp5Password(locked, 'wrong', false)).toThrow()
      const original = new HwpDocument(plain)
      const unlocked = HwpDocument.openWithPassword(locked, 'sample secret')
      try {
        expect(unlocked.pageCount()).toBe(original.pageCount())
        expect(unlocked.getPageText(0)).toBe(original.getPageText(0))
        expect(entries(transformHwp5Password(locked, 'sample secret', false))).toEqual(
          entries(plain),
        )
      } finally {
        original.free()
        unlocked.free()
      }
    })
  }

  it('unlocks a legacy EncryptVersion 0 DES document and relocks as version 4', () => {
    const locked = readFileSync(
      new URL('./fixtures/password/synthetic-password-v0.hwp', import.meta.url),
    )
    expect(hwp5PasswordKind(locked)).toBe('protected')
    expect(() => transformHwp5Password(locked, 'wrong', false)).toThrow()

    const unlocked = transformHwp5Password(locked, '12345', false)
    expect(hwp5PasswordKind(unlocked)).toBe('plain')
    const opened = new HwpDocument(unlocked)
    try {
      expect(opened.pageCount()).toBe(1)
      expect(opened.getPageText(0)).toContain('EncryptVersion 0 synthetic HWP5')
    } finally {
      opened.free()
    }

    const relocked = transformHwp5Password(unlocked, '12345', true)
    expect(hwp5PasswordKind(relocked)).toBe('protected')
    const file = CFB.read(relocked, { type: 'buffer' })
    const header = Buffer.from(CFB.find(file, '/FileHeader')?.content as Uint8Array)
    expect(header.readUInt32LE(44)).toBe(4)
    const reopened = HwpDocument.openWithPassword(relocked, '12345')
    try {
      expect(reopened.getPageText(0)).toContain('EncryptVersion 0 synthetic HWP5')
    } finally {
      reopened.free()
    }
  })

  it('derives legacy DES keys like the engine', () => {
    expect(legacyDesKeyOf('12345').toString('hex')).toBe('c434b200063000d0')
    expect(legacyDesKeyOf('helloworld').toString('hex')).toBe('a6de7c7ada5cf662')
    expect(legacyDesKeyOf('').toString('hex')).toBe('0000000000000000')
  })
})
