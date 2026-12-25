// Shows that the files the mobile code locks open in the desktop editor's envelope code and in
// the bundled rhwp engine, with the same text as the plain originals.
// 1. IEUM_HWP_PASSWORD_OUT=<dir> cargo test --manifest-path apps/mobile/src-tauri/Cargo.toml --lib hwp::password
// 2. npx tsx apps/mobile/src-tauri/tests/fixtures/hwp-password/check-rust-locked.ts <dir>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HwpDocument, initSync } from '@rhwp/core'
import { hwp5PasswordKind, transformHwp5Password } from '../../../../../hwp/src/main/hwp5-password'
import { hwpxPasswordKind, transformHwpxPassword } from '../../../../../hwp/src/main/hwpx-password'

const PASSWORD = '비밀 1234'
const dir = process.argv[2]
if (!dir) throw new Error('usage: check-rust-locked.ts <dir with *.rust-locked.hwp(x)>')

initSync({
  module: readFileSync(new URL('../../../../../../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)),
})

function texts(doc: HwpDocument): string[] {
  const out: string[] = []
  for (let page = 0; page < doc.pageCount(); page++) out.push(doc.getPageText(page))
  return out
}

let failures = 0
for (const name of readdirSync(dir).filter((n) => n.includes('.rust-locked.'))) {
  const hwpx = name.endsWith('.hwpx')
  const locked = readFileSync(join(dir, name))
  const plain = readFileSync(
    new URL(
      '../../../../../hwp/tests/fixtures/' + name.replace('.rust-locked', ''),
      import.meta.url,
    ),
  )
  const original = new HwpDocument(plain)
  const expected = texts(original)
  original.free()
  const problems: string[] = []
  const kind = hwpx ? await hwpxPasswordKind(locked) : hwp5PasswordKind(locked)
  if (kind !== 'protected') problems.push('desktop sees ' + kind)
  // the engine opens it with the password
  const engine = HwpDocument.openWithPassword(locked, PASSWORD)
  if (JSON.stringify(texts(engine)) !== JSON.stringify(expected))
    problems.push('engine text differs')
  engine.free()
  // the desktop editor takes the envelope off
  const unlocked = hwpx
    ? await transformHwpxPassword(locked, PASSWORD, false)
    : transformHwp5Password(locked, PASSWORD, false)
  const desktop = new HwpDocument(unlocked)
  if (JSON.stringify(texts(desktop)) !== JSON.stringify(expected))
    problems.push('desktop text differs')
  desktop.free()
  // and a wrong password does not open it
  let wrongOpened = true
  try {
    HwpDocument.openWithPassword(locked, 'wrong').free()
  } catch {
    wrongOpened = false
  }
  if (wrongOpened) problems.push('opened with a wrong password')
  if (problems.length) failures++
  console.log(
    `${problems.length ? 'FAIL' : 'ok  '} ${name} (${expected.length} pages)${problems.length ? ': ' + problems.join(', ') : ''}`,
  )
}
process.exit(failures ? 1 : 0)
