/**
 * The shared infographic kinds: the closed list, the guide text the AI
 * receives, the attribution of the classification it was selected from, and
 * the guarantee that the entry runs in a browser renderer as is.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  findInfographicKind,
  INFOGRAPHIC_CATALOG,
  INFOGRAPHIC_GUIDE,
  INFOGRAPHIC_KINDS,
  INFOGRAPHIC_SOURCE,
  isInfographicKind,
} from '../src/infographics/index'

const loaded = vi.hoisted(() => [] as string[])
vi.mock('@genoffice/pptx-engine', () => {
  loaded.push('pptx-engine')
  return {}
})
vi.mock('@genoffice/pptx-render', () => {
  loaded.push('pptx-render')
  return {}
})

const here = dirname(fileURLToPath(import.meta.url))
const ENTRY = resolve(here, '../src/infographics/index.ts')
const NOTICE = readFileSync(resolve(here, '../../../NOTICE'), 'utf8')
const PACKAGE = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as {
  exports: Record<string, string>
}

const SPEC_ORDER = [
  'kpi',
  'steps',
  'compare',
  'timeline',
  'pyramid',
  'cycle',
  'radial',
  'matrix',
  'bar',
  'line',
  'donut',
  'target',
]

describe('the kind list', () => {
  it('is closed to the twelve kinds of the specification, in its order', () => {
    expect([...INFOGRAPHIC_KINDS]).toEqual(SPEC_ORDER)
    expect(INFOGRAPHIC_CATALOG.map((spec) => spec.kind)).toEqual(SPEC_ORDER)
  })

  it('describes every kind with its purpose, required data, limits and row layout in English', () => {
    for (const spec of INFOGRAPHIC_CATALOG) {
      for (const field of [spec.name, spec.purpose, spec.requires, spec.limits, spec.rows]) {
        expect(field.trim().length).toBeGreaterThan(3)
        expect(field).not.toMatch(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/)
      }
      expect(spec.minRows).toBeGreaterThanOrEqual(1)
      expect(spec.maxRows).toBeGreaterThanOrEqual(spec.minRows)
      expect(['required', 'series', 'optional', 'none']).toContain(spec.values)
    }
  })

  it('fixes the row counts and value policy the specification states', () => {
    const by = Object.fromEntries(INFOGRAPHIC_CATALOG.map((spec) => [spec.kind, spec]))
    expect(by.kpi!.minRows).toBe(1)
    for (const kind of ['steps', 'compare', 'timeline', 'pyramid', 'cycle', 'bar', 'line', 'donut'])
      expect(by[kind]!.minRows).toBe(2)
    expect(by.radial!.minRows).toBe(3)
    expect([by.matrix!.minRows, by.matrix!.maxRows]).toEqual([6, 6])
    expect([by.target!.minRows, by.target!.maxRows]).toEqual([2, 2])
    for (const kind of ['kpi', 'bar', 'donut', 'target']) expect(by[kind]!.values).toBe('required')
    expect(by.line!.values).toBe('series')
    expect(by.compare!.values).toBe('optional')
    for (const kind of ['steps', 'timeline', 'pyramid', 'cycle', 'radial', 'matrix'])
      expect(by[kind]!.values).toBe('none')
  })

  it('accepts only the exact ids', () => {
    for (const kind of SPEC_ORDER) expect(isInfographicKind(kind)).toBe(true)
    for (const other of ['KPI', ' kpi', 'pie', 'gantt', '', 1, null, undefined, {}])
      expect(isInfographicKind(other)).toBe(false)
    expect(findInfographicKind('donut')?.kind).toBe('donut')
    expect(findInfographicKind('pie')).toBeUndefined()
  })
})

describe('INFOGRAPHIC_GUIDE', () => {
  it('summarizes each of the twelve kinds once', () => {
    for (const kind of SPEC_ORDER) {
      const lines = INFOGRAPHIC_GUIDE.split('\n').filter((line) => line.startsWith(`- ${kind} `))
      expect(lines, kind).toHaveLength(1)
    }
  })

  it('states the selection priority', () => {
    expect(INFOGRAPHIC_GUIDE).toMatch(/user names a kind that fits/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/more specific relationship/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/values changing over dates are line/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/events at dates are timeline/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/do not guess/i)
  })

  it('tells the model the row shape, the evidence rule and the sample rule', () => {
    for (const key of ['kind', 'title', 'sample', 'rows', 'label', 'text', 'value', 'unit'])
      expect(INFOGRAPHIC_GUIDE).toContain(`"${key}"`)
    for (const key of ['period', 'evidence']) expect(INFOGRAPHIC_GUIDE).toContain(`"${key}"`)
    expect(INFOGRAPHIC_GUIDE).toMatch(/word for word/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/shares and achievement rates are computed/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/only when the user explicitly asks/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/never mix/i)
  })

  it('names the material of the whole conversation, and leaves the example notice to the app', () => {
    // the app checks evidence against everything read in the conversation, not one turn
    expect(INFOGRAPHIC_GUIDE).not.toMatch(/this turn/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/material of this conversation/i)
    // the figure writer adds the example notice itself; one in the title would show twice
    expect(INFOGRAPHIC_GUIDE).toMatch(/app marks the diagram as example data/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/do not write that notice into the title/i)
  })

  it('does not depend on a file format, coordinates or colors and stays short', () => {
    expect(INFOGRAPHIC_GUIDE).not.toMatch(
      /\b(html|pptx|svg|css|slides?|px|pt|emu|coordinates?|colou?rs?|rgb|hex|font)\b/i,
    )
    expect(INFOGRAPHIC_GUIDE).not.toMatch(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/)
    expect(INFOGRAPHIC_GUIDE.length).toBeLessThan(6000)
  })
})

describe('attribution', () => {
  it('pins the classification source to one commit and the two files read', () => {
    expect(INFOGRAPHIC_SOURCE).toEqual({
      repository: 'https://github.com/gongnyang/awesome-ai-infographics',
      commit: 'c79448441b3f1385bfa6dcc67daaff90e6b1b848',
      files: ['SKILL.md', 'references/vocabulary.md'],
      license: 'MIT',
    })
  })

  it('is recorded in NOTICE with the commit, the files and the full MIT text', () => {
    const start = NOTICE.indexOf('Infographic kinds\n')
    expect(start).toBeGreaterThan(0)
    const section = NOTICE.slice(start, start + 4000)
    expect(section).toContain(INFOGRAPHIC_SOURCE.repository)
    expect(section).toContain(INFOGRAPHIC_SOURCE.commit)
    for (const file of INFOGRAPHIC_SOURCE.files) expect(section).toContain(file)
    expect(section).toContain('MIT License')
    expect(section).toContain('Copyright (c) 2026 gongnyang')
    const flat = section.replace(/\s+/g, ' ')
    expect(flat).toContain(
      'Permission is hereby granted, free of charge, to any person obtaining a copy of this software',
    )
    expect(flat).toContain(
      'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.',
    )
    expect(flat).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND')
    expect(flat).toContain(
      'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
    )
  })
})

/** Specifiers a module loads at run time; `import type` and `export type` lines are erased by the compiler. */
function valueImports(source: string): string[] {
  const out: string[] = []
  const statement =
    /^\s*(?:import|export)\s+(type\s+)?(?:\*\s*(?:as\s+\w+\s*)?|\w+\s*,?\s*)?(?:\{[^}]*\}\s*)?from\s*['"]([^'"]+)['"]/gm
  for (const m of source.matchAll(statement)) if (!m[1]) out.push(m[2]!)
  for (const m of source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) out.push(m[1]!)
  for (const m of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!)
  for (const m of source.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!)
  return out
}

/** Every specifier, `import type` included: the folder must not even name a package. */
function allSpecifiers(source: string): string[] {
  return [...source.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!)
}

function moduleFile(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier)
  const hit = [`${base}.ts`, resolve(base, 'index.ts'), base].find((f) => existsSync(f))
  if (!hit) throw new Error(`cannot resolve ${specifier} from ${from}`)
  return hit
}

describe('the browser-only infographics entry', () => {
  it('is exported as its own subpath and not re-exported from the package root', () => {
    expect(PACKAGE.exports['./infographics']).toBe('./src/infographics/index.ts')
    const root = readFileSync(resolve(here, '../src/index.ts'), 'utf8')
    expect(root).not.toMatch(/infographics/)
  })

  it('reaches only relative files of its own folder: no Node module, engine or UI package', () => {
    const folder = dirname(ENTRY)
    const seen = new Set<string>()
    const outsideSpecifiers: string[] = []
    const queue = [ENTRY]
    while (queue.length > 0) {
      const file = queue.pop()!
      if (seen.has(file)) continue
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const specifier of [...valueImports(source), ...allSpecifiers(source)]) {
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
          if (valueImports(source).includes(specifier)) queue.push(moduleFile(file, specifier))
        } else outsideSpecifiers.push(`${specifier} (from ${file})`)
      }
      // no Node global may be touched either
      expect(source, file).not.toMatch(/\b(process|Buffer|__dirname|__filename|require)\b/)
    }
    expect(outsideSpecifiers).toEqual([])
    const outside = [...seen].filter((file) => {
      const path = relative(folder, file)
      return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)
    })
    expect(outside).toEqual([])
    expect(seen.size).toBeGreaterThan(1)
  })

  it('loads without pptx-engine or pptx-render', () => {
    expect(INFOGRAPHIC_KINDS.length).toBe(12)
    expect(loaded).toEqual([])
  })
})
