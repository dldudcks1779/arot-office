import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const SHELL = resolve(import.meta.dirname, '..')
const nsh = readFileSync(join(SHELL, 'build/installer.nsh'), 'utf8')
const templates = join(dirname(require.resolve('app-builder-lib/package.json')), 'templates/nsis')

const macro = (text: string, name: string): string => {
  const at = text.indexOf(`!macro ${name}`)
  expect(at, name).toBeGreaterThanOrEqual(0)
  return text.slice(at, text.indexOf('!macroend', at))
}

/** The lines that do something, without comments and indentation. */
const statements = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith(';') && !line.startsWith('#'))

// What the installer puts somewhere goes when the app is uninstalled or updated
// (electron-builder removes the folder whole). The installer and the uninstaller
// are run on the runner only (.github/workflows), never on a computer of ours.
describe('the folder the app is installed in', () => {
  it('removes a folder as electron-builder does, but never one that others share', () => {
    const stock = readFileSync(join(templates, 'uninstaller.nsh'), 'utf8')
    const from = stock.indexOf('!insertmacro customRemoveFiles')
    const block = stock.slice(stock.indexOf('!else', from) + 5, stock.indexOf('!endif', from))
    const ours = macro(nsh, 'customRemoveFiles')
    const kept = ours.slice(ours.indexOf('${else}') + 7, ours.lastIndexOf('${endif}'))
    expect(statements(block).length).toBeGreaterThan(10)
    // when electron-builder changes its removal, this copy has to follow
    expect(statements(kept)).toEqual(statements(block))
    const guard = ours.indexOf('!insertmacro GenOfficeMayRemove $INSTDIR')
    expect(guard).toBeGreaterThan(0)
    expect(guard).toBeLessThan(ours.indexOf('RMDir /r'))
  })

  it('puts a silent install into a folder of its own, and forgets an install whose folder may not go', () => {
    const init = macro(nsh, 'customInit')
    expect(init).toContain('!insertmacro GenOfficeForgetUnsafeInstall HKCU')
    expect(init).toContain('!insertmacro GenOfficeForgetUnsafeInstall HKLM')
    const forget = macro(nsh, 'GenOfficeForgetUnsafeInstall')
    // its old uninstaller is not run: the update finds nothing to run
    expect(forget).toContain('DeleteRegValue ${ROOT} "${UNINSTALL_REGISTRY_KEY}" UninstallString')
    expect(forget).toContain('Call GetFileParent')
    // an uninstaller that may not remove its folder ends before it takes anything
    const unInit = macro(nsh, 'customUnInit')
    expect(unInit.indexOf('GenOfficeMayRemove $INSTDIR')).toBeLessThan(unInit.indexOf('Quit'))
    expect(init).toContain('StrCpy $INSTDIR "$INSTDIR\\${APP_FILENAME}"')
    // with an install for all users "/D=" is read again later: a folder that may not go is refused
    expect(init).toContain('!insertmacro GetDParameter $R0')
    expect(init).toContain('$(uninstallFailed)')
    // electron-builder reads the folder (initMultiUser) before customInit
    const installer = readFileSync(join(templates, 'installer.nsi'), 'utf8')
    expect(installer.indexOf('!insertmacro initMultiUser')).toBeLessThan(
      installer.indexOf('!insertmacro customInit'),
    )
  })

  // The install record's folder comes in $R0. Read after $R0 was written, every
  // install looked unsafe, and each update went one folder deeper.
  it('reads the folder it is asked about before it writes to a register', () => {
    const lines = statements(macro(nsh, 'GenOfficeMayRemove'))
    const read = lines.indexOf('StrCpy $R1 "${FOLDER}"')
    expect(read).toBeGreaterThan(0)
    expect(lines.slice(1, read).every((line) => line.startsWith('Push '))).toBe(true)
    expect(lines.slice(read + 1).join('\n')).not.toContain('${FOLDER}')
  })

  it('knows the folders that others share', () => {
    const shared = macro(nsh, 'GenOfficeIsUnshared')
    for (const folder of [
      '$WINDIR',
      '$SYSDIR',
      '$PROGRAMFILES',
      '$PROGRAMFILES64',
      '$LOCALAPPDATA',
      '"$LOCALAPPDATA\\Programs"',
      '$APPDATA',
      '$PROFILE',
      '$DESKTOP',
      '$DOCUMENTS',
    ]) {
      expect(shared).toContain(`\${OrIf} $R2 == ${folder}\n`)
    }
    expect(shared).toContain('${If} $R3 < 4')
  })
})
