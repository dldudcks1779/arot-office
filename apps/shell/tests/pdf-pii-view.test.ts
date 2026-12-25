// @vitest-environment jsdom
/**
 * The personal information masking card and its review screen.
 *
 * The brief for this screen is spec R10: the page-picture rectangle becomes a
 * PDF rectangle under every turn, the table never shows an original value until
 * the person asks for that one row, the three pick-all buttons change exactly
 * the rows they name, only files with a kept row are run, and nothing on this
 * path reaches `api.run` (the tool has its own `piiRun`).
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  PdfToolsWindow,
  piiReasonText,
  piiRectToPage,
} from '../src/renderer/src/pdf-tools/PdfToolsWindow'
import { pdfToolsText } from '../src/renderer/src/i18n/strings-pdf-tools'
import type {
  PdfPiiRunFileOutcome,
  PdfPiiState,
  PdfToolsWindowApi,
} from '../src/shared/pdf-tools-api'

// The shipped switch takes one PDF at a time. The many-file job stays built and tested for
// the day it opens, so the tests of the review screen run with it on.
const manyFiles = vi.hoisted(() => ({ on: true }))
vi.mock('../src/shared/pii-mask-files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/shared/pii-mask-files')>()),
  get PII_MASK_MANY_FILES() {
    return manyFiles.on
  },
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
  manyFiles.on = true
  vi.restoreAllMocks()
})

const t = (key: Parameters<typeof pdfToolsText>[1], params?: Record<string, string | number>) =>
  pdfToolsText('en', key, params)

/** Two files; `c1` and `c4` are the same value in different files, `c2` needs a look. */
function sampleState(): PdfPiiState {
  return {
    sessionId: 's1',
    settings: { kinds: [], strict: false, names: [], classNo: false },
    files: [
      {
        fileId: 'f1',
        inputId: 'in-1',
        name: 'Class.pdf',
        pageCount: 3,
        status: 'found',
        noTextPages: [2],
        candidates: [
          {
            id: 'c1',
            fileId: 'f1',
            kind: 'rrn',
            page: 1,
            shown: '900101-1******',
            context: '',
            weak: false,
            occurrences: 2,
            group: 'g1',
            picked: true,
          },
          {
            id: 'c2',
            fileId: 'f1',
            kind: 'name',
            page: 2,
            shown: '김○○',
            context: '',
            weak: true,
            occurrences: 1,
            group: 'g2',
            picked: true,
          },
          {
            id: 'c3',
            fileId: 'f1',
            kind: 'phone',
            page: 3,
            shown: '010-****-1234',
            context: '',
            weak: false,
            occurrences: 1,
            group: 'g3',
            picked: false,
          },
        ],
      },
      {
        fileId: 'f2',
        inputId: 'in-2',
        name: 'Class2.pdf',
        pageCount: 2,
        status: 'found',
        noTextPages: [],
        candidates: [
          {
            id: 'c4',
            fileId: 'f2',
            kind: 'rrn',
            page: 1,
            shown: '900101-1******',
            context: '',
            weak: false,
            occurrences: 1,
            group: 'g1',
            picked: true,
          },
        ],
      },
    ],
  }
}

function makeMockApi(over: Partial<PdfToolsWindowApi> = {}): PdfToolsWindowApi {
  const base = {
    getInit: vi.fn().mockResolvedValue({ lang: 'en', theme: 'light' }),
    onThemeChanged: vi.fn().mockReturnValue(() => {}),
    pickInputs: vi.fn().mockResolvedValue({
      inputs: [{ id: 'in-1', kind: 'pdf', name: 'Class.pdf', pages: 3, size: 120_000 }],
      rejected: [],
    }),
    dropInputs: vi.fn().mockResolvedValue({ inputs: [], rejected: [] }),
    releaseInputs: vi.fn().mockResolvedValue(undefined),
    unlockInput: vi.fn().mockResolvedValue({ ok: true, pages: 3 }),
    promoteResult: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    promoteInput: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    auditSpace: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    ocrAvailable: vi.fn().mockResolvedValue({ available: false, platform: 'test' }),
    renderThumbs: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    cancelThumbs: vi.fn().mockResolvedValue(undefined),
    onMixStatus: vi.fn().mockReturnValue(() => {}),
    confirmSavePartial: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    openInEditorWithInput: vi.fn().mockResolvedValue(undefined),
    run: vi.fn().mockResolvedValue({ ok: true, outputs: [] }),
    openResult: vi.fn().mockResolvedValue(undefined),
    revealResult: vi.fn().mockResolvedValue(undefined),
    openInEditor: vi.fn().mockResolvedValue(undefined),
    openSplitInEditor: vi.fn().mockResolvedValue(undefined),
    readBookmarks: vi.fn().mockResolvedValue({ ok: true, bookmarks: [] }),
    findBlankPages: vi.fn().mockResolvedValue({ ok: true, pageCount: 0, candidates: [] }),
    piiFind: vi.fn().mockResolvedValue({ ok: true, state: sampleState() }),
    piiReveal: vi.fn().mockImplementation((ids: string[]) =>
      Promise.resolve({
        ok: true,
        values: ids.map((id) => ({ id, value: id === 'c1' ? '900101-1234567' : id })),
      }),
    ),
    piiAddRegion: vi.fn().mockResolvedValue({ ok: false, error: 'not-found' }),
    piiRun: vi.fn().mockResolvedValue({ ok: true, files: [] }),
    piiUnmask: vi.fn().mockResolvedValue({ ok: true, text: '', unknown: 0 }),
    piiSaveMapping: vi.fn().mockResolvedValue({ ok: true }),
    cancelFind: vi.fn().mockResolvedValue(undefined),
    cancelRun: vi.fn().mockResolvedValue(undefined),
    onProgress: vi.fn().mockReturnValue(() => {}),
    takeStart: vi.fn().mockResolvedValue(null),
    onStartReady: vi.fn().mockReturnValue(() => {}),
    close: vi.fn().mockResolvedValue(undefined),
    ...over,
  }
  return base as unknown as PdfToolsWindowApi
}

async function mountTools(api: PdfToolsWindowApi) {
  ;(window as unknown as { aiOfficePdfTools: PdfToolsWindowApi }).aiOfficePdfTools = api
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(PdfToolsWindow, { lang: 'en' }))
  })
  return container
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

async function typeText(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const buttonWith = (el: Element, text: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === text,
  ) ?? null

const rowWith = (el: Element, text: string) =>
  [...el.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(text)) ?? null

const rowBox = (tr: Element | null) => tr?.querySelector<HTMLInputElement>('input[type="checkbox"]')

const rowChecked = (el: Element, text: string) => rowBox(rowWith(el, text))?.checked

const fileRow = (el: Element, name: string) =>
  [...el.querySelectorAll('.pt-pii-file-row')].find(
    (row) => row.querySelector('.pt-pii-file-name')?.textContent?.trim() === name,
  ) ?? null

const outputBoxes = (el: Element) => [
  ...el.querySelectorAll<HTMLInputElement>('.pt-pii-run input[type="checkbox"]'),
]

async function openPii(el: Element) {
  const card = [...el.querySelectorAll<HTMLButtonElement>('.pt-card')].find((button) =>
    button.textContent?.includes('Redact personal information'),
  )
  await click(card ?? null)
  return el
}

async function find(el: Element) {
  await click(buttonWith(el, 'Find'))
}

describe('piiRectToPage', () => {
  const page = { widthPt: 200, heightPt: 400 }
  const rect = { left: 0.1, top: 0.2, right: 0.3, bottom: 0.5 }

  it('maps a turned page picture to unrotated PDF points for all four turns', () => {
    // rotation 0: the picture is the page (x from the left, y from the bottom)
    expect(piiRectToPage({ ...page, rotation: 0 }, rect)).toEqual({
      x0: 20,
      y0: 200,
      x1: 60,
      y1: 320,
    })
    // rotation 90: the picture's left edge is the page's bottom edge
    expect(piiRectToPage({ ...page, rotation: 90 }, rect)).toEqual({
      x0: 80,
      y0: 20,
      x1: 200,
      y1: 60,
    })
    // rotation 180: the picture's top-left corner is the page's bottom-right
    expect(piiRectToPage({ ...page, rotation: 180 }, rect)).toEqual({
      x0: 140,
      y0: 80,
      x1: 180,
      y1: 200,
    })
    // rotation 270: the picture's left edge is the page's top edge
    expect(piiRectToPage({ ...page, rotation: 270 }, rect)).toEqual({
      x0: 200,
      y0: 140,
      x1: 320,
      y1: 180,
    })
  })

  it('lands where real ink lands on every turn (measured against PDFium)', () => {
    // Recorded, not guessed: an "M" drawn at page point (60, 540), size 12, on a
    // 400x600 page, saved with each /Rotate and rendered by PDFium at longSide
    // 600 (so one picture pixel is one point). `left`/`top` is where the ink's
    // centre fell inside the turned picture, as fractions of that picture.
    // The same measurement backs `page-thumbs-rotation.test.ts`, which proves
    // the picture itself is the turned page.
    const measured = [
      { rotation: 0, widthPt: 400, heightPt: 600, left: 0.1613, top: 0.0917 },
      { rotation: 90, widthPt: 600, heightPt: 400, left: 0.9058, top: 0.1613 },
      { rotation: 180, widthPt: 400, heightPt: 600, left: 0.8363, top: 0.9067 },
      { rotation: 270, widthPt: 600, heightPt: 400, left: 0.0925, top: 0.8363 },
    ]
    // the ink of that "M" covers x 60..69, y 541..549 in unrotated page points
    const inkCentre = { x: 64.5, y: 545 }
    for (const item of measured) {
      const box = piiRectToPage(
        { widthPt: item.widthPt, heightPt: item.heightPt, rotation: item.rotation },
        {
          left: item.left - 0.002,
          top: item.top - 0.002,
          right: item.left + 0.002,
          bottom: item.top + 0.002,
        },
      )
      // a turned glyph's bounding box is not the turned bounding box of the
      // glyph, so its centre may slide by about a point; 2 points is the bar
      expect(Math.abs((box.x0 + box.x1) / 2 - inkCentre.x)).toBeLessThan(2)
      expect(Math.abs((box.y0 + box.y1) / 2 - inkCentre.y)).toBeLessThan(2)
      // and it never leaves the unrotated page
      expect(box.x0).toBeGreaterThanOrEqual(0)
      expect(box.y0).toBeGreaterThanOrEqual(0)
      expect(box.x1).toBeLessThanOrEqual(400)
      expect(box.y1).toBeLessThanOrEqual(600)
    }
  })

  it('agrees with corner-by-corner mapping, so a mirrored branch would show', () => {
    const corners = (turn: number, u: number, d: number): [number, number] => {
      const vx = u * page.widthPt
      const vy = (1 - d) * page.heightPt
      if (turn === 90) return [page.heightPt - vy, vx]
      if (turn === 180) return [page.widthPt - vx, page.heightPt - vy]
      if (turn === 270) return [vy, page.widthPt - vx]
      return [vx, vy]
    }
    for (const turn of [0, 90, 180, 270]) {
      const points = [corners(turn, rect.left, rect.top), corners(turn, rect.right, rect.bottom)]
      const xs = points.map(([x]) => x)
      const ys = points.map(([, y]) => y)
      expect(piiRectToPage({ ...page, rotation: turn }, rect)).toEqual({
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      })
    }
  })

  it('normalises a drag that went backwards and keeps the rectangle on the page', () => {
    expect(
      piiRectToPage({ ...page, rotation: 0 }, { left: 0.3, top: 0.5, right: 0.1, bottom: 0.2 }),
    ).toEqual({ x0: 20, y0: 200, x1: 60, y1: 320 })

    expect(
      piiRectToPage({ ...page, rotation: 0 }, { left: -0.2, top: -0.5, right: 1.2, bottom: 1.5 }),
    ).toEqual({ x0: 0, y0: 0, x1: 200, y1: 400 })
  })
})

describe('the personal information card', () => {
  it('is one more card in the size and security group and opens its find settings', async () => {
    const el = await mountTools(makeMockApi())
    const security = [...el.querySelectorAll('section.pt-section')].find((section) =>
      section.querySelector('.pt-label')?.textContent?.includes('Size and security'),
    )
    expect(security?.textContent).toContain('Redact personal information')
    expect(security?.textContent).toContain('no AI and no network')

    await openPii(el)
    expect(el.querySelector('.pt-tool-title')?.textContent).toBe('Redact personal information')
    expect(el.textContent).toContain('What to find')
    expect(el.textContent).toContain('Resident registration number (RRN)')
    expect(el.textContent).toContain('Names to redact')
    expect(el.textContent).toContain('Names are also found without the surname')
    // the shared pick zone and the shared run button are not this screen's
    expect(el.querySelector('.pt-dropzone')).toBeNull()
    expect(buttonWith(el, 'Add more PDFs')).toBeNull()
    expect(buttonWith(el, 'Save as new file')).toBeNull()
  })

  it('finds, shows masked values only, and asks for one row when the person clicks', async () => {
    const api = makeMockApi()
    const el = await mountTools(api)
    await openPii(el)
    await find(el)

    expect(api.piiFind).toHaveBeenCalledWith({
      inputIds: ['in-1'],
      kinds: ['rrn', 'phone', 'email', 'card', 'account', 'bizno', 'name', 'address', 'other_id'],
      strict: false,
      names: [],
      classNo: false,
      startOver: true,
    })

    expect(el.textContent).toContain('900101-1******')
    expect(el.textContent).toContain('김○○')
    expect(el.textContent).toContain('Needs a check')
    expect(el.textContent).toContain('Page 3 is only a picture')
    expect(api.piiReveal).not.toHaveBeenCalled()

    const row = rowWith(el, '900101-1******')
    await click(buttonWith(row!, 'Show value'))
    expect(api.piiReveal).toHaveBeenCalledWith(['c1'])
    expect(rowWith(el, '900101-1234567')).not.toBeNull()

    // a second find runs on the open session rather than starting over
    await find(el)
    const second = (api.piiFind as ReturnType<typeof vi.fn>).mock.calls[1]?.[0] as Record<
      string,
      unknown
    >
    expect(second).not.toHaveProperty('startOver')
  })

  it('picks one value in every file, one file only, and every file behind a confirmation', async () => {
    const el = await mountTools(makeMockApi())
    await openPii(el)
    await find(el)

    // the search leaves every candidate ticked
    expect(rowChecked(el, '900101-1******')).toBe(true)
    expect(rowChecked(el, '김○○')).toBe(true)

    // "all of this value": c1 and c4 share a group, so both lose the tick
    await click(buttonWith(rowWith(el, '900101-1******')!, 'All of this value'))
    expect(rowChecked(el, '900101-1******')).toBe(false)
    expect(rowChecked(el, '김○○')).toBe(true)
    await click(fileRow(el, 'Class2.pdf'))
    expect(rowChecked(el, '900101-1******')).toBe(false)

    // tick that one row back; "this file only" on Class.pdf must not touch it
    await click(rowBox(rowWith(el, '900101-1******')))
    expect(rowChecked(el, '900101-1******')).toBe(true)
    await click(fileRow(el, 'Class.pdf'))
    await click(buttonWith(el, 'Untick all in this file'))
    expect(rowChecked(el, '김○○')).toBe(false)
    await click(fileRow(el, 'Class2.pdf'))
    expect(rowChecked(el, '900101-1******')).toBe(true)

    // "every file" asks first, and a refusal leaves every tick as it was
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(buttonWith(el, 'Tick all in every file'))
    expect(rowChecked(el, '900101-1******')).toBe(true)
    await click(fileRow(el, 'Class.pdf'))
    expect(rowChecked(el, '김○○')).toBe(false)

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await click(buttonWith(el, 'Tick all in every file'))
    expect(rowChecked(el, '김○○')).toBe(true)
  })

  it('runs only the files with a kept row and shows the per-file result', async () => {
    const files: PdfPiiRunFileOutcome[] = [
      {
        inputId: 'in-2',
        fileId: 'f2',
        name: 'Class2.pdf',
        status: 'ok',
        outputs: [{ id: 'out-1', name: 'Class2-지움.pdf', size: 1000 }],
        counts: { redacted: 3, info: 2, outlines: 3, attachments: 0 },
      },
    ]
    const api = makeMockApi({ piiRun: vi.fn().mockResolvedValue({ ok: true, files }) })
    const el = await mountTools(api)
    await openPii(el)
    await find(el)

    const makeFiles = () =>
      [...el.querySelectorAll<HTMLButtonElement>('button.pt-btn-primary')].find(
        (button) => button.textContent?.trim() === 'Create files',
      ) ?? null

    // every row unticked: nothing can be made
    await click(buttonWith(el, 'Untick all in every file'))
    expect(makeFiles()?.disabled).toBe(true)

    // both outputs unticked also disables it
    await click(fileRow(el, 'Class.pdf'))
    await click(buttonWith(el, 'Tick all in this file'))
    await click(outputBoxes(el)[0]!)
    await click(outputBoxes(el)[1]!)
    expect(makeFiles()?.disabled).toBe(true)
    await click(outputBoxes(el)[0]!)
    await click(outputBoxes(el)[1]!)

    // keep only Class2's row, so Class.pdf is left out of the run
    await click(buttonWith(el, 'Untick all in this file'))
    await click(fileRow(el, 'Class2.pdf'))
    await click(buttonWith(el, 'Tick all in this file'))
    await click(makeFiles())

    expect(api.piiRun).toHaveBeenCalledWith({
      inputIds: ['in-2'],
      picked: ['c4'],
      outputs: { pdf: true, text: true },
    })
    expect(api.run).not.toHaveBeenCalled()
    expect(el.textContent).toContain('Class2.pdf: 3 places removed')
    expect(el.textContent).toContain(
      'Also removed text left in document information (2), bookmarks (3) and attachments (0)',
    )

    // the result file is reachable without going through the file manager
    expect(el.textContent).toContain('Class2-지움.pdf')
    await click(buttonWith(el, 'Open in a tab'))
    expect(api.openResult).toHaveBeenCalledWith('out-1')
    await click(buttonWith(el, 'Show in folder'))
    expect(api.revealResult).toHaveBeenCalledWith('out-1')
  })

  it('shows a rectangle with no text as a PDF-only row, and names what each file got', async () => {
    const state = sampleState()
    state.files[0]!.candidates.push({
      id: 'c5',
      fileId: 'f1',
      kind: 'custom',
      page: 3,
      shown: '',
      context: '',
      weak: false,
      occurrences: 1,
      group: 'c5',
      picked: true,
      direct: true,
      rectOnly: true,
    })
    const files: PdfPiiRunFileOutcome[] = [
      {
        inputId: 'in-1',
        fileId: 'f1',
        name: 'Class.pdf',
        status: 'ok',
        outputs: [{ id: 'out-1', name: 'Class-지움.pdf', size: 1000 }],
        counts: { redacted: 4, info: 0, outlines: 0, attachments: 0 },
      },
      {
        inputId: 'in-2',
        fileId: 'f2',
        name: 'Class2.pdf',
        status: 'ok',
        outputs: [{ id: 'out-2', name: 'Class2-가명.txt', size: 100 }],
        counts: { redacted: 0, info: 0, outlines: 0, attachments: 0 },
      },
    ]
    const api = makeMockApi({
      piiFind: vi.fn().mockResolvedValue({ ok: true, state }),
      piiRun: vi.fn().mockResolvedValue({ ok: true, files }),
    })
    const el = await mountTools(api)
    await openPii(el)
    await find(el)

    // A picture-only rectangle has no value: no value to show, nothing to group.
    const drawn = rowWith(el, 'PDF only')
    expect(drawn).not.toBeNull()
    expect(drawn!.textContent).not.toContain('Show value')
    expect(drawn!.textContent).not.toContain('Pick this value everywhere')

    await click(buttonWith(el, 'Create files'))

    // The drawn row still goes to the run (the PDF has to lose that area), but it is
    // not a "place in the text".
    expect(api.piiRun).toHaveBeenCalledWith({
      inputIds: ['in-1', 'in-2'],
      picked: ['c1', 'c2', 'c5', 'c4'],
      outputs: { pdf: true, text: true },
    })
    expect(el.textContent).toContain('Class.pdf: 4 places removed in the PDF')
    expect(el.textContent).toContain('Class2.pdf: 1 places in the text')
  })

  it('lists a surname-less name last with its context, unticked when it may be a word', async () => {
    const state = sampleState()
    state.files[0]!.candidates.unshift({
      id: 'c0',
      fileId: 'f1',
      kind: 'custom',
      page: 1,
      shown: '하○○',
      context: '가을 ○○이 맑다',
      weak: true,
      occurrences: 1,
      group: 'g0',
      picked: false,
      givenName: true,
      doubtful: true,
    })
    const el = await openPii(
      await mountTools(makeMockApi({ piiFind: vi.fn().mockResolvedValue({ ok: true, state }) })),
    )
    await find(el)
    const rows = [...el.querySelectorAll('.pt-pii-table tbody tr')]
    expect(rows.at(-1)?.textContent).toContain('가을 ○○이 맑다')
    expect(rows.at(-1)?.textContent).toContain(t('piiGivenName'))
    expect(rowChecked(el, '하○○')).toBe(false)
    const note = t('piiDoubtfulNote', { n: 1 })
    expect(el.textContent).toContain(note)
    await click(rowBox(rowWith(el, '하○○')) ?? null)
    expect(el.textContent).not.toContain(note)
  })

  it('keeps the person’s own ticks when another file joins the job', async () => {
    const withThird = sampleState()
    withThird.files.push({
      fileId: 'f3',
      inputId: 'in-3',
      name: 'Class3.pdf',
      pageCount: 1,
      status: 'found',
      noTextPages: [],
      candidates: [
        {
          id: 'c5',
          fileId: 'f3',
          kind: 'name',
          page: 1,
          shown: '이○○',
          context: '',
          weak: false,
          occurrences: 1,
          group: 'g4',
          picked: true,
        },
      ],
    })
    const api = makeMockApi({
      pickInputs: vi
        .fn()
        .mockResolvedValueOnce({
          inputs: [{ id: 'in-1', kind: 'pdf', name: 'Class.pdf', pages: 3, size: 120_000 }],
          rejected: [],
        })
        .mockResolvedValue({
          inputs: [{ id: 'in-3', kind: 'pdf', name: 'Class3.pdf', pages: 1, size: 9000 }],
          rejected: [],
        }),
      piiFind: vi
        .fn()
        .mockResolvedValueOnce({ ok: true, state: sampleState() })
        .mockResolvedValue({ ok: true, state: withThird }),
    })
    const el = await mountTools(api)
    await openPii(el)
    await find(el)

    // turn two rows off, then add a file, which re-finds and hands back a state
    await click(rowBox(rowWith(el, '김○○')))
    expect(rowChecked(el, '김○○')).toBe(false)
    await click(buttonWith(el, 'Add more files'))
    // the add flows through pick -> find -> state, so let each hop settle
    for (let i = 0; i < 4; i++) await act(async () => {})

    expect(el.textContent).toContain('Class3.pdf')
    // the new row arrives ticked; the row the person turned off stays off
    await click(fileRow(el, 'Class3.pdf'))
    expect(rowChecked(el, '이○○')).toBe(true)
    await click(fileRow(el, 'Class.pdf'))
    expect(rowChecked(el, '김○○')).toBe(false)
  })

  it('draws the page large above the table and keeps a drawn area on it while picked', async () => {
    const after = sampleState()
    after.files[0]!.candidates.push({
      id: 'r1',
      fileId: 'f1',
      kind: 'custom',
      page: 1,
      shown: '',
      context: '',
      weak: false,
      occurrences: 1,
      group: 'g9',
      picked: true,
      direct: true,
      rectOnly: true,
    } as (typeof after.files)[number]['candidates'][number])
    const api = makeMockApi({
      renderThumbs: vi.fn().mockResolvedValue({
        ok: true,
        pageCount: 3,
        thumbs: [{ page: 1, widthPt: 200, heightPt: 400, rotation: 0, thumb: 'data:image/png;,' }],
      }),
      piiAddRegion: vi.fn().mockResolvedValue({ ok: true, state: after }),
    })
    const el = await openPii(await mountTools(api))
    await click(buttonWith(el, 'Choose PDF') ?? el.querySelector('.pt-pii-files .pt-btn'))
    await find(el)
    await click(
      [...el.querySelectorAll('button')].find((b) => b.hasAttribute('aria-expanded')) ?? null,
    )
    expect(api.renderThumbs).toHaveBeenCalledWith('in-1', 1, 1, true)
    const canvas = el.querySelector<HTMLElement>('.pt-pii-canvas')!
    const table = el.querySelector('.pt-pii-table')!
    expect(canvas.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 400, 800)
    const point = (type: string, clientX: number, clientY: number) =>
      act(async () => {
        canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }))
      })
    await point('pointerdown', 40, 80)
    await point('pointermove', 100, 200)
    await point('pointerup', 120, 240)
    expect(api.piiAddRegion).toHaveBeenCalledTimes(1)
    const box = el.querySelector<HTMLElement>('.pt-pii-drawn')!
    expect([box.style.left, box.style.top].map((v) => Math.round(parseFloat(v)))).toEqual([10, 10])

    const last = [...el.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')].at(-1)!
    await click(last)
    expect(el.querySelector('.pt-pii-drawn')).toBeNull()
  })

  it('offers the manual area for a file where nothing was found', async () => {
    const state = sampleState()
    state.files[0]!.candidates = []
    const api = makeMockApi({ piiFind: vi.fn().mockResolvedValue({ ok: true, state }) })
    const el = await openPii(await mountTools(api))
    await click(buttonWith(el, 'Choose PDF') ?? el.querySelector('.pt-pii-files .pt-btn'))
    await find(el)
    await click(fileRow(el, 'Class.pdf'))
    expect(el.querySelector('.pt-pii-table')).toBeNull()
    await click(
      [...el.querySelectorAll('button')].find((b) => b.hasAttribute('aria-expanded')) ?? null,
    )
    expect(el.querySelector('.pt-pii-canvas')).not.toBeNull()
  })

  it('takes files dropped on the screen, not only through the dialog', async () => {
    const api = makeMockApi({
      dropInputs: vi.fn().mockResolvedValue({
        inputs: [{ id: 'in-3', kind: 'pdf', name: 'Dropped.pdf', pages: 2, size: 5000 }],
        rejected: [],
      }),
    })
    const el = await mountTools(api)
    await openPii(el)

    const file = new File(['x'], 'Dropped.pdf', { type: 'application/pdf' })
    const zone = el.querySelector('.pt-pii')
    await act(async () => {
      const event = new Event('drop', { bubbles: true })
      Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } })
      zone?.dispatchEvent(event)
    })
    for (let i = 0; i < 4; i++) await act(async () => {})

    expect(api.dropInputs).toHaveBeenCalledWith([file], 'pdf', 'pdf')
    expect(el.textContent).toContain('Dropped.pdf')
  })

  it('turns pseudonyms back with the mapping and counts the markers it did not know', async () => {
    const api = makeMockApi({
      piiUnmask: vi
        .fn()
        .mockResolvedValue({ ok: true, text: '이름: 홍길동 / {{모름1}}', unknown: 2 }),
    })
    const el = await mountTools(api)
    await openPii(el)
    await find(el)
    await click(buttonWith(el, 'Untick all in this file'))
    await click(
      [...el.querySelectorAll<HTMLButtonElement>('button.pt-btn-primary')].find(
        (button) => button.textContent?.trim() === 'Create files',
      )!,
    )

    const textarea = el.querySelector<HTMLTextAreaElement>('.pt-pii-unmask textarea')
    await typeText(textarea!, '이름: {{성명1}} / {{모름1}}')
    await click(el.querySelector('.pt-pii-unmask button.pt-btn'))
    expect(api.piiUnmask).toHaveBeenCalledWith('이름: {{성명1}} / {{모름1}}')
    expect(el.querySelector('.pt-pii-unmask-out')?.textContent).toContain('홍길동')
    expect(el.textContent).toContain('2 markers were not in the mapping')
  })
})

describe('one PDF at a time', () => {
  /** the first file of the sample alone, as one picked PDF gives */
  const oneState = (): PdfPiiState => ({ ...sampleState(), files: sampleState().files.slice(0, 1) })
  const pdf = (id: string, name: string) => ({ id, kind: 'pdf', name, pages: 1, size: 9000 })
  const oneApi = (over: Parameters<typeof makeMockApi>[0] = {}) =>
    makeMockApi({ piiFind: vi.fn().mockResolvedValue({ ok: true, state: oneState() }), ...over })
  const open = async (api: PdfToolsWindowApi) => {
    manyFiles.on = false
    return openPii(await mountTools(api))
  }
  const settle = async () => {
    for (let i = 0; i < 4; i++) await act(async () => {})
  }
  const drop = async (el: Element, ...names: string[]) => {
    const files = names.map((name) => new File(['x'], name, { type: 'application/pdf' }))
    await act(async () => {
      const event = new Event('drop', { bubbles: true })
      Object.defineProperty(event, 'dataTransfer', { value: { files } })
      el.querySelector('.pt-pii')?.dispatchEvent(event)
    })
    await settle()
  }

  it('asks the dialog for one file and speaks of no others', async () => {
    const api = oneApi()
    const el = await open(api)
    await find(el)
    expect(api.pickInputs).toHaveBeenCalledWith(false, 'pdf')
    expect(rowChecked(el, '900101-1******')).toBe(true)
    expect(buttonWith(el, t('piiSelectFileAll'))).not.toBeNull()
    for (const key of ['piiSelectAllFiles', 'piiSelectNoneFiles', 'piiAddMoreFiles'] as const)
      expect(buttonWith(el, t(key)), key).toBeNull()
  })

  it('says so when several files are dropped, and takes none of them', async () => {
    const api = oneApi()
    const el = await open(api)
    await drop(el, 'A.pdf', 'B.pdf')
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(t('piiOneFile'))
    expect(api.dropInputs).not.toHaveBeenCalled()
    expect(fileRow(el, 'A.pdf')).toBeNull()
  })

  it('lets another choice take the place of the first until something was found', async () => {
    const api = oneApi({
      dropInputs: vi
        .fn()
        .mockResolvedValueOnce({ inputs: [pdf('in-a', 'A.pdf')], rejected: [] })
        .mockResolvedValue({ inputs: [pdf('in-b', 'B.pdf')], rejected: [] }),
    })
    const el = await open(api)
    await drop(el, 'A.pdf', 'B.pdf')
    await drop(el, 'A.pdf')
    expect(el.querySelector('[role="alert"]')).toBeNull()
    expect(fileRow(el, 'A.pdf')).not.toBeNull()
    expect(buttonWith(el, t('replaceFile'))).not.toBeNull()
    await drop(el, 'B.pdf')
    expect(fileRow(el, 'A.pdf')).toBeNull()
    expect(api.releaseInputs).toHaveBeenCalledWith(['in-a'])
    await click(buttonWith(el, t('piiFind')))
    await settle()
    expect(api.piiFind).toHaveBeenCalledWith(expect.objectContaining({ inputIds: ['in-b'] }))
  })

  it('keeps an open review when a file is dropped, until a new job is started', async () => {
    const api = oneApi()
    const el = await open(api)
    await find(el)
    await click(rowBox(rowWith(el, '김○○')) ?? null)
    await drop(el, 'B.pdf')
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(t('piiOneFileOpen'))
    expect(api.dropInputs).not.toHaveBeenCalled()
    expect(rowChecked(el, '김○○')).toBe(false)
    expect(buttonWith(el, t('replaceFile'))).toBeNull()

    await click(buttonWith(el, t('piiNewJob')))
    expect(el.querySelector('[role="alert"]')).toBeNull()
    expect(buttonWith(el, t('pickFiles'))).not.toBeNull()
  })

  it('shows the reason when the main process refuses a second file', async () => {
    const api = oneApi({ piiFind: vi.fn().mockResolvedValue({ ok: false, error: 'one-file' }) })
    const el = await open(api)
    await find(el)
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(t('piiOneFile'))
  })
})

describe('piiReasonText', () => {
  const base = { inputId: 'in-1', fileId: 'f1', name: 'Class.pdf' } as const
  const line = (outcome: PdfPiiRunFileOutcome) => piiReasonText(t, outcome)

  it('says a different thing for each refusal and names the region cap', () => {
    const lines = [
      line({ ...base, status: 'failed', reason: 'form' }),
      line({ ...base, status: 'failed', reason: 'encrypted' }),
      line({ ...base, status: 'failed', reason: 'moved' }),
      line({ ...base, status: 'failed', reason: 'region-cap', done: 0, total: 520 }),
      line({ ...base, status: 'failed', reason: 'blocked', page: 4, values: ['김○○'] }),
      line({ ...base, status: 'failed', reason: 'residual' }),
      line({ ...base, status: 'failed', reason: 'missing' }),
      line({ ...base, status: 'failed', reason: 'failed' }),
    ]
    expect(new Set(lines).size).toBeGreaterThanOrEqual(7)
    for (const text of lines) expect(text.trim()).not.toBe('')
    expect(lines[3]).toContain('520')
    expect(lines[3]).toContain('500')
  })
})
