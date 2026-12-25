// The floating row as the editor shell draws it (design system 5.8): short labels, tools that
// come and go, tools of one width only, the AI circle's progress, and when the row hides.
import { act, useLayoutEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'
import { INPUT_ACCESS_EVENT } from '@genoffice/mobile-bridge/input-access'
import { createTauriMobileTransport } from '@genoffice/mobile-bridge/transport'
import { publishMobileAiRunState } from '../src/renderer/ai/runState'
import { useFloatingReporter, useFloatingSurface, type FloatingReporter } from '../src/renderer/ds'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import {
  EditorShell,
  type EditorQuickActionItem,
  type EditorShellProps,
} from '../src/renderer/shell/EditorShell'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let reporter: FloatingReporter
const noop = () => {}
const client = { transport: createTauriMobileTransport() }

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  act(() => void window.dispatchEvent(new Event('resize')))
}

function answerInputAccess(answer: { screenReader: boolean | null } | null) {
  const g = globalThis as { __TAURI_INTERNALS__?: unknown }
  if (!answer) delete g.__TAURI_INTERNALS__
  else g.__TAURI_INTERNALS__ = { invoke: async () => ({ hardwareKeyboard: null, ...answer }) }
}

beforeEach(() => {
  setWidth(390)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => {
    publishMobileAiRunState({ running: false, queued: 0 })
    root.unmount()
  })
  host.remove()
  answerInputAccess(null)
  vi.restoreAllMocks()
})

function Doc() {
  const ref = useRef<HTMLDivElement>(null)
  reporter = useFloatingReporter()
  useLayoutEffect(() => {
    Object.defineProperty(ref.current!, 'clientHeight', { value: 600 })
    Object.defineProperty(ref.current!, 'scrollHeight', { value: 5000 })
  }, [])
  useFloatingSurface(ref, { selection: 'reported' })
  return <div ref={ref} data-testid="doc" />
}

const fit = (visible: boolean): EditorQuickActionItem => ({
  id: 'fitWidth',
  label: 'Fit to width',
  showLabel: true,
  visible,
  onPress: noop,
})
const read: EditorQuickActionItem = {
  id: 'flowView',
  label: 'Reading view',
  shortLabel: 'Reading',
  showLabel: true,
  onPress: noop,
}
const thumbs: EditorQuickActionItem = {
  id: 'pageThumbs',
  label: 'Page thumbnails',
  only: 'wide',
  onPress: noop,
}
const thumbsRow: EditorQuickActionItem = { ...thumbs, only: 'narrow' }

function draw(overrides: Partial<EditorShellProps> = {}, lang: Lang = 'ko') {
  act(() =>
    root.render(
      <MobileLocaleProvider lang={lang}>
        <EditorShell
          client={client}
          docTitle="memo.docx"
          docFormat="docx"
          saveState="saved"
          mode="view"
          canEdit
          aiEnabled
          quickActions={[]}
          viewTools={[fit(true), read, thumbs]}
          moreItems={[thumbsRow]}
          aiPanelContent={<p>AI panel</p>}
          onBack={noop}
          onEnterEdit={noop}
          onDone={noop}
          onExitEdit={noop}
          onSave={noop}
          onShare={noop}
          onFitToWidth={noop}
          onOpenBackups={noop}
          {...overrides}
        >
          <Doc />
        </EditorShell>
      </MobileLocaleProvider>,
    ),
  )
}

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const visibility = () => host.querySelector('.ds-floating-row')?.getAttribute('data-visibility')
const measured = () =>
  [...host.querySelectorAll('.ds-floating-measure-full > *')].map((el) =>
    el.getAttribute('data-text'),
  )
const scrollOn = () =>
  act(() => {
    const doc = byId('doc')!
    doc.dispatchEvent(new Event('wheel'))
    doc.scrollTop += 400
    doc.dispatchEvent(new Event('scroll'))
  })
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 0))
  })

describe('below 840px', () => {
  it('a short label is the text, the full one the name', () => {
    draw()
    expect(byId('view-tool-flowView')?.textContent).toBe('Reading')
    expect(byId('view-tool-flowView')?.getAttribute('aria-label')).toBe('Reading view')
  })

  it('a tool that is away for a while still counts for the room', () => {
    draw()
    const all = measured()
    expect(all).toEqual(['Fit to width', 'Reading', null])
    draw({ viewTools: [fit(false), read, thumbs] })
    expect(byId('view-tool-fitWidth')).toBeNull()
    expect(measured()).toEqual(all)
  })

  it('leaves out the tools of the wide header and has the narrow rows', () => {
    draw()
    expect(byId('view-tool-pageThumbs')).toBeNull()
    act(() => byId('editor-more-btn')!.click())
    expect(byId('editor-more-pageThumbs')).not.toBeNull()
  })

  it('the AI circle turns while AI answers, and only that one is marked as working', () => {
    draw()
    expect(byId('phone-view-ai-btn')?.hasAttribute('aria-busy')).toBe(false)
    act(() => publishMobileAiRunState({ running: true, queued: 0 }))
    expect(host.querySelectorAll('.ds-floating-tools > [aria-busy="true"]')).toHaveLength(1)
    expect(byId('phone-view-ai-btn')?.getAttribute('aria-label')).toBe(
      translateMobile('ko', 'aiTitle'),
    )
    expect(byId('phone-view-ai-btn')?.querySelector('.ds-spinner')).not.toBeNull()
  })
})

describe('from 840px', () => {
  it('keeps every tool with its full text and no narrow row, and never hides', () => {
    setWidth(1280)
    draw({ viewTools: [fit(false), read, thumbs] })
    const header = byId('editor-header')!
    for (const id of ['fitWidth', 'flowView', 'pageThumbs'])
      expect(header.querySelector(`[data-testid="view-tool-${id}"]`), id).not.toBeNull()
    expect(byId('view-tool-flowView')?.textContent).toBe('Reading view')
    act(() => byId('editor-more-btn')!.click())
    expect(byId('editor-more-pageThumbs')).toBeNull()
    act(() => byId('editor-more-sheet')!.click())
    scrollOn()
    act(() => reporter.selecting(true))
    expect(visibility()).toBe('shown')
  })
})

describe('test ids of the view tools', () => {
  it.each([839, 840])('are the same at %i px, with the item own id or view-tool-<id>', (width) => {
    setWidth(width)
    draw({ viewTools: [read, { ...fit(true), testId: 'own-fit' }] })
    expect(byId('view-tool-flowView')?.getAttribute('aria-label')).toBe('Reading view')
    expect(byId('own-fit')?.getAttribute('aria-label')).toBe('Fit to width')
    expect(byId('view-tool-fitWidth')).toBeNull()
  })
})

describe('short labels', () => {
  it('exist in every language and are never longer than the full names', () => {
    for (const lang of LANGS) {
      for (const key of ['flowView', 'pageView'] as const) {
        const short = translateMobile(lang, `${key}Short`)
        expect(short.trim(), lang).not.toBe('')
        expect(short.length, lang).toBeLessThanOrEqual(translateMobile(lang, key).length)
      }
    }
    expect(translateMobile('ko', 'flowViewShort')).toBe('읽기')
    expect(translateMobile('ko', 'pageViewShort')).toBe('쪽')
  })
})

describe('hiding', () => {
  it('follows the scroll, and the AI circle stays while it answers', () => {
    draw()
    expect(visibility()).toBe('shown')
    scrollOn()
    expect(visibility()).toBe('hidden')
    act(() => publishMobileAiRunState({ running: true, queued: 0 }))
    expect(visibility()).toBe('busy-only')
    act(() => reporter.selecting(true))
    expect(visibility()).toBe('hidden')
  })

  it('AI switched off leaves nothing behind while another run goes on', () => {
    act(() => publishMobileAiRunState({ running: true, queued: 0 }))
    draw({ aiEnabled: false })
    scrollOn()
    expect(visibility()).toBe('hidden')
  })

  it('edit mode never hides and the way back starts shown', () => {
    draw()
    scrollOn()
    draw({ mode: 'edit' })
    expect(visibility()).toBe('shown')
    scrollOn()
    expect(visibility()).toBe('shown')
    draw()
    expect(visibility()).toBe('shown')
  })

  it('an open sheet of the shell freezes it', async () => {
    draw()
    act(() => byId('editor-more-btn')!.click())
    scrollOn()
    expect(visibility()).toBe('shown')
    await act(async () => byId('editor-more-sheet')!.click())
    scrollOn()
    expect(visibility()).toBe('hidden')
    act(() => byId('editor-more-btn')!.click())
    act(() => reporter.blankTap())
    expect(visibility()).toBe('hidden')
  })

  it('asks the device and shows at once when a screen reader comes on', async () => {
    answerInputAccess({ screenReader: false })
    draw()
    await settle()
    scrollOn()
    expect(visibility()).toBe('hidden')
    answerInputAccess({ screenReader: true })
    window.dispatchEvent(new Event(INPUT_ACCESS_EVENT))
    await settle()
    expect(visibility()).toBe('shown')
  })

  it('hidden buttons keep their place in the reading and focus order', () => {
    draw()
    scrollOn()
    for (const id of ['view-tool-flowView', 'phone-view-ai-btn']) {
      const button = byId(id) as HTMLButtonElement
      expect(button.tabIndex).toBe(0)
      expect(button.closest('[hidden], [aria-hidden="true"], [inert]')).toBeNull()
    }
  })
})
