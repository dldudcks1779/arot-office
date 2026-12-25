// Design system guard (docs/plans/mobile-v1/DSN.md, "guard test"). Scans the mobile
// renderer sources for the rules that keep every track on the same tokens:
//   (a) line icons take a size name, never a literal number
//   (b) z-index and box-shadow come from tokens (rings without blur are allowed)
//   (c) selected-state rules only use the selected/current/primary tokens
// Every file is clean: no hit is pinned any more, and a pin file (ds-guard/<group>.ts) must not
// come back. The pin comparison below stays as the way the hits are reported.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  GROUPS,
  KINDS,
  groupOf,
  misplacedPins,
  missingFiles,
  pinFile,
  unpinnedHits,
  type GroupPins,
  type Kind,
} from './ds-guard/lib/pins'

const here = dirname(fileURLToPath(import.meta.url))
const renderer = resolve(here, '../src/renderer')

function walk(dir: string, ext: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, ext, out)
    else if (path.endsWith(ext)) out.push(path)
  }
  return out
}

const rel = (path: string): string => relative(renderer, path).split('\\').join('/')

// Picture icons draw a file-type or product picture at its own size, not a line icon.
const PICTURE_ICONS = new Set(['DocTypeIcon', 'IeumAppIcon'])

/** (a) Literal numeric `size` on a JSX element that is not a picture icon. */
export function literalIconSizes(source: string): string[] {
  const found: string[] = []
  const re = /(?<![\w-])size=(?:\{\s*(\d+(?:\.\d+)?)\s*\}|"(\d+(?:\.\d+)?)")/g
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const before = source.slice(0, m.index)
    const open = before.lastIndexOf('<')
    const tag = /^<([A-Za-z][\w.]*)/.exec(before.slice(open))?.[1] ?? '?'
    // lowercase tags are HTML elements (an <input size>), not icons
    if (PICTURE_ICONS.has(tag) || /^[a-z]/.test(tag)) continue
    found.push(`${tag} size=${m[1] ?? m[2]}`)
  }
  return found
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

interface CssRule {
  readonly selector: string
  readonly decls: ReadonlyArray<readonly [string, string]>
}

/** Innermost rules only (an @media wrapper's own text is not a selector). */
export function cssRules(css: string): CssRule[] {
  const rules: CssRule[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  const text = stripComments(css)
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const decls: Array<readonly [string, string]> = []
    for (const part of m[2].split(';')) {
      const colon = part.indexOf(':')
      if (colon < 0) continue
      const prop = part.slice(0, colon).trim().toLowerCase()
      if (!prop || prop.startsWith('--')) continue
      decls.push([prop, part.slice(colon + 1).trim()])
    }
    rules.push({ selector: m[1].trim(), decls })
  }
  return rules
}

const Z_KEYWORDS = new Set(['auto', '0', '-1', 'inherit', 'initial', 'unset'])
const RING =
  /^(?:inset\s+)?0\s+0\s+0\s+(?:[\d.]+(?:px|rem|em)|var\(--[\w-]+\))\s+var\(--[\w-]+\)(?:\s+inset)?$/

function splitTopLevelCommas(value: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i]
    if (c === '(') depth += 1
    else if (c === ')') depth -= 1
    else if (c === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(value.slice(start).trim())
  return parts
}

/** (b) Raw z-index numbers and shadows that are neither an elevation token nor a ring. */
export function rawLayering(css: string): string[] {
  const found: string[] = []
  for (const rule of cssRules(css)) {
    for (const [prop, raw] of rule.decls) {
      const value = raw.replace(/\s*!important$/, '')
      if (prop === 'z-index') {
        if (!value.startsWith('var(') && !value.startsWith('calc(var(') && !Z_KEYWORDS.has(value)) {
          found.push(`${rule.selector} z-index: ${value}`)
        }
      } else if (prop === 'box-shadow') {
        if (value === 'none' || value === 'inherit') continue
        const ok = splitTopLevelCommas(value).every(
          (part) => /^var\(--m-elev-\d\)$/.test(part) || RING.test(part),
        )
        if (!ok) found.push(`${rule.selector} box-shadow: ${value}`)
      }
    }
  }
  return found
}

const SELECTED =
  /\[aria-(?:pressed|checked|selected)=['"]?true['"]?\]|\[aria-current|\.is-selected(?![\w-])|\.active(?![\w-])/
const SELECTED_PROPS = new Set([
  'background',
  'background-color',
  'border-color',
  'outline-color',
  'outline',
  'border',
  'color',
  'box-shadow',
])
const SELECTED_TOKENS = new Set([
  '--m-selected-bg',
  '--m-selected-fg',
  '--m-selected-ring',
  '--m-selected-ring-w',
  '--m-selected-border',
  '--m-current',
  '--m-primary',
  '--m-on-primary',
  '--m-accent',
])

/** (c) Selected-state rules that paint with anything but the selected/current/primary tokens. */
export function offTokenSelected(css: string): string[] {
  const found: string[] = []
  for (const rule of cssRules(css)) {
    // a :not(...) part names the unselected state, so it does not make the rule a selected one
    const selector = rule.selector.replace(/:not([^)]*)/g, '')
    if (!SELECTED.test(selector)) continue
    for (const [prop, value] of rule.decls) {
      if (!SELECTED_PROPS.has(prop)) continue
      const vars = [...value.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])
      const bad = vars.filter((name) => !SELECTED_TOKENS.has(name))
      if (bad.length > 0) found.push(`${rule.selector} ${prop}: ${value}`)
    }
  }
  return found
}

function violations(files: readonly string[], check: (source: string) => string[]): string[] {
  return files.flatMap((file) =>
    check(readFileSync(file, 'utf8')).map((hit) => `${rel(file)}: ${hit}`),
  )
}

const tsxFiles = walk(renderer, '.tsx')
const cssFiles = walk(renderer, '.css').filter((f) => !rel(f).startsWith('assets/fonts/'))

// A directory scan, so a pin file that comes back is seen.
const groupDir = join(here, 'ds-guard')
const groups: Record<string, GroupPins> = {}
for (const name of readdirSync(groupDir)) {
  if (!name.endsWith('.ts')) continue
  const url = pathToFileURL(join(groupDir, name)).href
  const module = (await import(/* @vite-ignore */ url)) as { default: GroupPins }
  groups[name.slice(0, -'.ts'.length)] = module.default
}
const pinsOf = (kind: Kind): string[] => Object.values(groups).flatMap((pins) => pins[kind] ?? [])

function expectPinned(kind: Kind, hits: readonly string[]): void {
  const extra = unpinnedHits(hits, pinsOf(kind))
  expect(extra, `unpinned ${kind} hits:\n${extra.join('\n')}`).toEqual([])
}

describe('design system guard', () => {
  it('pins nothing: every screen group is clean', () => {
    expect(Object.keys(groups)).toEqual([])
  })

  it('(a) line icons use a size name, not a literal number', () => {
    expectPinned('icons', violations(tsxFiles, literalIconSizes))
  })

  it('(b) z-index and shadows come from tokens', () => {
    expectPinned('layering', violations(cssFiles, rawLayering))
  })

  it('(c) selected states use the selected, current or primary tokens', () => {
    expectPinned('selected', violations(cssFiles, offTokenSelected))
  })

  it('every pinned file still exists', () => {
    expect(missingFiles(groups, new Set([...tsxFiles, ...cssFiles].map(rel)))).toEqual([])
  })

  it('every pin sits in the group that owns its file', () => {
    const known: readonly string[] = GROUPS
    expect(Object.keys(groups).filter((name) => !known.includes(name))).toEqual([])
    expect(misplacedPins(groups)).toEqual([])
  })
})

describe('pin comparison', () => {
  const pins = ['ai/A.tsx: Icon size=1', 'ai/A.tsx: Icon size=1', 'ai/B.tsx: Icon size=2']

  it('passes when the hits match the pins, in any order and spacing', () => {
    expect(unpinnedHits([...pins].reverse(), pins)).toEqual([])
    expect(unpinnedHits(['a.css: .x,\n  .y z-index: 1'], ['a.css: .x, .y z-index: 1'])).toEqual([])
  })

  it('passes when a pinned hit disappears', () => {
    expect(unpinnedHits(pins.slice(1), pins)).toEqual([])
    expect(unpinnedHits([], pins)).toEqual([])
  })

  it('reports a new hit with its file', () => {
    expect(unpinnedHits([...pins, 'ai/A.tsx: Icon size=3'], pins)).toEqual([
      'ai/A.tsx: Icon size=3',
    ])
    expect(() => expectPinned('icons', ['home/New.tsx: Icon size=1'])).toThrow('home/New.tsx')
  })

  it('reports copies beyond the pinned count, even when another pin is unused', () => {
    expect(unpinnedHits([...pins, pins[0]], pins)).toEqual([pins[0]])
    expect(unpinnedHits([pins[2], pins[2]], pins)).toEqual([pins[2]])
  })

  it('finds pins in the wrong group and pins of missing files', () => {
    const bad: Record<string, GroupPins> = { ai: { icons: pins }, home: { selected: [pins[2]] } }
    expect(misplacedPins(bad)).toEqual([`home: ${pins[2]}`])
    expect(missingFiles(bad, new Set(['ai/A.tsx']))).toEqual(['ai/B.tsx'])
    expect(missingFiles({ ai: {} }, new Set())).toEqual([])
  })

  it('reads a pin as a scanned file and a hit', () => {
    for (const pin of KINDS.flatMap(pinsOf)) expect(pinFile(pin)).toMatch(/\.(?:tsx|css)$/)
  })

  it('maps each path to its screen group', () => {
    const expected = {
      'shell/EditorShell.tsx': 'shell',
      'shell/hwp-sheets.css': 'hwp',
      'editors/hwpKind.tsx': 'hwp',
      'editors/HwpFlowView.tsx': 'hwp',
      'components/HwpPageThumbSheet.tsx': 'hwp',
      'components/hwpPageThumbSheet.css': 'hwp',
      'editors/docx/ui/DocxToolbar.tsx': 'docx',
      'editors/pdf/view/pdfView.css': 'pdf',
      'tools/flow/Flow.tsx': 'pdfTools',
      'home/ToolsTab.tsx': 'pdfTools',
      'editors/html/htmlDocument.tsx': 'web',
      'editors/markdownKind.tsx': 'web',
      'editors/MarkdownMobileEditor.tsx': 'web',
      'editors/readers/epub/epubReader.css': 'readers',
      'editors/sheets/sheets.css': 'sheets',
      'ai/QueueStrip.tsx': 'ai',
      'components/AiSheetPanel.css': 'ai',
      'settings/sections/AiSection.tsx': 'ai',
      'styles/m-ai.css': 'ai',
      'home/frame/homeFrame.css': 'home',
      'components/HomeScreen.tsx': 'home',
      'styles/m-home.css': 'home',
      'settings/SettingsScreen.tsx': 'settings',
      'styles/m-settings.css': 'settings',
      'components/Sheet.tsx': 'shared',
      'components/Toast.tsx': 'shared',
      'components/UnsavedModal.tsx': 'shared',
      'styles/m-sheet.css': 'shared',
      'styles/m-tokens.css': 'shared',
    }
    expect(Object.fromEntries(Object.keys(expected).map((f) => [f, groupOf(f)]))).toEqual(expected)
  })
})

describe('guard rules themselves', () => {
  it('(a) flags literal sizes but not expressions or picture icons', () => {
    expect(literalIconSizes('<SvgIcon size={20} />')).toEqual(['SvgIcon size=20'])
    expect(literalIconSizes('<Icon\n  name="x"\n  size="18"\n/>')).toEqual(['Icon size=18'])
    expect(literalIconSizes('<Icon size={size} /><Icon size={box.h * 0.9} />')).toEqual([])
    expect(literalIconSizes('<DocTypeIcon format="pdf" size={26} />')).toEqual([])
    expect(literalIconSizes('<input size={20} /><Box data-size="2" />')).toEqual([])
  })

  it('(b) allows tokens, rings and stacking keywords', () => {
    const css = `
      .a { z-index: var(--m-z-sheet); box-shadow: var(--m-elev-1); }
      .b { z-index: calc(var(--m-z-modal) + 1); box-shadow: inset 0 0 0 2px var(--x), 0 0 0 1px var(--y); }
      .c { z-index: -1; box-shadow: 0 0 0 2px var(--surface) inset; }
      .d { --shadow: 0 2px 4px red; }`
    expect(rawLayering(css)).toEqual([])
    expect(rawLayering('.e { z-index: 4 }')).toEqual(['.e z-index: 4'])
    expect(rawLayering('.f { box-shadow: var(--shadow-sm) }')).toEqual([
      '.f box-shadow: var(--shadow-sm)',
    ])
    expect(rawLayering('@media (x) { .g { box-shadow: 0 1px 2px var(--x) } }')).toEqual([
      '.g box-shadow: 0 1px 2px var(--x)',
    ])
  })

  it('(c) checks only selected-state rules', () => {
    expect(
      offTokenSelected(".a[aria-pressed='true'] { background: var(--m-selected-bg) }"),
    ).toEqual([])
    expect(offTokenSelected(".a[aria-pressed='true'] { background: var(--active-bg) }")).toEqual([
      ".a[aria-pressed='true'] background: var(--active-bg)",
    ])
    expect(offTokenSelected('.a:checked { background: var(--active-bg) }')).toEqual([])
    expect(
      offTokenSelected(".a:not([aria-pressed='true']):hover { background: var(--bg-hover) }"),
    ).toEqual([])
    expect(offTokenSelected(".a[aria-pressed='true'] { border: 1px solid var(--border) }")).toEqual(
      [".a[aria-pressed='true'] border: 1px solid var(--border)"],
    )
    expect(offTokenSelected('.tab.active-x { color: var(--text) }')).toEqual([])
    expect(offTokenSelected('.tab.active { color: var(--text) }')).toEqual([
      '.tab.active color: var(--text)',
    ])
  })
})
