import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { StyleDock } from '../src/renderer/components/StyleDock'

vi.mock('../src/renderer/i18n/locale', () => ({
  useI18n: () => ({ lang: 'en', t: (key: string) => key }),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeAll(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  root = null
  container = null
})

async function renderDock(children?: React.ReactNode, onClose = vi.fn()) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(StyleDock, { onClose }, children))
    await Promise.resolve()
  })
  return { host: container, onClose }
}

describe('StyleDock', () => {
  it('shows a title, a labelled 28px close button and calls onClose', async () => {
    const { host, onClose } = await renderDock(createElement('p', null, 'controls'))
    const dock = host.querySelector('aside.hx-dock')!
    expect(dock).toBeTruthy()
    expect(dock.getAttribute('aria-label')).toBe('Style')
    expect(dock.querySelector('.hx-dock-title')?.textContent).toBe('Style')
    const close = dock.querySelector<HTMLButtonElement>('button.hx-dock-close')!
    expect(close.getAttribute('aria-label')).toBe('Close style panel')
    expect(close.querySelector('svg')).toBeTruthy()
    await act(async () => {
      close.click()
      await Promise.resolve()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('renders its children instead of the empty hint when there is a selection', async () => {
    const { host } = await renderDock(createElement('div', { className: 'child' }, 'controls'))
    expect(host.querySelector('.hx-dock-body .child')?.textContent).toBe('controls')
    expect(host.querySelector('.hx-dock-empty')).toBeNull()
  })

  it('stays open with one quiet hint when there is nothing selected', async () => {
    for (const children of [undefined, null]) {
      const { host } = await renderDock(children)
      const empty = host.querySelector('.hx-dock-empty')
      expect(empty?.textContent).toBe('Select something on the slide to change its style')
      expect(host.querySelector('aside.hx-dock')).toBeTruthy()
      await act(async () => {
        root?.unmount()
        await Promise.resolve()
      })
      root = null
      container?.remove()
      container = null
    }
  })

  it('uses only design tokens and the allowed spacing values in its stylesheet', () => {
    const css = readFileSync(
      resolve(__dirname, '../src/renderer/components/slide-panels.css'),
      'utf8',
    )
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\brgba?\(/)
    expect(css).not.toMatch(/\b(?:linear|radial)-gradient\(/)
    expect(css).toContain('width: 250px')
    expect(css).toContain('border-inline-start')
    expect(css).toContain('var(--surface-subtle)')
    expect(css).toContain('@container')
    // the app's styles.css owns the query container, so the dock sheet must not guess it
    expect(css).not.toContain(':has(')
    expect(css).not.toContain('container-type')
    const spacing = [
      ...css.matchAll(/(?:padding|margin|gap|inset-block|inset-inline)[^:]*:\s*([^;]+);/g),
    ]
    const allowed = new Set([
      '0',
      '2px',
      '4px',
      '6px',
      '8px',
      '12px',
      '16px',
      '24px',
      '32px',
      'auto',
    ])
    for (const match of spacing) {
      for (const token of match[1]!.trim().split(/\s+/)) {
        expect(allowed.has(token), `${match[0]} -> ${token}`).toBe(true)
      }
    }
  })
})
