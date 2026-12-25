/**
 * The template picker in the AI panel: the gallery (built-in templates with a
 * cover preview, the user's saved styles, the fonts notice), the selection
 * display above the input, and where both mount in the panel. Picking only
 * changes the document's remembered selection: no AI, no network, no edit.
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'
import { listSlideTemplates } from '@genoffice/pipelines/slides/templates'

// react-konva's node entry requires the native 'canvas' package; nothing here draws
vi.mock('react-konva', () => {
  const stub = () => null
  return {
    Stage: stub,
    Layer: stub,
    Rect: stub,
    Group: stub,
    Transformer: stub,
    Line: stub,
    Arrow: stub,
    Text: stub,
    Ellipse: stub,
    Image: stub,
    Path: stub,
    Circle: stub,
    Arc: stub,
  }
})

import { LocaleProvider } from '../src/renderer/i18n/locale'
import { strings } from '../src/renderer/i18n/strings'
import { TemplateGallery } from '../src/renderer/ai/TemplateGallery'
import { templateDescription } from '../src/renderer/i18n/ai/template-descriptions'
import { clearTemplateCoverCache, templateCoverLang } from '../src/renderer/ai/template-cover'
import {
  createTemplateSelectionState,
  type TemplateSelectionState,
} from '../src/renderer/ai/template-selection-state'
import {
  normalizeTemplateSelection,
  type TemplateSelection,
} from '../src/shared/template-selection'
import { AiPanel } from '../src/renderer/ai/AiPanel'
import { AI_PROVIDERS, type AiSettings } from '../src/shared/ipc'

const TEMPLATES = listSlideTemplates()
type Dict = (typeof strings)['en']
const str = (lang: Lang, key: keyof Dict, params: Record<string, string> = {}): string =>
  Object.entries(params).reduce(
    (text, [k, v]) => text.replace(`{${k}}`, v),
    (strings[lang] as Dict)[key] as string,
  )
const descKey = (id: string) => `aiTplDesc_${id.replace(/-/g, '_')}` as keyof Dict
const schemeKey = (scheme: string) =>
  (scheme === 'light'
    ? 'aiTplSchemeLight'
    : scheme === 'dark'
      ? 'aiTplSchemeDark'
      : 'aiTplSchemeMixed') as keyof Dict

// ── window.slidesApi fake ────────────────────────────────────────────────

/** Calls a pick or a preview may make; anything else would reach the document, the AI or the network */
const PICKER_CALLS = new Set([
  'getTemplateSelection',
  'setTemplateSelection',
  'loadStyleTemplate',
  'listStyleTemplates',
  'renderTemplatePreview',
  'openTemplateFontsFolder',
  'privateFontFaces',
  'privateFontData',
  'onLanguageChanged',
  // the default fonts line: reads Settings › General, and its "Change" opens Settings
  'getAiDefaultFonts',
  'openFontSettings',
])

interface Fake {
  api: Record<string, ReturnType<typeof vi.fn>>
  touched: Set<string>
  saved: Array<{ name: string; topic: string; createdAt: string }>
  stored: () => TemplateSelection | null
}

let fake: Fake

function installSlidesApi(opts: { saved?: Fake['saved'] } = {}): Fake {
  let stored: TemplateSelection | null = null
  let clock = 1
  const saved = opts.saved ?? []
  const api: Record<string, ReturnType<typeof vi.fn>> = {
    getTemplateSelection: vi.fn(async () => stored),
    setTemplateSelection: vi.fn(async (input: unknown) => {
      stored =
        input === null
          ? null
          : (normalizeTemplateSelection(
              input as Parameters<typeof normalizeTemplateSelection>[0],
              ++clock,
            ) ?? stored)
      return stored
    }),
    loadStyleTemplate: vi.fn(async (name: string) => ({
      ok: saved.some((s) => s.name === name),
    })),
    listStyleTemplates: vi.fn(async () => saved),
    renderTemplatePreview: vi.fn(async () => null),
    openTemplateFontsFolder: vi.fn(async () => true),
    privateFontFaces: vi.fn(async () => []),
    privateFontData: vi.fn(async () => null),
    onLanguageChanged: vi.fn(() => () => {}),
    // the panel's own wiring (not the picker's)
    beginHistoryBatch: vi.fn(async () => false),
    endHistoryBatch: vi.fn(async () => null),
    aiLogRunFailure: vi.fn(async () => undefined),
  }
  const touched = new Set<string>()
  const proxy = new Proxy(api, {
    get(target, key) {
      if (typeof key === 'string') touched.add(key)
      return target[key as string]
    },
  })
  Object.defineProperty(window, 'slidesApi', { configurable: true, value: proxy })
  return { api, touched, saved, stored: () => stored }
}

/** A selection state of its own over the fake, so tests do not share the app's singleton */
function freshState(): TemplateSelectionState {
  return createTemplateSelectionState({
    getTemplateSelection: async () => window.slidesApi.getTemplateSelection(),
    setTemplateSelection: async (s) => window.slidesApi.setTemplateSelection(s),
    loadStyleTemplate: async (name) => window.slidesApi.loadStyleTemplate(name),
  })
}

// ── mounting ─────────────────────────────────────────────────────────────

const mounted: Array<{ root: Root; container: HTMLElement }> = []

function mount(element: ReactElement, lang: Lang = 'en'): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(createElement(LocaleProvider, { initial: lang, children: element })))
  mounted.push({ root, container })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

const builtinCards = (root: ParentNode) => [
  ...root.querySelectorAll<HTMLButtonElement>('.ai-tpl-group-builtin .ai-tpl-card'),
]
const savedCards = (root: ParentNode) => [
  ...root.querySelectorAll<HTMLButtonElement>('.ai-tpl-group-saved .ai-tpl-card'),
]
const chip = (root: ParentNode) => root.querySelector<HTMLButtonElement>('.ai-tpl-chip-main')

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  clearTemplateCoverCache()
  fake = installSlidesApi()
  Object.defineProperty(window, 'projectApi', { configurable: true, value: undefined })
  Object.defineProperty(window, 'desktop', {
    configurable: true,
    value: { readAttachmentImage: vi.fn(async () => ({ ok: false })) },
  })
})

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  vi.unstubAllGlobals()
})

// ── gallery ──────────────────────────────────────────────────────────────

const gallery = (root: ParentNode = document) => root.querySelector<HTMLElement>('[role="dialog"]')
const apply = (root: ParentNode) => root.querySelector<HTMLButtonElement>('[data-template-apply]')
const search = (root: ParentNode) => root.querySelector<HTMLInputElement>('[data-template-search]')!
const focusedCandidate = (root: ParentNode) =>
  root.querySelector<HTMLElement>('[data-preview-template]')!
const roleButton = (root: ParentNode, role: string) =>
  root.querySelector('[data-template-role="' + role + '"]')
const preview = (root: ParentNode) => root.querySelector<HTMLElement>('.ai-tpl-active-preview')!
const selectFilter = (root: ParentNode, filter: string) =>
  click(root.querySelector('[data-template-filter="' + filter + '"]'))

async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const setValue = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await flush()
}

async function key(el: Element, key: string, shiftKey = false, ctrlKey = false) {
  await act(async () => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey, ctrlKey, bubbles: true, cancelable: true }),
    )
  })
  await flush()
}

function pickGallery(state = freshState(), lang: Lang = 'en') {
  return mount(createElement(TemplateGallery, { state }), lang)
}

const readySlide = { id: 'page', widthPx: 1600, heightPx: 900, nodes: [] }

describe('template gallery', () => {
  it('lists all built-in styles in catalog order and retains localized legacy labels', async () => {
    const root = pickGallery(undefined, 'ko')
    await flush()
    const cards = builtinCards(root)
    expect(cards).toHaveLength(63)
    expect(cards.map((card) => card.dataset.templateId)).toEqual(TEMPLATES.map(({ id }) => id))
    expect(root.querySelector('.ai-tpl-result-count')?.textContent).toBe('템플릿 63개')
    cards.forEach((card, index) => {
      const template = TEMPLATES[index]!
      const name = document.getElementById(card.getAttribute('aria-labelledby')!)!
      const [description, brightness] = card.getAttribute('aria-describedby')!.split(' ')
      expect(name.textContent).toBe(template.name)
      expect(card.type).toBe('button')
      expect(document.getElementById(brightness!)!.textContent).toBe(
        str('ko', schemeKey(template.scheme)),
      )
      expect(card.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe(
        str('ko', 'aiTplPreviewAlt', { name: template.name }),
      )
      const key = descKey(template.id)
      if (Object.hasOwn(strings.zh, key))
        expect(document.getElementById(description!)!.textContent).toBe(str('ko', key))
      else expect(document.getElementById(description!)!.textContent).not.toBe(template.description)
    })
  })

  it('provides localized non-fallback descriptions for all 63 styles in each supported language', () => {
    for (const lang of Object.keys(strings) as Lang[]) {
      const descriptions = TEMPLATES.map((template) =>
        templateDescription(template, lang, (key, params) =>
          str(lang, key, params as Record<string, string>),
        ),
      )
      expect(new Set(descriptions).size).toBe(63)
      expect(descriptions.every((description) => !!description)).toBe(true)
      if (lang !== 'en')
        descriptions.forEach((description, i) =>
          expect(description).not.toBe(TEMPLATES[i]!.description),
        )
    }
  })

  it('combines search and single-purpose filtering and clears an empty result', async () => {
    fake = installSlidesApi({
      saved: [{ name: 'Coral Field Notes', topic: 'Autumn', createdAt: '' }],
    })
    const root = pickGallery()
    await flush()
    await type(search(root), 'coral')
    expect(builtinCards(root).map((card) => card.dataset.templateId)).toContain('coral')
    expect(savedCards(root)).toHaveLength(1)
    await selectFilter(root, 'report')
    expect(savedCards(root)).toHaveLength(0)
    expect(
      builtinCards(root).every((card) =>
        TEMPLATES.find((template) => template.id === card.dataset.templateId)?.useCases?.includes(
          'report',
        ),
      ),
    ).toBe(true)
    await type(search(root), '___no such style___')
    expect(builtinCards(root)).toHaveLength(0)
    expect(root.querySelector('.ai-tpl-detail')?.hasAttribute('data-preview-template')).toBe(false)
    expect(apply(root)?.disabled).toBe(true)
    await click(
      [...root.querySelectorAll('button')].find(
        (item) => item.textContent === str('en', 'aiTplClearSearch'),
      ),
    )
    expect(search(root).value).toBe('')
    expect(builtinCards(root)).toHaveLength(63)
    expect(savedCards(root)).toHaveLength(1)
  })

  it('searches localized descriptions and moves the preview to the first remaining candidate', async () => {
    const root = pickGallery(undefined, 'ko')
    await flush()
    await click(builtinCards(root)[1])
    const expected = TEMPLATES.find(({ id }) => id === 'design-diversity-ppt-glassmorphism')!
    await type(search(root), '투명한 렌즈')
    expect(builtinCards(root).map((card) => card.dataset.templateId)).toEqual([expected.id])
    expect(focusedCandidate(root).dataset.previewTemplate).toBe(expected.id)
    await selectFilter(root, 'all')
    await type(search(root), '')
    expect(focusedCandidate(root).dataset.previewTemplate).toBe(expected.id)
  })

  it('browses a keyboard-activated candidate without remembering it until confirmation', async () => {
    const state = freshState()
    const root = pickGallery(state)
    await flush()
    const card = builtinCards(root)[4]!
    card.focus()
    expect(document.activeElement).toBe(card)
    await click(card)
    expect(card.getAttribute('aria-pressed')).toBe('true')
    expect(focusedCandidate(root).dataset.previewTemplate).toBe(TEMPLATES[4]!.id)
    expect(fake.api.setTemplateSelection).not.toHaveBeenCalled()
    expect(state.current()).toBeNull()
    await click(apply(root))
    expect(fake.stored()?.key).toBe(TEMPLATES[4]!.id)
    expect([...fake.touched].filter((method) => !PICKER_CALLS.has(method))).toEqual([])
  })

  it('disambiguates a saved style from a built-in style with the same name', async () => {
    const name = TEMPLATES[0]!.name
    const createdAt = '2026-03-05T10:00:00.000Z'
    fake = installSlidesApi({ saved: [{ name, topic: 'Review notes', createdAt }] })
    const state = freshState()
    await state.select('saved', name)
    const root = pickGallery(state)
    await flush()
    expect(focusedCandidate(root).dataset.previewKind).toBe('saved')
    expect(focusedCandidate(root).textContent).toContain('Review notes')
    expect(focusedCandidate(root).textContent).toContain(
      str('en', 'aiTplSavedOn', { date: new Date(createdAt).toLocaleDateString('en-US') }),
    )
    expect(focusedCandidate(root).querySelector('[role="img"]')).toBeNull()
    await type(search(root), name)
    expect(savedCards(root)).toHaveLength(1)
    await click(builtinCards(root).find((card) => card.dataset.templateId === TEMPLATES[0]!.id))
    await click(apply(root))
    expect(state.current()).toMatchObject({ kind: 'builtin', key: TEMPLATES[0]!.id })
    await click(savedCards(root)[0])
    await click(apply(root))
    expect(state.current()).toMatchObject({ kind: 'saved', key: name })
  })

  it('waits for a remembered saved style row before allowing confirmation', async () => {
    const entry = { name: 'My pending style', topic: 'Quarterly numbers', createdAt: '' }
    fake = installSlidesApi({ saved: [entry] })
    const state = freshState()
    await state.select('saved', entry.name)
    let release = (_value: (typeof entry)[]) => {}
    fake.api.listStyleTemplates.mockImplementation(
      () => new Promise((resolve) => (release = resolve)),
    )
    const root = pickGallery(state)
    await flush()
    expect(apply(root)?.disabled).toBe(true)
    expect(root.querySelector('.ai-tpl-detail')?.hasAttribute('data-preview-template')).toBe(false)
    await act(async () => release([entry]))
    await flush()
    expect(focusedCandidate(root).dataset.previewKind).toBe('saved')
    expect(focusedCandidate(root).dataset.previewTemplate).toBe(entry.name)
    expect(apply(root)?.disabled).toBe(false)
  })

  it('requests only the current detail samples and visible covers in the sample language', async () => {
    let showCard = () => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly callback: IntersectionObserverCallback) {}
        observe(element: HTMLElement) {
          if (element.querySelector('[data-template-id="' + TEMPLATES[5]!.id + '"]')) {
            showCard = () =>
              this.callback(
                [{ isIntersecting: true }] as IntersectionObserverEntry[],
                this as unknown as IntersectionObserver,
              )
          }
        }
        disconnect() {}
      },
    )
    fake.api.renderTemplatePreview.mockResolvedValue(readySlide)
    const root = pickGallery(undefined, 'ko')
    await flush()
    expect(fake.api.renderTemplatePreview.mock.calls).toEqual(
      ['cover', 'body', 'analysis'].map((role) => [TEMPLATES[0]!.id, 'ko', role]),
    )
    await act(async () => showCard())
    expect(fake.api.renderTemplatePreview).toHaveBeenCalledWith(TEMPLATES[5]!.id, 'ko', 'cover')
    expect(fake.api.renderTemplatePreview).toHaveBeenCalledTimes(4)
    await click(roleButton(root, 'analysis'))
    expect(preview(root).dataset.previewRole).toBe('analysis')
    expect(roleButton(root, 'analysis')?.textContent).toContain(
      TEMPLATES[0]!.sampleAnalysis?.kind === 'diagram'
        ? str('ko', 'aiTplRoleDiagram')
        : str('ko', 'aiTplRoleTable'),
    )
    expect(fake.api.renderTemplatePreview).toHaveBeenCalledTimes(4)
    expect(
      (Object.keys(strings) as Lang[]).every(
        (lang) => templateCoverLang(lang) === (lang === 'ko' ? 'ko' : 'en'),
      ),
    ).toBe(true)
  })

  it('keeps the latest candidate when an old render finishes and retries failures for the active sample', async () => {
    let release = (_value: unknown) => {}
    fake.api.renderTemplatePreview.mockImplementation((id, _lang, role) =>
      id === TEMPLATES[0]!.id && role === 'cover'
        ? new Promise((resolve) => (release = resolve))
        : Promise.resolve(null),
    )
    const root = pickGallery()
    await flush()
    await click(builtinCards(root)[1])
    await click(roleButton(root, 'body'))
    expect(preview(root).querySelector('[data-preview-state="error"]')).not.toBeNull()
    await act(async () => release(readySlide))
    await flush()
    expect(focusedCandidate(root).dataset.previewTemplate).toBe(TEMPLATES[1]!.id)
    expect(preview(root).dataset.previewRole).toBe('body')
    expect(preview(root).querySelector('[data-preview-state="error"]')).not.toBeNull()
    fake.api.renderTemplatePreview.mockResolvedValue(readySlide)
    await click(preview(root).querySelector('button'))
    expect(fake.api.renderTemplatePreview).toHaveBeenLastCalledWith(TEMPLATES[1]!.id, 'en', 'body')
    expect(preview(root).querySelector('[data-preview-state="ready"]')).not.toBeNull()
    expect(roleButton(root, 'body')?.querySelector('[data-preview-state="ready"]')).not.toBeNull()
  })

  it('shows and retries a null or rejected save without replacing the applied style', async () => {
    const state = freshState()
    await state.select('builtin', TEMPLATES[0]!.id)
    await state.addRequest('keep the requests')
    const before = state.current()
    const onPicked = vi.fn()
    const root = mount(createElement(TemplateGallery, { state, onPicked }))
    await flush()
    await click(builtinCards(root)[1])
    fake.api.setTemplateSelection
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('unavailable'))
    for (let i = 0; i < 2; i++) {
      await click(apply(root))
      expect(state.current()).toBe(before)
      expect(focusedCandidate(root).dataset.previewTemplate).toBe(TEMPLATES[1]!.id)
      expect(root.querySelector('[role="alert"]')?.textContent).toBe(str('en', 'aiTplApplyError'))
      expect(onPicked).not.toHaveBeenCalled()
    }
    await click(apply(root))
    expect(state.current()).toMatchObject({ key: TEMPLATES[1]!.id, adjustments: [] })
    expect(onPicked).toHaveBeenCalledWith(true)
  })

  it('keeps the selected design adjustments on reconfirmation and supports both font tools', async () => {
    fake.api.getAiDefaultFonts = vi.fn(async () => ({
      mode: 'sans',
      sans: 'Pretendard',
      serif: 'Noto Serif KR',
    }))
    fake.api.openFontSettings = vi.fn(async () => undefined)
    const state = freshState()
    await state.select('builtin', TEMPLATES[0]!.id)
    await state.addRequest('keep the requests')
    fake.api.setTemplateSelection.mockClear()
    const root = pickGallery(state)
    await flush()
    const footer = root.querySelector('.ai-tpl-foot')!
    expect(footer.textContent).toContain(str('en', 'aiTplFontsNotice'))
    expect(footer.textContent).toContain(str('en', 'aiTplFontsTemplate'))
    await click(
      [...footer.querySelectorAll('button')].find(
        (button) => button.textContent === str('en', 'aiTplFontsChange'),
      ),
    )
    await click(
      [...footer.querySelectorAll('button')].find(
        (button) => button.textContent === str('en', 'aiTplOpenFonts'),
      ),
    )
    await click(apply(root))
    expect(fake.api.openFontSettings).toHaveBeenCalledOnce()
    expect(fake.api.openTemplateFontsFolder).toHaveBeenCalledOnce()
    expect(fake.api.setTemplateSelection).not.toHaveBeenCalled()
    expect(state.current()?.adjustments).toEqual(['keep the requests'])
  })
})

const settings: AiSettings = {
  provider: 'anthropic',
  providers: Object.fromEntries(
    AI_PROVIDERS.map((p) => [p.id, { apiKey: '', model: p.defaultModel }]),
  ) as AiSettings['providers'],
}

function panelProps(overrides: Record<string, unknown> = {}) {
  return {
    slides: [],
    current: 0,
    selectedIds: [],
    images: new Map<string, HTMLImageElement>(),
    applySlide: vi.fn(),
    applyDeck: vi.fn(),
    fitWidthPx: 960,
    settings,
    open: true,
    onExpand: () => {},
    onCollapse: () => {},
    ...overrides,
  }
}

describe('AI panel template entry points', () => {
  it('shows four representative designs and opens the same modal from all templates, card and chip', async () => {
    const root = mount(createElement(AiPanel, panelProps({ deckEmpty: true })))
    await flush()
    const empty = root.querySelector('.ai-chat-empty')!
    expect(empty.textContent).toContain(str('en', 'aiEmptyGenTitle'))
    expect(empty.querySelectorAll('.ai-starter').length).toBeGreaterThan(0)
    expect(builtinCards(empty)).toHaveLength(4)
    expect(builtinCards(empty)[0]!.dataset.templateId).toBe('research-talk')
    const browse = empty.querySelector<HTMLButtonElement>('[data-template-browse]')!
    await click(browse)
    const modal = gallery()!
    expect(builtinCards(modal)).toHaveLength(63)
    expect(document.activeElement).toBe(search(modal))
    const close = modal.querySelector<HTMLButtonElement>('.ai-tpl-dialog-close')!
    const useStyle = apply(modal)!
    await key(search(modal), 'Escape')
    expect(gallery()).toBeNull()
    expect(document.activeElement).toBe(browse)
    await click(builtinCards(empty)[1])
    expect(focusedCandidate(gallery()!).dataset.previewTemplate).toBe(
      builtinCards(empty)[1]!.dataset.templateId,
    )
    await click(gallery()!.querySelector('.ai-tpl-dialog-close'))
    expect(document.activeElement).toBe(builtinCards(empty)[1])
    await click(chip(root))
    const reopened = gallery()!
    expect(reopened).not.toBe(modal)
    expect(chip(root)!.getAttribute('aria-expanded')).toBe('true')
    const reopenedClose = reopened.querySelector<HTMLButtonElement>('.ai-tpl-dialog-close')!
    const reopenedApply = apply(reopened)!
    reopenedApply.focus()
    await key(reopenedApply, 'Tab')
    expect(document.activeElement).toBe(reopenedClose)
    await key(reopenedClose, 'Tab', true)
    expect(document.activeElement).toBe(reopenedApply)
    expect(close.isConnected).toBe(false)
    expect(useStyle.isConnected).toBe(false)
    expect(fake.api.setTemplateSelection).not.toHaveBeenCalled()
  })

  it('keeps gallery keyboard events out of the deck shortcuts while Escape closes the dialog', async () => {
    const root = mount(createElement(AiPanel, panelProps({ deckEmpty: false })))
    await flush()
    await click(chip(root))
    const active = builtinCards(gallery()!)[0]!
    active.focus()
    const shortcuts = vi.fn()
    window.addEventListener('keydown', shortcuts)
    try {
      await key(active, 'Delete')
      await key(search(gallery()!), 'm', false, true)
      await key(active, 'z', false, true)
      expect(shortcuts).not.toHaveBeenCalled()
      await key(active, 'Escape')
      expect(gallery()).toBeNull()
    } finally {
      window.removeEventListener('keydown', shortcuts)
    }
  })

  it('applies from the chip, returns to the same draft and attachment, and does not edit the deck', async () => {
    const pickAttachments = vi.fn(async () => ({
      accepted: [{ path: 'F:/test/notes.txt', name: 'notes.txt', ext: 'txt', sizeBytes: 6 }],
      rejected: [],
    }))
    Object.defineProperty(window, 'desktop', {
      configurable: true,
      value: { ...window.desktop, pickAttachments },
    })
    const props = panelProps({ deckEmpty: false })
    const root = mount(createElement(AiPanel, props))
    await flush()
    expect(root.querySelector('.ai-tpl-gallery-start')).toBeNull()
    expect(gallery()).toBeNull()
    const draft = root.querySelector<HTMLTextAreaElement>('[data-slides-ai-input]')!
    await type(draft, 'A draft question')
    await click(root.querySelector('.ai-attach-menu-btn'))
    await click(root.querySelector('[data-source="pc"]'))
    expect(root.querySelector('.ai-attachments')?.textContent).toContain('notes.txt')
    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[4])
    expect(chip(root)!.textContent).toBe(str('en', 'aiTplChipPick'))
    await click(apply(modal))
    expect(gallery()).toBeNull()
    expect(chip(root)!.textContent).toBe(TEMPLATES[4]!.name)
    expect(draft.value).toBe('A draft question')
    expect(root.querySelector('.ai-attachments')?.textContent).toContain('notes.txt')
    expect(document.activeElement).toBe(draft)
    expect(root.textContent).toContain(str('en', 'aiTplAppliesToNew'))
    expect(props.applyDeck).not.toHaveBeenCalled()
    expect(props.applySlide).not.toHaveBeenCalled()
    await click(root.querySelector('[aria-label="' + str('en', 'aiTplChipRemove') + '"]'))
    expect(fake.stored()).toBeNull()
    expect(chip(root)!.textContent).toBe(str('en', 'aiTplChipPick'))
  })

  it.each([false, true])(
    'hydrates an applied style without replacing a deliberate browse (%s)',
    async (browse) => {
      let release = (_value: TemplateSelection) => {}
      fake.api.getTemplateSelection.mockImplementationOnce(
        () => new Promise((resolve) => (release = resolve)),
      )
      const root = mount(createElement(AiPanel, panelProps({ deckEmpty: false })))
      await flush()
      const draft = root.querySelector<HTMLTextAreaElement>('[data-slides-ai-input]')!
      await type(draft, 'Draft while loading')
      await click(chip(root))
      const modal = gallery()!
      if (browse) await click(builtinCards(modal)[4])
      expect(apply(modal)?.disabled).toBe(true)
      if (!browse)
        expect(modal.querySelector('.ai-tpl-detail')?.hasAttribute('data-preview-template')).toBe(
          false,
        )
      await act(async () =>
        release({
          kind: 'builtin',
          key: TEMPLATES[2]!.id,
          adjustments: ['existing adjustment'],
          updatedAt: 1,
        }),
      )
      await flush()
      expect(apply(modal)?.disabled).toBe(false)
      expect(focusedCandidate(modal).dataset.previewTemplate).toBe(TEMPLATES[browse ? 4 : 2]!.id)
      expect(chip(root)?.textContent).toBe(TEMPLATES[2]!.name)
      expect(root.textContent).toContain(str('en', 'aiTplAdjustMark'))
      expect(draft.value).toBe('Draft while loading')
      expect(fake.api.setTemplateSelection).not.toHaveBeenCalled()
      if (!browse) {
        await click(apply(modal))
        expect(fake.api.setTemplateSelection).not.toHaveBeenCalled()
        expect(root.textContent).toContain(str('en', 'aiTplAdjustMark'))
      }
    },
  )

  it('returns a drifting keyboard focus to the modal', async () => {
    const root = mount(createElement(AiPanel, panelProps({ deckEmpty: false })))
    await flush()
    const draft = root.querySelector<HTMLTextAreaElement>('[data-slides-ai-input]')!
    await click(chip(root))
    const modal = gallery()!
    draft.focus()
    expect(document.activeElement).toBe(draft)
    await key(draft, 'Tab')
    expect(document.activeElement).toBe(modal.querySelector('.ai-tpl-dialog-close'))
  })

  it('ignores a late confirmation from the previous document when the panel remounts', async () => {
    const root = mount(createElement(AiPanel, panelProps({ deckEmpty: false })))
    await flush()
    const harness = mounted[mounted.length - 1]!
    let complete = (_value: TemplateSelection) => {}
    fake.api.setTemplateSelection.mockImplementationOnce(
      () => new Promise((resolve) => (complete = resolve)),
    )
    await click(chip(root))
    await click(builtinCards(gallery()!)[1])
    await click(apply(gallery()!))
    const next = installSlidesApi()
    next.api.getTemplateSelection.mockResolvedValue({
      kind: 'builtin',
      key: TEMPLATES[2]!.id,
      adjustments: [],
      updatedAt: 1,
    })
    act(() =>
      harness.root.render(
        createElement(LocaleProvider, {
          initial: 'en',
          children: createElement(AiPanel, { ...panelProps({ deckEmpty: false }), key: 'second' }),
        }),
      ),
    )
    await flush()
    expect(chip(root)!.textContent).toBe(TEMPLATES[2]!.name)
    await act(async () =>
      complete({ kind: 'builtin', key: TEMPLATES[1]!.id, adjustments: [], updatedAt: 2 }),
    )
    expect(chip(root)!.textContent).toBe(TEMPLATES[2]!.name)
    expect(gallery()).toBeNull()
  })
})
