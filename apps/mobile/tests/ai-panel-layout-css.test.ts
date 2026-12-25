// AI panel layout guard. jsdom cannot measure layout, so this reads the CSS sources and checks
// the rules that keep the composer visible: the panel is a flexible fill (not height: 100%) under
// the tablet dock's title row, the dock lifts above the keyboard with --m-kb, only the message
// list shrinks (down to a least height, then the panel scrolls), and the phone sheet body
// hands its height to the panel.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const renderer = resolve(here, '../src/renderer')

function css(rel: string): string {
  // Drop comments so a rule mentioned in prose is not mistaken for a declaration.
  return readFileSync(resolve(renderer, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Declarations of every block whose selector list equals `selector` exactly, joined. */
function block(source: string, selector: string): string {
  const out: string[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m[1].trim().replace(/\s+/g, ' ') === selector) out.push(m[2])
  }
  return out.join('\n')
}

function decl(body: string, prop: string): string | undefined {
  const re = new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+);`, 'g')
  let last: string | undefined
  for (let m = re.exec(body); m; m = re.exec(body)) last = m[1].trim().replace(/\s+/g, ' ')
  return last
}

const aiCss = css('styles/m-ai.css')
const shellCss = css('shell/shell.css')

describe('AI panel layout CSS', () => {
  it('the panel is a flexible fill, never height: 100%', () => {
    const panel = block(aiCss, '.mobile-ai-panel')
    expect(panel).not.toBe('')
    expect(decl(panel, 'height')).toBeUndefined()
    expect(decl(panel, 'flex')).toMatch(/^1 1/)
  })

  it('the tablet dock gives the panel only the height left under its title row', () => {
    const fill = block(shellCss, '.mobile-tablet-ai-dock > .mobile-ai-panel')
    expect(decl(fill, 'flex')).toMatch(/^1 1/)
    expect(decl(fill, 'min-height')).toBe('0')
    const header = block(shellCss, '.mobile-tablet-ai-dock > .mobile-sheet-header')
    expect(decl(header, 'flex-shrink')).toBe('0')
  })

  it('the tablet dock lifts its bottom above the keyboard with --m-kb', () => {
    const dock = block(shellCss, '.mobile-tablet-ai-dock')
    expect(decl(dock, 'padding-bottom')).toMatch(/var\(--m-kb\)/)
    expect(decl(dock, 'min-height')).toBe('0')
  })

  it('only the message list shrinks and scrolls, down to its least height; the composer keeps its height', () => {
    expect(decl(block(aiCss, '.mobile-ai-panel > *'), 'flex-shrink')).toBe('0')
    const panel = block(aiCss, '.mobile-ai-panel')
    expect(decl(panel, '--m-ai-messages-min-height')).toMatch(/^\d+px$/)
    expect(decl(panel, 'overflow-y')).toBe('auto')
    const messages = block(aiCss, '.mobile-ai-messages')
    expect(decl(messages, 'min-height')).toBe('var(--m-ai-messages-min-height)')
    expect(decl(messages, 'overflow-y')).toBe('auto')
    expect(decl(messages, 'flex')).toMatch(/^1 1/)
    const composer = block(aiCss, '.mobile-ai-composer')
    expect(decl(composer, 'flex-shrink')).toBe('0')
    expect(decl(composer, 'position')).toBe('sticky')
    expect(decl(composer, 'bottom')).toBe('0')
    // opaque, so the list scrolling under the pinned composer does not show through
    expect(decl(composer, 'background')).toBe('var(--ai-composer-bg)')
  })

  it('the phone sheet body hands its height to the panel', () => {
    const body = block(aiCss, '.mobile-sheet-body:has(> .mobile-ai-panel)')
    expect(decl(body, 'display')).toBe('flex')
    expect(decl(body, 'flex-direction')).toBe('column')
    expect(decl(block(aiCss, '.mobile-sheet-body > .mobile-ai-panel'), 'min-height')).toBe('0')
  })
})
