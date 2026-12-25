// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The deck saves — Ctrl+S, Save As, autosave and the MCP save — live in the
 * Electron main module, which no unit test can import without standing up the
 * whole editor. savePptxToFile streams into the path it is given and truncates
 * it first, so a deck saved onto its own path is cut off for as long as the
 * stream runs and stays cut off if the process dies (#2123). Every save has to
 * hand it the sibling temp that atomicWriteVia renames over the deck afterwards.
 */
describe('deck saves in the Slides main module', () => {
  const source = readFileSync(join(import.meta.dirname, '../src/main/slides-main.ts'), 'utf8')

  it('stream the package into the temp that atomicWriteVia publishes', () => {
    expect(source).toMatch(
      /import\s*\{[^}]*\bwriteOfficeFile\b[^}]*\}\s*from '@genoffice\/electron-utils\/office-save'/,
    )
    expect(source).toContain(
      'writeOfficeFile(session, filePath, (tmp) => savePptxToFile(session.opened, tmp)',
    )
  })

  it("never hand savePptxToFile the deck's own path", () => {
    // the helper's call writes to its temp; the recovery copy streams into the
    // temp the copy store hands it (the store moves it into place)
    expect(source.match(/savePptxToFile\([^)]*\)/g)).toEqual([
      'savePptxToFile(session.opened, tempPath)',
      'savePptxToFile(session.opened, tmp)',
    ])
    expect(source).toContain('(tempPath) => savePptxToFile(session.opened, tempPath)')
    // Ctrl+S, Save As, MCP save
    expect(source.match(/await writeDeckFile\(session, /g)).toHaveLength(3)
  })
})
