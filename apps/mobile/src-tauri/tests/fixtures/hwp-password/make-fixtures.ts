// Makes the password-protected HWP/HWPX samples the mobile Rust tests open.
// Run from the repository root: npx tsx apps/mobile/src-tauri/tests/fixtures/hwp-password/make-fixtures.ts
// The samples come from the two other implementations the mobile code must agree with:
// the desktop editor's envelope code and the bundled rhwp engine.
import { readFileSync, writeFileSync } from 'node:fs'
import { HwpDocument, initSync } from '@rhwp/core'
import { transformHwp5Password } from '../../../../../hwp/src/main/hwp5-password'
import { transformHwpxPassword } from '../../../../../hwp/src/main/hwpx-password'

const here = (name: string) => new URL('./' + name, import.meta.url)
const fixture = (name: string) =>
  readFileSync(new URL('../../../../../hwp/tests/fixtures/' + name, import.meta.url))

initSync({
  module: readFileSync(new URL('../../../../../../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)),
})

const hwpx = fixture('memo.hwpx')
const hwp = fixture('nested-form.hwp')

const hwpxDoc = new HwpDocument(hwpx)
writeFileSync(here('memo.engine-locked.hwpx'), hwpxDoc.exportHwpxWithPassword('secret key'))
hwpxDoc.free()
writeFileSync(here('memo.app-locked.hwpx'), await transformHwpxPassword(hwpx, '비밀 1234', true))

const hwpDoc = new HwpDocument(hwp)
writeFileSync(here('nested-form.engine-locked.hwp'), hwpDoc.exportHwpWithPassword('secret key'))
hwpDoc.free()
writeFileSync(here('nested-form.app-locked.hwp'), transformHwp5Password(hwp, '비밀 1234', true))
