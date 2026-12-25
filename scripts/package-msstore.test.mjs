// The Store package cannot run build/installer.nsh, so its manifest lists the
// extensions the installer offers in Explorer's "Open with". These checks keep
// the two lists equal: an extension added to the installer must be added to
// the manifest too, or the Store version silently loses it (the Store
// version of 0.14.3 offered none).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const nsis = read('../apps/shell/build/installer.nsh')
// package-msstore.ps1 takes the voice blocks out where voice notes are not released
const voiceReleased = JSON.parse(read('../apps/voice/release.json')).released
const template = read('../apps/shell/build/msstore/AppxManifest.xml')
const withoutVoice = template.replace(/\s*<!--voice-->[\s\S]*?<!--\/voice-->/g, '')
const manifest = voiceReleased ? template : withoutVoice

const PICTURES = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'])

function manifestExtensions() {
  const xml = manifest.replace(/<!--[\s\S]*?-->/g, '')
  return [...xml.matchAll(/<uap:FileType>\.([a-z0-9]+)<\/uap:FileType>/g)].map((m) => m[1])
}

function installerExtensions() {
  const lines = nsis.split(/\r?\n/).filter((line) => !/^\s*;/.test(line))
  const picturesReleased = lines.some((line) =>
    /^\s*!define\s+GENOFFICE_IMAGE_RELEASED\b/.test(line),
  )
  const voiceInstalled = lines.some((line) => /^\s*!define\s+GENOFFICE_VOICE_RELEASED\b/.test(line))
  const found = new Set()
  for (const line of lines) {
    // the extensions "Default apps" lists, which the installer also offers
    const capability = /\\FileAssociations" "\.([a-z0-9]+)"/.exec(line)
    if (capability) found.add(capability[1])
    // the Open-with-only ProgIds (.ods, .odt, .hwp, .xmind, pictures, ...)
    const openWith = /Software\\Classes\\\.([a-z0-9]+)\\OpenWithProgids/.exec(line)
    if (openWith && /^\s*WriteReg/.test(line)) found.add(openWith[1])
  }
  if (!picturesReleased) for (const ext of PICTURES) found.delete(ext)
  if (!voiceInstalled) found.delete('voicenote')
  return found
}

test('the Store manifest offers the extensions the installer offers', () => {
  const store = manifestExtensions()
  const installer = installerExtensions()
  assert.ok(installer.size >= 20, `read only ${installer.size} installer extensions`)
  assert.deepEqual([...new Set(store)].sort(), [...installer].sort())
})

test('each extension is declared once and each association has a valid name', () => {
  const store = manifestExtensions()
  assert.equal(new Set(store).size, store.length)
  const names = [...manifest.matchAll(/<uap:FileTypeAssociation Name="([^"]+)"/g)].map((m) => m[1])
  assert.ok(names.length > 0)
  assert.equal(new Set(names).size, names.length)
  for (const name of names) assert.match(name, /^[a-z0-9][a-z0-9-]{0,99}$/)
})

// Windows closes the app for a Store update, which would end a recording. It
// obeys the element only with a MaxVersionTested of 26100 or higher
// (microsoft/terminal#18252), and Windows before that build installs the
// package only when it may ignore the namespace.
test('a Store update waits while the app records', () => {
  const xml = template.replace(/<!--[\s\S]*?-->/g, '')
  assert.match(
    xml,
    /<Properties>(?:(?!<\/Properties>)[\s\S])*<uap17:UpdateWhileInUse>defer<\/uap17:UpdateWhileInUse>\s*<\/Properties>/,
  )
  assert.match(
    xml,
    /xmlns:uap17="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/uap\/windows10\/17"/,
  )
  assert.ok(/ IgnorableNamespaces="([^"]+)"/.exec(xml)[1].split(' ').includes('uap17'))
  assert.ok(Number(/MaxVersionTested="10\.0\.(\d+)\.\d+"/.exec(xml)[1]) >= 26100)
  // without voice notes updates come as they always did
  assert.ok(!withoutVoice.includes('UpdateWhileInUse>'))
})

test('the associations belong to the app the package starts', () => {
  const app = /<Application Id="IeumOffice"[\s\S]*?<\/Application>/.exec(manifest)
  assert.ok(app, 'Application element missing')
  assert.match(app[0], /<Extensions>[\s\S]*windows\.fileTypeAssociation[\s\S]*<\/Extensions>/)
})

// The icon the installer shows for an extension: the `icon` of its entry in
// electron-builder.cjs (or voice-packaging.cjs, which adds .voicenote), or the
// DefaultIcon of the ProgId installer.nsh writes for it (.odt has no
// electron-builder entry, and those of pictures are made from a table). One
// ProgId may stand for several extensions: all pictures share one.
function installerIcons() {
  const builder =
    read('../apps/shell/electron-builder.cjs') + read('../apps/shell/voice-packaging.cjs')
  const icons = new Map()
  for (const chunk of builder.split(/\bext: '/).slice(1)) {
    const ext = /^([a-z0-9]+)'/.exec(chunk)?.[1]
    const icon = /\bicon: '([a-z0-9]+)'/.exec(chunk)?.[1]
    if (ext && icon) icons.set(ext, icon)
  }
  for (const progId of nsis.matchAll(/!define (GENOFFICE_\w+_PROGID) "([^"]+)"/g)) {
    const progIdIcon = new RegExp(
      `Classes\\\\\\$\\{${progId[1]}\\}\\\\DefaultIcon" "" "\\$INSTDIR\\\\resources\\\\([a-z0-9]+)\\.ico"`,
    ).exec(nsis)?.[1]
    const extensions = nsis.matchAll(
      new RegExp(
        `WriteReg\\w+ SHELL_CONTEXT "Software\\\\Classes\\\\\\.([a-z0-9]+)\\\\OpenWithProgids" "\\$\\{${progId[1]}\\}"`,
        'g',
      ),
    )
    for (const [, ext] of extensions) {
      if (progIdIcon && !icons.has(ext)) icons.set(ext, progIdIcon)
    }
  }
  return icons
}

// The frame sizes of an .ico whose frames are PNG (tools/gen-file-association-icons.mjs).
function icoPngSizes(path) {
  const ico = readFileSync(new URL(path, import.meta.url))
  const sizes = []
  for (let i = 0; i < ico.readUInt16LE(4); i++) {
    const entry = 6 + 16 * i
    const offset = ico.readUInt32LE(entry + 12)
    if (ico.readUInt32BE(offset) === 0x89504e47) sizes.push(ico[entry] || 256)
  }
  return sizes
}

test('each file type shows the icon the installer shows for it', () => {
  const xml = manifest.replace(/<!--[\s\S]*?-->/g, '')
  const associations = [
    ...xml.matchAll(/<uap:FileTypeAssociation [\s\S]*?<\/uap:FileTypeAssociation>/g),
  ]
  const expected = installerIcons()
  assert.ok(associations.length > 0)
  for (const [association] of associations) {
    const logo = /<uap:Logo>StoreAssets\\FileTypes\\([a-z0-9]+)\.png<\/uap:Logo>/.exec(association)
    assert.ok(logo, `no file type logo in ${association.slice(0, 80)}`)
    for (const [, ext] of association.matchAll(/<uap:FileType>\.([a-z0-9]+)<\/uap:FileType>/g)) {
      assert.equal(logo[1], expected.get(ext), `.${ext}`)
    }
  }
})

test('every file type logo can be cut from its .ico at the sizes Explorer asks for', () => {
  const icons = new Set(
    [...manifest.matchAll(/<uap:Logo>StoreAssets\\FileTypes\\([a-z0-9]+)\.png<\/uap:Logo>/g)].map(
      (m) => m[1],
    ),
  )
  const script = read('./package-msstore.ps1')
  const wanted = /\$logoSizes = ([\d, ]+)/.exec(script)[1].split(',').map(Number)
  assert.deepEqual(wanted, [16, 24, 32, 48, 256])
  for (const icon of icons) {
    const sizes = icoPngSizes(`../apps/shell/build/${icon}.ico`)
    for (const size of wanted) assert.ok(sizes.includes(size), `${icon}.ico has no ${size} px PNG`)
  }
})
