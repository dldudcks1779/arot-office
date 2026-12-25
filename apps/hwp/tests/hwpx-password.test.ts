import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { HwpDocument, initSync } from '@rhwp/core'
import { hwpxPasswordKind, transformHwpxPassword } from '../src/main/hwpx-password'

initSync({
  module: readFileSync(new URL('../../../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)),
})

describe('HWPX password envelope', () => {
  it('preserves package parts and opens in each direction with the bundled engine', async () => {
    const bytes = readFileSync(new URL('./fixtures/memo.hwpx', import.meta.url))
    expect(await hwpxPasswordKind(bytes)).toBe('plain')
    const original = new HwpDocument(bytes)
    const engineLocked = original.exportHwpxWithPassword('secret key')
    expect(await hwpxPasswordKind(engineLocked)).toBe('protected')
    const fromEngine = new HwpDocument(
      await transformHwpxPassword(engineLocked, 'secret key', false),
    )
    expect(fromEngine.getPageText(0)).toBe(original.getPageText(0))
    const locked = await transformHwpxPassword(bytes, 'secret key', true)
    expect(await hwpxPasswordKind(locked)).toBe('protected')
    expect(locked.subarray(30, 38).toString('ascii')).toBe('mimetype')
    expect(locked.readUInt16LE(8)).toBe(0)
    await expect(transformHwpxPassword(locked, 'wrong key', false)).rejects.toThrow()
    const fromApp = HwpDocument.openWithPassword(locked, 'secret key')
    expect(fromApp.getPageText(0)).toBe(original.getPageText(0))
    const restored = await transformHwpxPassword(locked, 'secret key', false)
    expect(await hwpxPasswordKind(restored)).toBe('plain')
    const [before, after] = await Promise.all([JSZip.loadAsync(bytes), JSZip.loadAsync(restored)])
    expect(Object.keys(after.files).sort()).toEqual(Object.keys(before.files).sort())
    for (const entry of Object.values(before.files)) {
      if (entry.dir || entry.name === 'META-INF/manifest.xml') continue
      expect(await after.file(entry.name)!.async('nodebuffer')).toEqual(
        await entry.async('nodebuffer'),
      )
    }
    original.free()
    fromEngine.free()
    fromApp.free()
  })
})
