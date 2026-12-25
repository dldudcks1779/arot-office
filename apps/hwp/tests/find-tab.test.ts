/** @vitest-environment jsdom */
// FindTab UI, virtualization, filters, replace actions, stale banner, and 22-language i18n shard.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { LANGS } from '@genoffice/i18n'
import type {
  FindMatch,
  FindOptions,
  FindReplaceResult,
  FindReplaceSelection,
  FindResult,
  RevealFindResult,
} from '../studio-plugin/find.mjs'
import { findStrings } from '../src/renderer/i18n/find'
import { LocaleProvider } from '../src/renderer/i18n/locale'
import {
  FIND_ROW_HEIGHT,
  FindTab,
  type FindTabBridge,
  type FindTabProps,
} from '../src/renderer/workpane/FindTab'
import type { HwpApi } from '../src/shared/ipc'

function makeMatch(index: number, overrides: Partial<FindMatch> = {}): FindMatch {
  return {
    index,
    kind: 'body',
    sec: 0,
    para: index,
    offset: 4,
    length: 5,
    matchText: 'Alpha',
    beforeText: `row ${index} `,
    afterText: ' trailing',
    page: Math.floor(index / 10) + 1,
    ...overrides,
  }
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  proto?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
  proto?.set?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function createFakeBridge(overrides: Partial<FindTabBridge> = {}): {
  bridge: FindTabBridge
  findMatches: ReturnType<typeof vi.fn<(options?: FindOptions) => Promise<FindResult>>>
  replaceFindMatches: ReturnType<
    typeof vi.fn<
      (
        options: FindOptions,
        replacement: string,
        selection?: FindReplaceSelection,
      ) => Promise<FindReplaceResult>
    >
  >
  revealFindMatch: ReturnType<typeof vi.fn<(match: FindMatch) => Promise<RevealFindResult>>>
  listStyles: ReturnType<typeof vi.fn<() => Promise<{ paragraph: string[]; character: string[] }>>>
} {
  const findMatches = vi.fn<(options?: FindOptions) => Promise<FindResult>>(async () => ({
    ok: true,
    total: 0,
    matches: [],
  }))
  const replaceFindMatches = vi.fn<
    (
      options: FindOptions,
      replacement: string,
      selection?: FindReplaceSelection,
    ) => Promise<FindReplaceResult>
  >(async () => ({
    ok: true,
    replaced: 0,
    skippedObjects: 0,
    skippedCitations: 0,
  }))
  const revealFindMatch = vi.fn<(match: FindMatch) => Promise<RevealFindResult>>(async () => ({
    ok: true,
  }))
  const listStyles = vi.fn<() => Promise<{ paragraph: string[]; character: string[] }>>(
    async () => ({
      paragraph: ['바탕글', '개요 1', '인용문'],
      character: [],
    }),
  )

  const bridge: FindTabBridge = {
    findMatches: overrides.findMatches ?? findMatches,
    replaceFindMatches: overrides.replaceFindMatches ?? replaceFindMatches,
    revealFindMatch: overrides.revealFindMatch ?? revealFindMatch,
    listStyles: overrides.listStyles ?? listStyles,
  }
  return { bridge, findMatches, replaceFindMatches, revealFindMatch, listStyles }
}

describe('find i18n shard (22 languages)', () => {
  it('covers every UI language in LANGS with identical keys and preserved placeholders', () => {
    expect(Object.keys(findStrings).sort()).toEqual([...LANGS].sort())
    const keys = Object.keys(findStrings.zh).sort()
    const placeholders = (text: string): string[] =>
      Array.from(text.matchAll(/\{[a-zA-Z0-9_]+\}/g))
        .map((m) => m[0])
        .sort()

    for (const lang of LANGS) {
      const dict = findStrings[lang]
      expect(Object.keys(dict).sort(), lang).toEqual(keys)
      for (const key of keys) {
        const value = dict[key as keyof typeof dict]
        expect(value.trim().length, `${lang}.${key}`).toBeGreaterThan(0)
        expect(placeholders(value), `${lang}.${key} placeholders`).toEqual(
          placeholders(findStrings.en[key as keyof typeof dict]),
        )
      }
    }
  })

  it('does not leave untranslated English strings in Korean or other non-English locales', () => {
    const keys = Object.keys(findStrings.en) as Array<keyof typeof findStrings.en>
    for (const key of keys) {
      expect(findStrings.ko[key], `ko.${key}`).not.toBe(findStrings.en[key])
    }
    for (const lang of LANGS) {
      if (lang === 'en') continue
      expect(findStrings[lang].findSearchButton, lang).not.toBe(findStrings.en.findSearchButton)
      expect(findStrings[lang].findReplaceAll, lang).not.toBe(findStrings.en.findReplaceAll)
      expect(findStrings[lang].findStaleNotice, lang).not.toBe(findStrings.en.findStaleNotice)
      expect(findStrings[lang].findNoMatches, lang).not.toBe(findStrings.en.findNoMatches)
      expect(findStrings[lang].findOptRegex, lang).not.toBe(findStrings.en.findOptRegex)
    }
  })
})

describe('FindTab component', () => {
  let container: HTMLDivElement
  let root: Root | null = null

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.appendChild(container)
    Object.assign(window, {
      hwpApi: {
        onLanguageChanged: () => () => undefined,
      } as unknown as HwpApi,
    })
  })

  afterEach(() => {
    if (root) act(() => root!.unmount())
    root = null
    container.remove()
    delete (window as { hwpApi?: unknown }).hwpApi
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function renderFindTab(props: FindTabProps, lang: 'ko' | 'en' = 'ko'): Promise<void> {
    if (!root) root = createRoot(container)
    await act(async () => {
      root!.render(
        createElement(LocaleProvider, {
          initial: lang,
          children: createElement(FindTab, props),
        }),
      )
    })
  }

  it('focuses and selects the search input when focusTick increments while visible', async () => {
    const { bridge } = createFakeBridge()
    await renderFindTab({ bridge, visible: true, focusTick: 0 })

    const input = container.querySelector<HTMLInputElement>('[data-find-input="query"]')!
    expect(document.activeElement).not.toBe(input)

    const selectSpy = vi.spyOn(input, 'select')
    await renderFindTab({ bridge, visible: true, focusTick: 1 })
    expect(document.activeElement).toBe(input)
    expect(selectSpy).toHaveBeenCalledTimes(1)

    // When hidden during increment, defers focus until becoming visible.
    input.blur()
    await renderFindTab({ bridge, visible: false, focusTick: 2 })
    expect(document.activeElement).not.toBe(input)

    await renderFindTab({ bridge, visible: true, focusTick: 2 })
    expect(document.activeElement).toBe(input)
  })

  it('runs search with query and options, rendering count, mark, page, scope, and badges', async () => {
    const matches: FindMatch[] = [
      makeMatch(0, {
        kind: 'body',
        matchText: 'Alpha',
        beforeText: 'Start ',
        afterText: ' end',
        page: 1,
      }),
      makeMatch(1, {
        kind: 'table',
        matchText: 'Alpha',
        beforeText: 'Cell ',
        afterText: ' value',
        page: 2,
        spansObject: true,
      }),
      makeMatch(2, {
        kind: 'footnote',
        matchText: 'Alpha',
        beforeText: 'Note ',
        afterText: ' text',
        page: 3,
        inCitation: true,
      }),
    ]
    const { bridge, findMatches } = createFakeBridge()
    findMatches.mockResolvedValueOnce({ ok: true, total: 3, matches })

    await renderFindTab({ bridge, visible: true })

    const input = container.querySelector<HTMLInputElement>('[data-find-input="query"]')!
    await act(async () => {
      setInputValue(input, 'Alpha')
      container.querySelector<HTMLButtonElement>('[data-find-option="caseSensitive"]')!.click()
      container.querySelector<HTMLButtonElement>('[data-find-option="wholeWord"]')!.click()
      container.querySelector<HTMLButtonElement>('[data-find-option="regex"]')!.click()
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })

    expect(findMatches).toHaveBeenCalledWith({
      query: 'Alpha',
      caseSensitive: true,
      wholeWord: true,
      regex: true,
    })

    expect(container.querySelector('[data-find-total="3"]')?.textContent).toBe('3개 찾음')
    const rows = container.querySelectorAll('[data-find-row]')
    expect(rows).toHaveLength(3)
    expect(rows[0].querySelector('mark.find-match-mark')?.textContent).toBe('Alpha')
    expect(rows[0].querySelector('.find-meta-page')?.textContent).toBe('1쪽')
    expect(rows[0].querySelector('[data-find-scope="body"]')?.textContent).toBe('본문')
    expect(rows[1].querySelector('[data-find-scope="table"]')?.textContent).toBe('표')
    expect(rows[1].querySelector('[data-find-badge="object"]')?.textContent).toBe('개체 걸침')
    expect(rows[2].querySelector('[data-find-scope="footnote"]')?.textContent).toBe('각주')
    expect(rows[2].querySelector('[data-find-badge="citation"]')?.textContent).toBe('인용')
  })

  it('shows inline regex error directly under the search input on invalid_regex', async () => {
    const { bridge, findMatches } = createFakeBridge()
    findMatches.mockResolvedValueOnce({
      ok: false,
      reason: 'invalid_regex',
      error: 'Unterminated group',
    })

    await renderFindTab({ bridge, visible: true })

    const input = container.querySelector<HTMLInputElement>('[data-find-input="query"]')!
    await act(async () => {
      setInputValue(input, '(unclosed')
      container.querySelector<HTMLButtonElement>('[data-find-option="regex"]')!.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })

    const alert = container.querySelector('[data-find-error="regex"]')
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute('role')).toBe('alert')
    expect(alert?.textContent).toContain('Unterminated group')
    expect(input.getAttribute('aria-invalid')).toBe('true')
  })

  it('supports style-only and charFormat-only searches without a text query', async () => {
    const { bridge, findMatches, listStyles } = createFakeBridge()
    findMatches.mockResolvedValue({
      ok: true,
      total: 1,
      matches: [makeMatch(0, { matchText: 'Styled heading' })],
    })

    await renderFindTab({ bridge, visible: true })
    expect(listStyles).toHaveBeenCalled()

    // Open filters drawer.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="toggle-filters"]')!.click()
    })

    const styleSelect = container.querySelector<HTMLSelectElement>('[data-find-filter="style"]')!
    const optionValues = Array.from(styleSelect.options).map((o) => o.value)
    expect(optionValues).toEqual(['', '바탕글', '개요 1', '인용문'])

    // Style-only search (empty text query).
    await act(async () => {
      setSelectValue(styleSelect, '개요 1')
    })
    const searchBtn = container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!
    expect(searchBtn.disabled).toBe(false)

    await act(async () => {
      searchBtn.click()
    })
    expect(findMatches).toHaveBeenLastCalledWith({ style: '개요 1' })

    // Clear filters, then run charFormat-only search (bold=true, italic=false, font, size, color).
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="clear-filters"]')!.click()
    })
    expect(searchBtn.disabled).toBe(true)

    await act(async () => {
      // Bold: any -> on (true)
      container.querySelector<HTMLButtonElement>('[data-find-filter="bold"]')!.click()
      // Italic: any -> on -> off (false)
      const italicBtn = container.querySelector<HTMLButtonElement>('[data-find-filter="italic"]')!
      italicBtn.click()
      italicBtn.click()
      setInputValue(container.querySelector<HTMLInputElement>('[data-find-filter="font"]')!, '바탕')
      setInputValue(container.querySelector<HTMLInputElement>('[data-find-filter="size"]')!, '11')
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-filter="color"]')!,
        '#cc0000',
      )
    })

    expect(container.querySelector('[data-find-filter-count]')?.textContent).toBe('5')
    await act(async () => {
      searchBtn.click()
    })
    expect(findMatches).toHaveBeenLastCalledWith({
      charFormat: {
        bold: true,
        italic: false,
        font: '바탕',
        size: 11,
        color: '#cc0000',
      },
    })
  })

  it('virtualizes 2,000 matches into a small visible DOM slice and updates on scroll', async () => {
    const many = Array.from({ length: 2000 }, (_, i) => makeMatch(i, { matchText: `Hit${i}` }))
    const { bridge, findMatches } = createFakeBridge()
    findMatches.mockResolvedValueOnce({ ok: true, total: 2000, matches: many })

    await renderFindTab({ bridge, visible: true })

    await act(async () => {
      setInputValue(container.querySelector<HTMLInputElement>('[data-find-input="query"]')!, 'Hit')
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })

    expect(container.querySelector('[data-find-total="2000"]')?.textContent).toBe('2000개 찾음')
    const initialRows = container.querySelectorAll('[data-find-row]')
    expect(initialRows.length).toBeGreaterThan(0)
    expect(initialRows.length).toBeLessThan(40)
    expect(initialRows[0].getAttribute('data-find-row')).toBe('0')

    // Scroll down to around match 500.
    const viewport = container.querySelector<HTMLDivElement>('[data-find-results="true"]')!
    await act(async () => {
      viewport.scrollTop = 500 * FIND_ROW_HEIGHT
      viewport.dispatchEvent(new Event('scroll'))
    })

    const scrolledRows = Array.from(container.querySelectorAll('[data-find-row]')).map((el) =>
      Number(el.getAttribute('data-find-row')),
    )
    expect(scrolledRows.length).toBeLessThan(40)
    expect(scrolledRows).toContain(500)
    expect(scrolledRows).not.toContain(0)
  })

  describe('deferred table page numbers', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    function pendingMatch(index: number, matchText = 'Alpha'): FindMatch {
      return makeMatch(index, { kind: 'table', detailsPending: true, matchText })
    }

    function pageText(index: number): string | null | undefined {
      return container.querySelector(`[data-find-row="${index}"] .find-meta-page`)?.textContent
    }

    async function search(query = 'Alpha'): Promise<void> {
      await act(async () => {
        setInputValue(
          container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
          query,
        )
      })
      await act(async () => {
        container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
      })
    }

    async function scrollToRow(index: number): Promise<void> {
      const viewport = container.querySelector<HTMLDivElement>('[data-find-results="true"]')!
      await act(async () => {
        viewport.scrollTop = index * FIND_ROW_HEIGHT
        viewport.dispatchEvent(new Event('scroll'))
      })
    }

    async function flushPageRequests(): Promise<void> {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100)
      })
    }

    function pageBridge(matches: FindMatch[]) {
      const { bridge, findMatches } = createFakeBridge()
      findMatches.mockResolvedValue({ ok: true, total: matches.length, matches })
      const findMatchDetails = vi.fn<NonNullable<FindTabBridge['findMatchDetails']>>(async (rows) =>
        rows.map((row) => ({
          page: row.index + 7,
          ...(row.index === 1 ? { spansObject: true as const } : {}),
        })),
      )
      return { ...bridge, documentRevision: async () => 17, findMatchDetails, findMatches }
    }

    function delayNextLookup(bridge: ReturnType<typeof pageBridge>) {
      let finish!: (pages: { page: number }[] | null) => void
      const response = new Promise<{ page: number }[] | null>((resolve) => {
        finish = resolve
      })
      bridge.findMatchDetails.mockReturnValueOnce(response)
      return finish
    }

    it('requests only pending rows in each rendered slice, in one batch per scroll stop', async () => {
      const matches = Array.from({ length: 2000 }, (_, i) => (i ? pendingMatch(i) : makeMatch(0)))
      const bridge = pageBridge(matches)
      const renderedPending = () =>
        Array.from(container.querySelectorAll('[data-find-row]'), (row) =>
          Number(row.getAttribute('data-find-row')),
        ).filter((index) => matches[index].detailsPending)

      await renderFindTab({ bridge, visible: true })
      await search()
      expect(bridge.findMatches).toHaveBeenCalledWith({ query: 'Alpha' }, true)
      expect(pageText(0)).toBe('1쪽')
      expect(pageText(1)).toBe('…')
      expect(bridge.findMatchDetails).not.toHaveBeenCalled()
      const initial = renderedPending()
      expect(initial.length).toBeLessThan(40)
      await flushPageRequests()
      expect(bridge.findMatchDetails).toHaveBeenCalledTimes(1)
      expect(bridge.findMatchDetails).toHaveBeenCalledWith(
        initial.map((i) => matches[i]),
        17,
      )
      expect(pageText(0)).toBe('1쪽')
      expect(pageText(1)).toBe('8쪽')
      expect(
        container.querySelector('[data-find-row="1"] [data-find-badge="object"]'),
      ).not.toBeNull()

      await scrollToRow(500)
      await scrollToRow(1500)
      expect(pageText(1500)).toBe('…')
      const scrolled = renderedPending()
      expect(scrolled).toContain(1500)
      expect(scrolled.length).toBeLessThan(40)
      await flushPageRequests()
      expect(bridge.findMatchDetails).toHaveBeenCalledTimes(2)
      expect(bridge.findMatchDetails).toHaveBeenLastCalledWith(
        scrolled.map((i) => matches[i]),
        17,
      )
      expect(pageText(1500)).toBe('1507쪽')
    })

    it('keeps eager page numbers when the bridge cannot guard requests by revision', async () => {
      const bridge = pageBridge([makeMatch(0, { kind: 'table', page: 3 })])
      await renderFindTab({ bridge: { ...bridge, documentRevision: undefined }, visible: true })
      await search()
      await flushPageRequests()
      expect(bridge.findMatches).toHaveBeenCalledWith({ query: 'Alpha' })
      expect(bridge.findMatchDetails).not.toHaveBeenCalled()
      expect(pageText(0)).toBe('3쪽')
    })

    it('marks results stale when the document changed before the page lookup', async () => {
      const bridge = pageBridge([pendingMatch(0)])
      bridge.findMatchDetails.mockResolvedValueOnce(null)
      await renderFindTab({ bridge, visible: true })
      await search()
      await flushPageRequests()
      expect(container.querySelector('[data-find-stale="true"]')).not.toBeNull()
      expect(
        container.querySelector<HTMLButtonElement>('[data-find-action="replace-all"]')!.disabled,
      ).toBe(true)
      expect(bridge.findMatches).toHaveBeenCalledTimes(1)
      expect(bridge.findMatchDetails).toHaveBeenCalledTimes(1)
    })

    it('ignores a late page number for a previous query at the same row and revision', async () => {
      const bridge = pageBridge([pendingMatch(0)])
      const finish = delayNextLookup(bridge)
      await renderFindTab({ bridge, visible: true })
      await search()
      await flushPageRequests()
      expect(bridge.findMatchDetails).toHaveBeenCalledTimes(1)
      bridge.findMatches.mockResolvedValueOnce({
        ok: true,
        total: 1,
        matches: [pendingMatch(0, 'Bravo')],
      })
      await search('Bravo')
      await flushPageRequests()
      expect(pageText(0)).toBe('7쪽')
      await act(async () => {
        finish([{ page: 99 }])
      })
      expect(pageText(0)).toBe('7쪽')
      expect(container.querySelector('mark.find-match-mark')?.textContent).toBe('Bravo')
    })

    it('ignores a stale response for a slice that has scrolled away', async () => {
      const bridge = pageBridge(Array.from({ length: 2000 }, (_, i) => pendingMatch(i)))
      const finish = delayNextLookup(bridge)
      await renderFindTab({ bridge, visible: true })
      await search()
      await flushPageRequests()
      expect(bridge.findMatchDetails).toHaveBeenCalledTimes(1)
      await scrollToRow(1500)
      await flushPageRequests()
      expect(pageText(1500)).toBe('1507쪽')
      await act(async () => {
        finish(null)
      })
      expect(container.querySelector('[data-find-stale="true"]')).toBeNull()
      expect(pageText(1500)).toBe('1507쪽')
    })
  })

  it('reveals match on row click without toggling checkbox, and checkbox click does not reveal', async () => {
    const matches = [makeMatch(0), makeMatch(1)]
    const { bridge, findMatches, revealFindMatch } = createFakeBridge()
    findMatches.mockResolvedValueOnce({ ok: true, total: 2, matches })

    await renderFindTab({ bridge, visible: true })
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })

    const row1 = container.querySelector<HTMLDivElement>('[data-find-row="1"]')!
    const check1 = container.querySelector<HTMLInputElement>('[data-find-row-check="1"]')!

    // Click row 1 -> reveals match 1, checkbox remains unchecked.
    await act(async () => {
      row1.click()
    })
    expect(revealFindMatch).toHaveBeenCalledTimes(1)
    expect(revealFindMatch).toHaveBeenCalledWith(matches[1])
    expect(check1.checked).toBe(false)

    // Toggle checkbox on row 1 -> checks it, does NOT call revealFindMatch again.
    await act(async () => {
      check1.click()
    })
    expect(check1.checked).toBe(true)
    expect(revealFindMatch).toHaveBeenCalledTimes(1)
  })

  it('runs replace-this, replace-selected, and replace-all, reports skipped counts, and re-searches', async () => {
    const initial = [makeMatch(0), makeMatch(1), makeMatch(2)]
    const { bridge, findMatches, replaceFindMatches } = createFakeBridge()
    findMatches
      .mockResolvedValueOnce({ ok: true, total: 3, matches: initial })
      .mockResolvedValueOnce({ ok: true, total: 2, matches: [makeMatch(0), makeMatch(1)] })
      .mockResolvedValueOnce({ ok: true, total: 1, matches: [makeMatch(0)] })
      .mockResolvedValueOnce({ ok: true, total: 0, matches: [] })

    replaceFindMatches
      .mockResolvedValueOnce({
        ok: true,
        replaced: 1,
        skippedObjects: 0,
        skippedCitations: 0,
      })
      .mockResolvedValueOnce({
        ok: true,
        replaced: 1,
        skippedObjects: 1,
        skippedCitations: 0,
      })
      .mockResolvedValueOnce({
        ok: true,
        replaced: 1,
        skippedObjects: 2,
        skippedCitations: 3,
      })

    await renderFindTab({ bridge, visible: true })
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="replace"]')!,
        'Beta',
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })
    expect(findMatches).toHaveBeenCalledTimes(1)

    // 1) Replace this (default active match is index 0 — sent as explicit target descriptor).
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="replace-this"]')!.click()
    })
    expect(replaceFindMatches).toHaveBeenNthCalledWith(1, { query: 'Alpha' }, 'Beta', {
      targets: [
        {
          kind: 'body',
          sec: 0,
          para: 0,
          offset: 4,
          length: 5,
          matchText: 'Alpha',
        },
      ],
    })
    expect(findMatches).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-find-notice="replace"]')?.textContent).toContain(
      '1개 바꿨습니다.',
    )

    // 2) Replace selected (check row 1 — sent as explicit target descriptor).
    await act(async () => {
      container.querySelector<HTMLInputElement>('[data-find-row-check="1"]')!.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="replace-selected"]')!.click()
    })
    expect(replaceFindMatches).toHaveBeenNthCalledWith(2, { query: 'Alpha' }, 'Beta', {
      targets: [
        {
          kind: 'body',
          sec: 0,
          para: 1,
          offset: 4,
          length: 5,
          matchText: 'Alpha',
        },
      ],
    })
    expect(findMatches).toHaveBeenCalledTimes(3)
    expect(container.querySelector('[data-find-skipped="objects"]')?.textContent).toContain('1개')

    // 3) Replace all (reports both skippedObjects and skippedCitations).
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="replace-all"]')!.click()
    })
    expect(replaceFindMatches).toHaveBeenNthCalledWith(3, { query: 'Alpha' }, 'Beta', 'all')
    expect(findMatches).toHaveBeenCalledTimes(4)
    expect(container.querySelector('[data-find-skipped="objects"]')?.textContent).toContain('2개')
    expect(container.querySelector('[data-find-skipped="citations"]')?.textContent).toContain('3개')
    expect(container.querySelector('[data-find-stale="true"]')).toBeNull()
  })

  it('blocks all three replacements after editing or clearing the query until a new search', async () => {
    const { bridge, findMatches, replaceFindMatches } = createFakeBridge()
    findMatches
      .mockResolvedValueOnce({ ok: true, total: 1, matches: [makeMatch(0)] })
      .mockResolvedValueOnce({
        ok: true,
        total: 1,
        matches: [makeMatch(0, { matchText: 'Gamma' })],
      })
    await renderFindTab({ bridge })

    const query = container.querySelector<HTMLInputElement>('[data-find-input="query"]')!
    const replacement = container.querySelector<HTMLInputElement>('[data-find-input="replace"]')!
    const action = (name: string) =>
      container.querySelector<HTMLButtonElement>(`[data-find-action="${name}"]`)!
    const buttons = ['replace-this', 'replace-selected', 'replace-all'].map(action)

    await act(async () => setInputValue(query, 'Alpha'))
    await act(async () => action('search').click())
    await act(async () => {
      container.querySelector<HTMLInputElement>('[data-find-row-check="0"]')!.click()
      setInputValue(replacement, 'Beta')
    })
    for (const button of buttons) expect(button.disabled).toBe(false)

    await act(async () => setInputValue(query, 'Gamma'))
    for (const button of buttons) expect(button.disabled).toBe(true)
    await act(async () => container.querySelector<HTMLButtonElement>('.find-input-clear')!.click())
    expect(query.value).toBe('')
    for (const button of buttons) expect(button.disabled).toBe(true)
    await act(async () => {
      for (const button of buttons) button.click()
    })
    expect(replaceFindMatches).not.toHaveBeenCalled()
    expect(findMatches).toHaveBeenCalledTimes(1)

    await act(async () => setInputValue(query, 'Gamma'))
    await act(async () => action('search').click())
    await act(async () => action('replace-all').click())
    expect(replaceFindMatches).toHaveBeenCalledWith({ query: 'Gamma' }, 'Beta', 'all')
  })

  it('checks search options and formatting filters even when the query stays the same', async () => {
    const { bridge, findMatches } = createFakeBridge()
    findMatches.mockResolvedValue({ ok: true, total: 1, matches: [makeMatch(0)] })
    await renderFindTab({ bridge })
    const button = (selector: string) => container.querySelector<HTMLButtonElement>(selector)!
    const replaceAll = button('[data-find-action="replace-all"]')
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
    })
    await act(async () => button('[data-find-action="search"]').click())
    expect(replaceAll.disabled).toBe(false)

    await act(async () => button('[data-find-option="caseSensitive"]').click())
    expect(replaceAll.disabled).toBe(true)
    await act(async () => button('[data-find-action="search"]').click())
    expect(replaceAll.disabled).toBe(false)

    await act(async () => button('[data-find-action="toggle-filters"]').click())
    await act(async () => button('[data-find-filter="bold"]').click())
    expect(replaceAll.disabled).toBe(true)
    await renderFindTab({ bridge, changeTick: 1 })
    await act(async () => button('[data-find-action="stale-refresh"]').click())
    expect(findMatches).toHaveBeenLastCalledWith({
      query: 'Alpha',
      caseSensitive: true,
      charFormat: { bold: true },
    })
    expect(replaceAll.disabled).toBe(false)
  })

  it('shows stale banner on external changeTick without auto-searching, and refreshes on click', async () => {
    const { bridge, findMatches } = createFakeBridge()
    findMatches
      .mockResolvedValueOnce({ ok: true, total: 1, matches: [makeMatch(0)] })
      .mockResolvedValueOnce({ ok: true, total: 2, matches: [makeMatch(0), makeMatch(1)] })

    await renderFindTab({ bridge, visible: true, changeTick: 0 })

    // Document changes before any search should NOT show the stale banner.
    await renderFindTab({ bridge, visible: true, changeTick: 1 })
    expect(container.querySelector('[data-find-stale="true"]')).toBeNull()
    expect(findMatches).toHaveBeenCalledTimes(0)

    // Run a search.
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })
    expect(findMatches).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-find-stale="true"]')).toBeNull()

    // External document edit bumps changeTick -> shows banner, does NOT auto-call findMatches.
    await renderFindTab({ bridge, visible: true, changeTick: 2 })
    const banner = container.querySelector('[data-find-stale="true"]')
    expect(banner).not.toBeNull()
    expect(banner?.textContent).toContain('문서가 바뀌었습니다, 다시 찾기')
    expect(findMatches).toHaveBeenCalledTimes(1)

    // Clicking the banner action re-runs findMatches and hides the banner.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="stale-refresh"]')!.click()
    })
    expect(findMatches).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-find-stale="true"]')).toBeNull()
    expect(container.querySelector('[data-find-total="2"]')?.textContent).toBe('2개 찾음')
  })

  it('does not show stale banner when changeTick bumps during its own replace', async () => {
    let currentTick = 1
    const { bridge, findMatches, replaceFindMatches } = createFakeBridge()
    findMatches
      .mockResolvedValueOnce({ ok: true, total: 1, matches: [makeMatch(0)] })
      .mockResolvedValueOnce({ ok: true, total: 0, matches: [] })
    replaceFindMatches.mockImplementationOnce(async () => {
      currentTick += 1
      await renderFindTab({ bridge, visible: true, changeTick: currentTick })
      return { ok: true, replaced: 1, skippedObjects: 0, skippedCitations: 0 }
    })

    await renderFindTab({ bridge, visible: true, changeTick: currentTick })
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="replace-all"]')!.click()
    })

    expect(container.querySelector('[data-find-stale="true"]')).toBeNull()
  })

  it('ignores a debounced changeTick echo arriving after self-replace settles when documentRevision is unchanged', async () => {
    let revision = 1
    let currentTick = 1
    const { bridge, findMatches, replaceFindMatches } = createFakeBridge()
    const bridgeWithRevision = {
      ...bridge,
      documentRevision: vi.fn(async () => revision),
    }
    findMatches
      .mockResolvedValueOnce({ ok: true, total: 1, matches: [makeMatch(0)] })
      .mockResolvedValueOnce({ ok: true, total: 0, matches: [] })
    replaceFindMatches.mockImplementationOnce(async () => {
      // Replace bumps the plugin revision immediately; App.tsx debounces docTick by ~500ms.
      revision += 1
      return { ok: true, replaced: 1, skippedObjects: 0, skippedCitations: 0 }
    })

    await renderFindTab({ bridge: bridgeWithRevision, visible: true, changeTick: currentTick })
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="replace-all"]')!.click()
    })
    // Simulate debounced docTick echo arriving AFTER runReplace finished (revision is still 2).
    currentTick += 1
    await renderFindTab({ bridge: bridgeWithRevision, visible: true, changeTick: currentTick })
    await act(async () => {
      await Promise.resolve()
    })
    expect(container.querySelector('[data-find-stale="true"]')).toBeNull()

    // A subsequent external edit advances documentRevision and bumps changeTick -> banner appears.
    revision += 1
    currentTick += 1
    await renderFindTab({ bridge: bridgeWithRevision, visible: true, changeTick: currentTick })
    await act(async () => {
      await Promise.resolve()
    })
    expect(container.querySelector('[data-find-stale="true"]')).not.toBeNull()
  })

  it('disables all replacements while stale and shows unsupported filter scope notice', async () => {
    const { bridge, findMatches, replaceFindMatches } = createFakeBridge()
    findMatches.mockResolvedValueOnce({
      ok: true,
      total: 2,
      matches: [makeMatch(0), makeMatch(1)],
      unsupportedScopes: ['nested_table', 'footnote'],
    })

    await renderFindTab({ bridge, visible: true, changeTick: 1 })
    await act(async () => {
      setInputValue(
        container.querySelector<HTMLInputElement>('[data-find-input="query"]')!,
        'Alpha',
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-find-action="search"]')!.click()
    })

    // Unsupported filter scopes notice is shown clearly in the UI.
    const scopeNotice = container.querySelector('[data-find-notice="unsupported-scopes"]')
    expect(scopeNotice).not.toBeNull()
    expect(scopeNotice?.textContent).toContain('표 안의 표')
    expect(scopeNotice?.textContent).toContain('각주')

    // Select row 1 while fresh to enable all three actions.
    await act(async () => {
      container.querySelector<HTMLInputElement>('[data-find-row-check="1"]')!.click()
    })
    const replaceThis = container.querySelector<HTMLButtonElement>(
      '[data-find-action="replace-this"]',
    )!
    const replaceSelected = container.querySelector<HTMLButtonElement>(
      '[data-find-action="replace-selected"]',
    )!
    const replaceAll = container.querySelector<HTMLButtonElement>(
      '[data-find-action="replace-all"]',
    )!
    expect(replaceThis.disabled).toBe(false)
    expect(replaceSelected.disabled).toBe(false)
    expect(replaceAll.disabled).toBe(false)

    // A new match may have appeared outside the previous results.
    await renderFindTab({ bridge, visible: true, changeTick: 2 })
    expect(container.querySelector('[data-find-stale="true"]')).not.toBeNull()
    expect(replaceThis.disabled).toBe(true)
    expect(replaceSelected.disabled).toBe(true)
    expect(replaceAll.disabled).toBe(true)
    await act(async () => {
      replaceThis.click()
      replaceSelected.click()
      replaceAll.click()
    })
    expect(replaceFindMatches).not.toHaveBeenCalled()
  })
})
