/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'

import { LocaleProvider, tFor } from '../src/renderer/i18n/locale'
import { WorkbookLoadErrorBanner } from '../src/renderer/WorkbookLoadErrorBanner'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperty(window, 'desktopApi', {
    configurable: true,
    value: {
      onLanguageChanged: () => () => undefined,
    },
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function renderBanner(
  props: { reason?: string | null; onRetry: () => void; retrying?: boolean },
  lang: Lang = 'en',
) {
  act(() => {
    root.render(
      createElement(LocaleProvider, {
        key: lang,
        initial: lang,
        children: createElement(WorkbookLoadErrorBanner, props),
      }),
    )
  })
}

describe('WorkbookLoadErrorBanner', () => {
  it('renders localized title, body, and retry button in English and Korean', () => {
    const onRetry = vi.fn()
    renderBanner({ onRetry }, 'en')

    const alert = host.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).toContain(tFor('en', 'appWorkbookLoadFailedTitle'))
    expect(alert?.textContent).toContain(tFor('en', 'appWorkbookLoadFailedBody'))
    const button = host.querySelector('button')
    expect(button?.textContent).toBe(tFor('en', 'appWorkbookLoadRetry'))

    renderBanner({ onRetry }, 'ko')
    expect(host.textContent).toContain(tFor('ko', 'appWorkbookLoadFailedTitle'))
    expect(host.textContent).toContain(tFor('ko', 'appWorkbookLoadFailedBody'))
    expect(host.querySelector('button')?.textContent).toBe(tFor('ko', 'appWorkbookLoadRetry'))
  })

  it('calls onRetry when the user clicks the Retry button', () => {
    const onRetry = vi.fn()
    renderBanner({ onRetry }, 'en')

    const button = host.querySelector('button') as HTMLButtonElement | null
    expect(button).not.toBeNull()
    act(() => {
      button?.click()
    })
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('disables the Retry button while retrying is in progress', () => {
    const onRetry = vi.fn()
    renderBanner({ onRetry, retrying: true }, 'en')

    const button = host.querySelector('button') as HTMLButtonElement | null
    expect(button?.disabled).toBe(true)
    act(() => {
      button?.click()
    })
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('shows the diagnostic reason when provided and omits it when blank', () => {
    renderBanner({ onRetry: vi.fn(), reason: 'ENOSPC: no space left on device' }, 'en')
    expect(host.textContent).toContain('ENOSPC: no space left on device')

    renderBanner({ onRetry: vi.fn(), reason: '   ' }, 'en')
    expect(host.querySelector('[data-testid="workbook-load-error-reason"]')).toBeNull()
  })

  it('uses only CSS theme tokens and never embeds raw hex or rgb colors', () => {
    const source = readFileSync(
      join(__dirname, '../src/renderer/WorkbookLoadErrorBanner.tsx'),
      'utf8',
    )
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/)
    expect(source).toContain('var(--')
  })
})
