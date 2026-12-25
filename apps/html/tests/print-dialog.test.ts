/** @vitest-environment jsdom */
/**
 * The HTML print dialog (decision 0141). All pages with nothing changed is the
 * print as before (the editor's runPrint); an option on, or a typed range, goes
 * the arranged route with the document and the range as the job.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultOptions, type PageSize } from '@genoffice/print-layout/plan'
import { LANGS } from '@genoffice/i18n'
import { SAVE_IMAGES_DEST, SAVE_PDF_DEST, SYSTEM_DIALOG } from '@genoffice/ui'

vi.mock('../src/renderer/i18n/locale', async () => {
  const { createI18n } = await import('@genoffice/i18n')
  const { strings } = await import('../src/renderer/i18n/strings')
  const translate = createI18n(strings)
  return {
    useI18n: () => ({
      lang: 'en',
      t: (key: string, params?: Record<string, string | number>) =>
        translate('en', key as never, params),
    }),
  }
})

import { HtmlPrintDialog, type HtmlPrintDialogProps } from '../src/renderer/PrintDialog'
import { appStrings } from '../src/renderer/i18n/strings-app'

const A4: PageSize = { widthPt: 595, heightPt: 842 }
const DOC = '<p>page</p>\n'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const $ = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const $$ = <T extends Element = HTMLElement>(sel: string) => [...host.querySelectorAll<T>(sel)]
const click = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click())
}
const settle = () => act(async () => {})

function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function selectValue(el: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

const DEFAULT_JOB = { deviceName: '', copies: 1, collate: true, duplex: 'simplex' }

function fakeApi(
  pages: PageSize[] | Error = [A4, A4, A4],
  opts: { initialPage?: number; withPreviewFaces?: boolean } = {},
) {
  return {
    printJobPages: vi.fn(async () =>
      pages instanceof Error
        ? { ok: false as const, error: pages.message }
        : {
            ok: true as const,
            pages,
            ...(opts.initialPage !== undefined ? { initialPage: opts.initialPage } : {}),
          },
    ),
    printLayout: {
      preview: vi.fn(async () => ({ ok: true as const, faces: [] })),
      ...(opts.withPreviewFaces
        ? {
            previewFaces: vi.fn(async ({ faceIndices }: { faceIndices: number[] }) => ({
              ok: true as const,
              totalFaces: Array.isArray(pages) ? pages.length : 0,
              faceSizes: Array.isArray(pages) ? pages : [],
              faces: faceIndices.map((index) => ({
                index,
                png: new Uint8Array([1, 2, 3]),
                widthPt: A4.widthPt,
                heightPt: A4.heightPt,
              })),
            })),
            closePreview: vi.fn(async () => {}),
          }
        : {}),
      print: vi.fn(async () => ({ ok: true }) as { ok: true } | { ok: true; canceled: true }),
      savePdf: vi.fn(async () => ({ ok: true as const, path: 'C:/out.pdf' })),
      saveImages: vi.fn(async () => ({
        ok: true as const,
        paths: ['C:/out-01.png', 'C:/out-02.png'],
      })),
      cancel: vi.fn(async () => {}),
      onProgress: vi.fn(() => () => {}),
      getLabelSpec: vi.fn(async () => null),
      setLabelSpec: vi.fn(),
    },
  }
}

async function mount(
  api = fakeApi(),
  extra: Partial<Pick<HtmlPrintDialogProps, 'cursorProbe' | 'fallbackPage'>> = {},
) {
  const props = {
    api: api as unknown as HtmlPrintDialogProps['api'],
    documentText: vi.fn(() => DOC),
    suggestedName: vi.fn(() => 'page'),
    onPlainPrint: vi.fn(),
    onClose: vi.fn(),
    onNotice: vi.fn(),
    ...extra,
  }
  act(() => root.render(createElement(HtmlPrintDialog, props)))
  await settle()
  return { props, api }
}

const pick = (value: string) =>
  $$<HTMLInputElement>('input[data-pl="range"]').find((r) => r.value === value)!

describe('the HTML print dialog', () => {
  it('prints all pages with nothing changed exactly as before when system dialog is chosen', async () => {
    const { props, api } = await mount()
    expect($('[role="dialog"]')).not.toBeNull()
    expect($$<HTMLInputElement>('input[data-pl="range"]').map((r) => r.value)).toEqual([
      'all',
      'current',
      'custom',
    ])
    selectValue($<HTMLSelectElement>('select[data-print="printer"]')!, SYSTEM_DIALOG)
    await click($('button[data-pl="print"]'))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(props.onPlainPrint).toHaveBeenCalledTimes(1)
    expect(api.printLayout.print).not.toHaveBeenCalled()
    expect(api.printLayout.savePdf).not.toHaveBeenCalled()
  })

  it('sends duplex job through printLayout when an in-app printer is chosen', async () => {
    const { props, api } = await mount()
    selectValue($<HTMLSelectElement>('select[data-print="duplex"]')!, 'longEdge')
    await click($('button[data-pl="print"]'))
    expect(props.onPlainPrint).not.toHaveBeenCalled()
    expect(api.printLayout.print).toHaveBeenCalledWith({
      options: createDefaultOptions(),
      editor: { html: DOC, suggestedName: 'page' },
      job: { ...DEFAULT_JOB, duplex: 'longEdge' },
    })
  })

  it('counts the pages once per dialog, from the document as the print serializes it', async () => {
    const { props, api } = await mount()
    expect(api.printJobPages).toHaveBeenCalledTimes(1)
    expect(api.printJobPages).toHaveBeenCalledWith({ html: DOC })
    await click(pick('custom'))
    const text = $<HTMLInputElement>('input[data-pl="range-text"]')!
    type(text, '1')
    type(text, '1-2')
    type(text, '1-3')
    await settle()
    expect(api.printJobPages).toHaveBeenCalledTimes(1)
    expect(props.documentText).toHaveBeenCalledTimes(1)
  })

  it('sends an option-on print down the arranged route with the document', async () => {
    const { props, api } = await mount()
    await click($('input[data-pl="reverse"]'))
    await click($('button[data-pl="print"]'))
    const options = { ...createDefaultOptions(), reverse: true }
    expect(api.printLayout.print).toHaveBeenCalledWith({
      options,
      editor: { html: DOC, suggestedName: 'page' },
      job: DEFAULT_JOB,
    })
    expect(props.onPlainPrint).not.toHaveBeenCalled()
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('prints a typed range on the arranged route even with the options at their defaults', async () => {
    const { props, api } = await mount()
    selectValue($<HTMLSelectElement>('select[data-print="printer"]')!, SYSTEM_DIALOG)
    await click(pick('custom'))
    type($<HTMLInputElement>('input[data-pl="range-text"]')!, '2-3')
    await click($('button[data-pl="print"]'))
    expect(props.onPlainPrint).not.toHaveBeenCalled()
    expect(api.printLayout.print).toHaveBeenCalledWith({
      options: createDefaultOptions(),
      editor: { html: DOC, suggestedName: 'page', ranges: [{ from: 2, to: 3 }] },
    })
  })

  it('refuses a range with none of the document pages and sends nothing', async () => {
    const { props, api } = await mount()
    await click(pick('custom'))
    type($<HTMLInputElement>('input[data-pl="range-text"]')!, '7-9')
    await click($('button[data-pl="print"]'))
    expect(api.printLayout.print).not.toHaveBeenCalled()
    expect(props.onPlainPrint).not.toHaveBeenCalled()
    expect(host.textContent).toContain('This document has 3 pages. Type page numbers within them.')
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('keeps the dialog open when the system dialog is canceled', async () => {
    const api = fakeApi()
    api.printLayout.print.mockResolvedValueOnce({ ok: true, canceled: true })
    const { props } = await mount(api)
    await click($('input[data-pl="grayscale"]'))
    await click($('button[data-pl="print"]'))
    expect(api.printLayout.print).toHaveBeenCalledTimes(1)
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('shows why an arranged print failed', async () => {
    const api = fakeApi()
    api.printLayout.print.mockResolvedValueOnce({ ok: false, error: 'boom' } as never)
    const { props } = await mount(api)
    await click($('input[data-pl="reverse"]'))
    await click($('button[data-pl="print"]'))
    expect(host.textContent).toContain('Print failed: boom')
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('saves the arranged PDF with the suggested name and says so', async () => {
    const { props, api } = await mount()
    await click($('input[data-pl="reverse"]'))
    selectValue($<HTMLSelectElement>('select[data-print="printer"]')!, SAVE_PDF_DEST)
    await click($('button[data-pl="print"]'))
    expect(api.printLayout.savePdf).toHaveBeenCalledWith({
      options: { ...createDefaultOptions(), reverse: true },
      editor: { html: DOC, suggestedName: 'page' },
    })
    expect(props.onNotice).toHaveBeenCalledWith('Saved the arranged result as PDF.')
  })

  it('saves arranged images when Save as images is selected', async () => {
    const { props, api } = await mount()
    selectValue($<HTMLSelectElement>('select[data-print="printer"]')!, SAVE_IMAGES_DEST)
    await click($('button[data-pl="print"]'))
    expect(api.printLayout.saveImages).toHaveBeenCalledWith({
      options: createDefaultOptions(),
      editor: { html: DOC, suggestedName: 'page' },
      image: { format: 'png', quality: 90, bundle: 'files' },
    })
    expect(props.onNotice).toHaveBeenCalledWith('Saved as images (2).')
  })

  it('says when the pages could not be counted', async () => {
    await mount(fakeApi(new Error('no window')))
    expect(host.textContent).toContain('Could not count the pages to print: no window')
  })

  it('opens on the cursor page, prints Current page with clean HTML, and lets preview navigation win', async () => {
    const PROBE_HTML =
      '<p id="__genoffice_print_cursor__">page</p><a href="#__genoffice_print_cursor__" style="display:none" aria-hidden="true"></a>'
    const api = fakeApi([A4, A4, A4, A4, A4], { initialPage: 3, withPreviewFaces: true })
    const { props } = await mount(api, {
      cursorProbe: () => ({ cursorHtml: PROBE_HTML, cursorMarkerId: '__genoffice_print_cursor__' }),
    })

    expect(api.printJobPages).toHaveBeenCalledWith({
      html: DOC,
      cursorHtml: PROBE_HTML,
      cursorMarkerId: '__genoffice_print_cursor__',
    })
    expect($<HTMLInputElement>('input[data-pl="live-page"]')?.value).toBe('3')

    // Choosing Current page prints page 3 with clean HTML (never the probe HTML).
    selectValue($<HTMLSelectElement>('select[data-print="printer"]')!, SYSTEM_DIALOG)
    await click(pick('current'))
    await click($('button[data-pl="print"]'))
    expect(props.onPlainPrint).not.toHaveBeenCalled()
    expect(api.printLayout.print).toHaveBeenLastCalledWith({
      options: createDefaultOptions(),
      editor: { html: DOC, suggestedName: 'page', ranges: [{ from: 3, to: 3 }] },
    })

    // Switching back to All, turning to page 4, then choosing Current prints page 4.
    await click(pick('all'))
    await click($('button[data-pl="live-next"]'))
    expect($<HTMLInputElement>('input[data-pl="live-page"]')?.value).toBe('4')
    await click(pick('current'))
    await click($('button[data-pl="print"]'))
    expect(api.printLayout.print).toHaveBeenLastCalledWith({
      options: createDefaultOptions(),
      editor: { html: DOC, suggestedName: 'page', ranges: [{ from: 4, to: 4 }] },
    })
  })

  it('uses fallbackPage when printJobPages has no initialPage, and falls back to page 1 otherwise', async () => {
    const api = fakeApi([A4, A4, A4, A4], { withPreviewFaces: true })
    await mount(api, { fallbackPage: 2 })
    expect($<HTMLInputElement>('input[data-pl="live-page"]')?.value).toBe('2')
    selectValue($<HTMLSelectElement>('select[data-print="printer"]')!, SYSTEM_DIALOG)
    await click(pick('current'))
    await click($('button[data-pl="print"]'))
    expect(api.printLayout.print).toHaveBeenLastCalledWith({
      options: createDefaultOptions(),
      editor: { html: DOC, suggestedName: 'page', ranges: [{ from: 2, to: 2 }] },
    })
  })
})

describe('the print dialog strings', () => {
  const KEYS = [
    'printRangeEmpty',
    'printPagesFailed',
    'printLayoutSaved',
    'printLayoutSaveFailed',
  ] as const

  it('are written in every screen language, not copied from English', () => {
    const table = appStrings as unknown as Record<string, Record<string, string>>
    for (const lang of LANGS) {
      for (const key of KEYS) {
        const text = table[lang]?.[key]
        expect(text, `${lang}.${key}`).toBeTruthy()
        if (lang !== 'en') expect(text, `${lang}.${key}`).not.toBe(table.en![key])
      }
      expect(table[lang]!.printRangeEmpty).toContain('{count}')
      expect(table[lang]!.printPagesFailed).toContain('{error}')
      expect(table[lang]!.printLayoutSaveFailed).toContain('{error}')
    }
  })
})
