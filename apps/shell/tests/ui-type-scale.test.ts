/**
 * The shell's and the shared UI's stylesheets keep to one type scale, one
 * spacing scale and one radius scale (DESIGN.md; docs/standards.md, "화면 글자
 * 크기, 모서리, 대비"). Half-pixel sizes, one-off radii (5px, 7px, 9px …) and
 * in-between gaps (5, 10, 14px …) had crept in from many hands and made
 * neighbouring parts look subtly unaligned.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO = resolve(__dirname, '../../..')
const ROOTS = ['apps/shell/src/renderer', 'packages/ui/src'].map((r) => join(REPO, r))
const RADII = new Set([0, 2, 4, 6, 8, 10, 12, 16, 999])

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return cssFiles(path)
    return name.endsWith('.css') ? [path] : []
  })
}

const files = ROOTS.flatMap(cssFiles)

function offenders(re: RegExp, ok: (value: string) => boolean): string[] {
  return files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, i) => {
        const m = re.exec(line)
        return m && !ok(m[1]!) ? [`${relative(REPO, file)}:${i + 1}: ${line.trim()}`] : []
      }),
  )
}

describe('UI type and radius scale', () => {
  it('finds the stylesheets', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  it('uses whole-pixel font sizes', () => {
    expect(offenders(/font-size:\s*([\d.]+)px/, (v) => Number.isInteger(Number(v)))).toEqual([])
  })

  it('uses radii from the scale', () => {
    // single-value radii only; per-corner shorthands are shaped on purpose
    expect(offenders(/border-radius:\s*([\d.]+)px;/, (v) => RADII.has(Number(v)))).toEqual([])
  })

  it('uses font sizes from the type scale', () => {
    // DESIGN.md typography: caption 11, label 12, ui 13, body 14, title-m 17, title-l 22
    expect(offenders(/font-size:\s*([\d.]+)px/, (v) => FONT_SIZES.has(Number(v)))).toEqual([])
  })

  it('uses spacing from the scale', () => {
    // every px term of padding / margin / gap, negatives by their size
    expect(spacingOffenders()).toEqual([])
  })
})

const FONT_SIZES = new Set([11, 12, 13, 14, 17, 22])
// DESIGN.md spacing, plus 40 / 48 for large page margins
const SPACING = new Set([0, 2, 4, 6, 8, 12, 16, 24, 32, 40, 48])

/**
 * Values tied to icon, window or hit geometry rather than to the spacing
 * rhythm. Keyed by file name, the selector line that opens the rule, and the
 * property.
 */
const SPACING_EXCEPTIONS = new Set([
  // 1px optical nudges that line an icon or a small number up with the text
  'home.css|.timeline-ts {|padding-top',
  'home.css|.search-row .recent-icon {|margin-top',
  'home.css|.kb-ask-step-num {|margin-top',
  'ai-panel.css|.ai-step-icon {|margin-top',
  // 1px overlaps onto a neighbouring border
  'settings.css|.set-adv-tab {|margin-bottom',
  'tabbar.css|.tab-dock-indicator {|margin-left',
  // the 7px resize handle straddles the sidebar edge (-4 / -3)
  'home.css|.sidebar-resizer {|margin',
  // room for the macOS window buttons in right-to-left layouts
  "home.css|html[dir='rtl'] body.mac .content {|padding-left",
  // 3px plate inset + 24px breathing room after the home tab label
  'tabbar.css|.tab-item.tab-home {|padding-right',
  // left column holds the check mark of the chosen model
  'ai-model-picker.css|.ai-model-item {|padding',
  // caret glyph lands 6px from the outer edge
  'dropdown.css|.gs-dd-btn {|padding',
  // places the image dialog below the editor toolbar
  'image-dialogs.css|.gs-imgdlg {|margin-top',
])

function spacingOffenders(): string[] {
  const decl = /^\s*((?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?):\s*([^;]+);/
  return files.flatMap((file) => {
    const name = file.split(/[\\/]/).pop()!
    let selector = ''
    return readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, i) => {
        if (line.trimEnd().endsWith('{')) selector = line.trim()
        const m = decl.exec(line)
        if (!m) return []
        const bad = [...m[2]!.matchAll(/(-?[\d.]+)px/g)].some(
          (px) => !SPACING.has(Math.abs(Number(px[1]))),
        )
        if (!bad || SPACING_EXCEPTIONS.has(`${name}|${selector}|${m[1]}`)) return []
        return [`${relative(REPO, file)}:${i + 1}: ${line.trim()}`]
      })
  })
}
