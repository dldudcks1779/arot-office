// The shared mobile-* look (docs/plans/mobile-v1/DSN.md): contrast of the tokens that carry a
// state, measured from the theme values, and the token use of the shared rules.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const renderer = resolve(here, '../src/renderer')
const read = (path: string): string =>
  readFileSync(path, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')

const uiTokens = read(resolve(here, '../../../packages/ui/src/tokens.css'))
const mobileTokens = read(resolve(renderer, 'styles/m-tokens.css'))

function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`no ${selector} block`)
  return css.slice(start, css.indexOf('\n}', start))
}

function variables(text: string): Map<string, string> {
  return new Map([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

const light = new Map([
  ...variables(block(uiTokens, ':root')),
  ...variables(block(mobileTokens, ':root')),
])
const dark = new Map([
  ...light,
  ...variables(block(uiTokens, "[data-theme='dark']")),
  ...variables(block(mobileTokens, ":root[data-theme='dark']")),
])

function hex(theme: Map<string, string>, name: string): string {
  let value = theme.get(name) ?? ''
  for (let ref = /^var\((--[\w-]+)\)$/.exec(value); ref; ref = /^var\((--[\w-]+)\)$/.exec(value)) {
    value = theme.get(ref[1]) ?? ''
  }
  if (/^#[\da-f]{3}$/i.test(value)) value = `#${[...value.slice(1)].map((c) => c + c).join('')}`
  if (!/^#[\da-f]{6}$/i.test(value)) throw new Error(`${name} is not a plain color: ${value}`)
  return value
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const v = parseInt(color.slice(at, at + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(theme: Map<string, string>, a: string, b: string): number {
  const [hi, lo] = [luminance(hex(theme, a)), luminance(hex(theme, b))].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const SURFACES = ['--surface', '--surface-subtle', '--chrome-bg']

it('the system dark mode sets the same mobile colors as the dark theme', () => {
  const system = block(mobileTokens, ":root:not([data-theme='light']):not([data-theme='dark'])")
  expect(variables(system)).toEqual(variables(block(mobileTokens, ":root[data-theme='dark']")))
})

describe.each([
  ['light', light],
  ['dark', dark],
] as const)('state contrast, %s', (_name, theme) => {
  it.each(['--m-selected-ring', '--m-selected-border', '--m-primary', '--m-control-edge'])(
    '%s is at least 3:1 on every chrome surface',
    (token) => {
      for (const surface of SURFACES) {
        expect(contrast(theme, token, surface), surface).toBeGreaterThanOrEqual(3)
      }
    },
  )

  it('what sits inside a filled control stays visible', () => {
    expect(contrast(theme, '--m-on-primary', '--m-primary')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(theme, '--m-selected-fg', '--m-selected-bg')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(theme, '--m-selected-border', '--m-selected-bg')).toBeGreaterThanOrEqual(3)
    // switch off: the thumb on its track
    expect(contrast(theme, '--m-control-edge', '--bg-hover-strong')).toBeGreaterThanOrEqual(3)
  })
})

describe('shared rules', () => {
  const rule = (file: string, selector: string): string =>
    block(read(join(renderer, file)), `\n${selector}`)

  it('the main action and the switch use the primary token', () => {
    expect(rule('styles/m-layout.css', '.mobile-btn-primary')).toContain('var(--m-primary)')
    expect(rule('styles/m-settings.css', '.mobile-switch:checked::before')).toContain(
      'var(--m-primary)',
    )
    expect(rule('shell/shell.css', '.mobile-toast')).toContain('var(--m-primary)')
  })

  it('controls keep the token heights and the press area', () => {
    expect(rule('styles/m-layout.css', '.mobile-touch-btn')).toContain('min-height: var(--m-btn-h)')
    expect(rule('styles/m-settings.css', '.mobile-input')).toContain(
      'min-height: var(--m-control-h)',
    )
    expect(rule('shell/hwp-sheets.css', '.mobile-choice-btn')).toContain(
      'min-height: var(--m-control-h)',
    )
    const toggle = rule('styles/m-settings.css', '.mobile-switch')
    expect(toggle).toContain('width: var(--m-hit)')
    expect(toggle).toContain('height: var(--m-hit)')
  })

  it('buttons change within the fast motion token and do not shrink under reduced motion', () => {
    expect(block(mobileTokens, '\nbutton')).toContain('transition-duration: var(--m-motion-fast)')
    expect(mobileTokens).toMatch(
      /@media \(prefers-reduced-motion: no-preference\) \{\s*button:active:not\(:disabled\) \{\s*transform:/,
    )
    expect(mobileTokens.match(/transform: scale/g)).toHaveLength(1)
  })

  it('the unused filter pill is gone', () => {
    for (const dir of ['styles', 'shell']) {
      for (const name of readdirSync(join(renderer, dir)).filter((n) => n.endsWith('.css'))) {
        expect(read(join(renderer, dir, name)), name).not.toContain('mobile-filter-pill')
      }
    }
  })
})
