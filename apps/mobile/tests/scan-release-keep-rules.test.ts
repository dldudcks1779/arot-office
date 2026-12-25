import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Release builds run R8. ML Kit builds its components by class name with their no-argument
// constructors; without this rule R8 dropped them and document scan failed at once on the
// Play build (phone check 12-04: "Could not instantiate ...CommonComponentRegistrar").
describe('scan plugin R8 rules', () => {
  const rules = readFileSync(
    resolve(__dirname, '../src-tauri/plugins/tauri-plugin-ieum-mobile/android/consumer-rules.pro'),
    'utf8',
  )

  it('keeps the no-argument constructors of ML Kit component registrars', () => {
    expect(rules).toMatch(
      /-keep class \* implements com\.google\.firebase\.components\.ComponentRegistrar \{\s*<init>\(\);\s*\}/,
    )
  })

  it('keeps the plugin classes whose command arguments Tauri fills by name', () => {
    expect(rules).toContain('-keep class com.ieumoffice.mobile.** { *; }')
  })
})
