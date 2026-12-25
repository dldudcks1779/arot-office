/**
 * The PC editor's text boxes and strokes through a save, in the mounted editor over a real
 * file (helpers/pdf-app.ts): what is typed in an open box is part of the document (spec S9),
 * and what is changed while a save is running survives its reload (spec S13).
 */
import { act } from 'react'
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  decodePDFRawStream,
  degrees,
  type PDFRawStream,
} from 'pdf-lib'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applySaveRequest } from '../src/main/save-pdf'
import { readEditableAnnots } from '../src/main/read-editable-annots'
import { writtenAnnotOf } from '../src/renderer/ink/late-ink'
import type { DrawingInput, SavePdfRequest } from '../src/shared/ipc'
import { viewToPdf, type PageGeom } from '../src/shared/page-geom'
import type { SavedFreeTextRead, SavedInkRead } from '../src/shared/saved-annots'
import { openPdfApp, scrollTo, type PdfApp } from './helpers/pdf-app'

vi.mock('../src/renderer/ai/AiPanel', () => ({ AiPanel: () => null }))

// one bundled font for every face, so the save writes text boxes on any machine
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  const { woff2ToSfnt } = await import('../../../packages/font-metrics/src/woff2')
  const font = woff2ToSfnt(
    real.readFileSync(
      `${__dirname}/../../mobile/src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2`,
    ),
  )!
  const readFileSync = ((path: unknown, ...rest: unknown[]) => {
    const value = String(path).replace(/\\/g, '/')
    if (/(?:\/Library\/Fonts|\/usr\/share\/fonts|Windows\/Fonts)/i.test(value)) return font
    return (real.readFileSync as (...a: unknown[]) => unknown)(path, ...rest)
  }) as typeof real.readFileSync
  return { ...real, readFileSync, default: { ...real, readFileSync } }
})

let app: PdfApp
afterEach(() => {
  app?.close()
  localStorage.clear()
})

const blank = async (pages = 3): Promise<Uint8Array> => {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([600, 800])
  return doc.save()
}

const box = (text: string, y: number, over: object = {}): DrawingInput => ({
  kind: 'freetext',
  pageIndex: 0,
  rect: [100, y, 250, y + 24],
  text,
  fontSize: 14,
  color: [0, 0, 0],
  bold: false,
  font: 'arial',
  ...over,
})

const written = async (bytes: Uint8Array, over: Partial<SavePdfRequest>): Promise<Uint8Array> =>
  (
    await applySaveRequest(bytes, {
      path: '',
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      ...over,
    } as unknown as SavePdfRequest)
  ).bytes
const fileWith = async (...drawings: DrawingInput[]): Promise<Uint8Array> =>
  written(await blank(), { drawings })

const annots = async (page = 0) => (await readEditableAnnots(app.bytes(), [page]))[0]!.annots
const boxes = async (page = 0) =>
  (await annots(page)).filter((a): a is SavedFreeTextRead => a.type === 'freetext')
const texts = async (page = 0) => (await boxes(page)).map((a) => a.text)

const layer = (page = 0) => document.querySelectorAll('svg.pdf-ink-layer')[page]!
const textarea = () => document.querySelector<HTMLTextAreaElement>('.pdf-ink-textarea')
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label),
  )!

function pointer(target: Element, type: string, x: number, y: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerType', { value: 'mouse' })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  act(() => void target.dispatchEvent(e))
}
/** The screen scale: jsdom lays nothing out, so the page's own size tells it */
const zoom = () => Number(layer().getAttribute('width')) / 600
/** A press at PDF coordinates of a page */
const press = (x: number, y: number, page = 0) =>
  pointer(layer(page), 'pointerdown', x * zoom(), (800 - y) * zoom())

function type(text: string) {
  const el = textarea()!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const key = (target: EventTarget, k: string, over: KeyboardEventInit = {}) =>
  act(
    () =>
      void target.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...over }),
      ),
  )

const arm = (tool: 'Annotation text box' | 'Pen' | 'Hand highlighter' | 'Eraser') => {
  act(() => button('Annotate').click())
  act(() => button(tool).click())
}

/** Open a new box at PDF coordinates of a page and type into it */
async function typeBox(text: string, page = 0, y = 600) {
  if (
    !document.querySelector('.pdf-ink-textbox .pdf-ink-textbar') &&
    !layer().classList.contains('pdf-ink-textbox')
  )
    arm('Annotation text box')
  press(100, y, page)
  await app.until(textarea, 'the text box editor')
  type(text)
}
/** The save has landed and its reload is done */
const saved = async (n: number) => {
  await app.until(() => app.saves.length >= n, `save ${n}`)
  await app.until(() => document.querySelector('.tb-save-ok'), 'the saved badge')
}
const save = async () => {
  const n = app.saves.length + 1
  act(() => button('Save').click())
  await saved(n)
}
const drag = async (item: Element, dx: number, dy: number) => {
  pointer(item, 'pointerdown', 0, 0)
  pointer(item, 'pointermove', dx * zoom(), -dy * zoom())
  pointer(item, 'pointerup', dx * zoom(), -dy * zoom())
}
const hits = () => [...document.querySelectorAll('.pdf-ink-text-hit')]

vi.setConfig({ testTimeout: 60_000 })

// loading the whole editor takes longer than a test may
beforeAll(() => import('../src/renderer/App'), 120_000)

describe('an open annotation text box', () => {
  it('counts as unsaved and is written by Save', async () => {
    app = await openPdfApp(await blank())
    await typeBox('hello')
    expect(app.dirty()).toBe(true)
    expect(button('Save').hasAttribute('disabled')).toBe(false)
    await save()
    expect(await texts()).toEqual(['hello'])
    expect(textarea()).toBeNull()
    expect(app.dirty()).toBe(false)
  })

  it('is written by Ctrl+S pressed in the box', async () => {
    app = await openPdfApp(await blank())
    await typeBox('hello')
    key(textarea()!, 's', { ctrlKey: true })
    await saved(1)
    expect(await texts()).toEqual(['hello'])
  })

  it('stays, with what was typed, when its page scrolls away and the page grid opens', async () => {
    app = await openPdfApp(await blank())
    await typeBox('hello')
    const el = textarea()!
    scrollTo(el.closest('[data-idx]')!, false)
    await app.idle()
    expect(textarea()).toBe(el)
    expect(document.activeElement).toBe(el)
    act(() => button('View').click())
    act(() => button('Page grid').click())
    expect(textarea()).toBeNull()
    expect(app.dirty()).toBe(true)
    act(() => button('Page grid').click())
    await app.until(textarea, 'the text box after the page grid')
    expect(textarea()!.value).toBe('hello')
    await save()
    expect(await texts()).toEqual(['hello'])
  })

  it('is written by closing with Save and by an export, and goes into a Save As copy', async () => {
    app = await openPdfApp(await blank())
    let answer: unknown = null
    app.api.sendCloseSaveResult = (ok: boolean) => void (answer = ok)
    await typeBox('closing')
    app.emit('onCloseSaveRequest', { flushAll: true })
    await app.until(() => answer !== null, 'the close save')
    expect(answer).toBe(true)
    expect(await texts()).toEqual(['closing'])

    let copied: unknown = null
    app.api.sendSaveAsResult = (ok: unknown) => void (copied = ok)
    await typeBox('copied', 0, 500)
    app.emit('onSaveAsRequest', '/copy.pdf')
    act(() => (document.querySelector('.pdf-modal .primary') as HTMLElement).click())
    await app.until(() => copied !== null, 'the copy')
    const copy = app.saves.at(-1)!
    expect(copy.targetPath).toBe('/copy.pdf')
    expect(copy.drawings.map((d) => d.kind === 'freetext' && d.text)).toEqual(['copied'])

    // an export flushes the unsaved edits into the file first
    await save()
    await typeBox('exported', 0, 400)
    app.emit('onExportImagesRequest')
    await app.until(async () => (await texts()).length === 3, 'the export save')
    expect(await texts()).toEqual(['closing', 'copied', 'exported'])
  })

  it('that no font can draw stops the close and stays open; the rest is saved', async () => {
    app = await openPdfApp(await blank())
    await typeBox('kept')
    key(textarea()!, 'Enter', { ctrlKey: true })
    await app.until(() => !textarea(), 'the first box')
    await typeBox('\u{1F600}', 0, 500)
    let answer: unknown = null
    app.api.sendCloseSaveResult = (ok: boolean) => void (answer = ok)
    app.emit('onCloseSaveRequest', { flushAll: true })
    await app.until(() => answer !== null, 'the close save')
    expect(answer).toBe(false)
    expect(textarea()!.value).toBe('\u{1F600}')
    expect(textarea()!.readOnly).toBe(false)
    expect(app.dirty()).toBe(true)
    expect(await texts()).toEqual(['kept'])
  })

  it('goes into the recovery copy without being closed', async () => {
    app = await openPdfApp(await blank())
    let copy: SavePdfRequest | null = null
    app.api.writeRecoveryCopy = async (r: SavePdfRequest) => {
      copy = r
      return 'written'
    }
    await typeBox('hello')
    app.emit('onRecoveryFlushRequest')
    await app.until(() => copy, 'the recovery copy')
    expect(copy!.drawings.map((d) => d.kind === 'freetext' && d.text)).toEqual(['hello'])
    expect(textarea()!.value).toBe('hello')
    expect(app.saves).toHaveLength(0)
  })

  it('is put in once when it is finished twice', async () => {
    app = await openPdfApp(await blank())
    const answers: ((drawable: boolean) => void)[] = []
    app.api.canDrawText = () => new Promise<boolean>((done) => void answers.push(done))
    await typeBox('hello')
    press(400, 100)
    press(400, 100)
    expect(textarea()!.readOnly).toBe(true)
    await app.idle()
    act(() => answers.forEach((answer) => answer(true)))
    await app.until(() => !textarea(), 'the box to close')
    app.api.canDrawText = async () => true
    await save()
    expect(await texts()).toEqual(['hello'])
  })

  it('wraps at the page edge, and a drag leaves it on its page', async () => {
    app = await openPdfApp(await blank())
    arm('Annotation text box')
    press(400, 600)
    await app.until(textarea)
    type('a long sentence that does not fit in what is left of the page from here')
    expect(textarea()!.classList.contains('wraps')).toBe(true)
    await save()
    const [wide] = await boxes()
    expect(wide!.rect[2]).toBeLessThanOrEqual(600)
    expect(wide!.rect[3] - wide!.rect[1]).toBeGreaterThan(30)

    act(() => button('Annotation text box').click())
    await app.until(() => hits().length === 1, 'the saved box')
    await drag(hits()[0]!, 900, 900)
    await save()
    const [moved] = await boxes()
    expect(moved!.rect[2]).toBeCloseTo(600, 1)
    expect(moved!.rect[3]).toBeCloseTo(800, 1)
  })
})

describe('an autosave while a text box is open', () => {
  const autosave = async () => {
    const n = app.saves.length + 1
    act(() => void window.dispatchEvent(new Event('blur')))
    await app.until(() => app.saves.length >= n, 'the autosave')
    await app.until(() => document.querySelector('.tb-save-ok'), 'the saved badge')
  }
  const open = async (bytes: Uint8Array) => {
    app = await openPdfApp(bytes)
    const toggle = document.querySelector<HTMLInputElement>('.autosave-toggle input')!
    if (!toggle.checked) act(() => toggle.click())
  }

  it('writes the text and leaves the box, its caret and its keyboard alone', async () => {
    await open(await blank())
    await typeBox('hello')
    const el = textarea()!
    el.setSelectionRange(2, 2)
    await autosave()
    expect(await texts()).toEqual(['hello'])
    expect(app.dirty()).toBe(false)
    expect(textarea()).toBe(el)
    expect(document.activeElement).toBe(el)
    expect(el.selectionStart).toBe(2)
    expect(el.readOnly).toBe(false)

    // what is typed on goes into the same box, at the next autosave and when it is finished
    type('hello world, a little longer than before')
    expect(app.dirty()).toBe(true)
    await autosave()
    expect(await texts()).toEqual(['hello world, a little longer than before'])
    type('the end')
    key(textarea()!, 'Enter', { ctrlKey: true })
    await app.until(() => !textarea(), 'the box to close')
    await save()
    expect(await texts()).toEqual(['the end'])
    expect((await boxes())[0]!.rect[3] - (await boxes())[0]!.rect[1]).toBeLessThan(30)
  })

  it('is taken back with Escape, for a new box and for a changed one', async () => {
    await open(await fileWith(box('before', 300)))
    await typeBox('half a thought')
    await autosave()
    expect(await texts()).toEqual(['before', 'half a thought'])
    key(textarea()!, 'Escape')
    expect(textarea()).toBeNull()
    await save()
    expect(await texts()).toEqual(['before'])

    press(110, 310)
    await app.until(textarea, 'the saved box')
    expect(textarea()!.value).toBe('before')
    type('changed')
    await autosave()
    expect(await texts()).toEqual(['changed'])
    key(textarea()!, 'Escape')
    await save()
    expect(await texts()).toEqual(['before'])
  })

  it('does not delete a box that was just emptied to be typed again', async () => {
    await open(await fileWith(box('before', 300)))
    arm('Annotation text box')
    await app.idle(50)
    press(110, 310)
    await app.until(textarea, 'the saved box')
    type('')
    act(() => void window.dispatchEvent(new Event('blur')))
    await app.idle(50)
    expect(app.saves).toHaveLength(0)
    expect(app.dirty()).toBe(true)
    type('after')
    await autosave()
    expect(await texts()).toEqual(['after'])
  })
})

describe('changes made while a save is running', () => {
  it('leave the box open that was only looked at, on the box as it is saved', async () => {
    app = await openPdfApp(await blank())
    await typeBox('first')
    key(textarea()!, 'Enter', { ctrlKey: true })
    await app.until(() => !textarea())
    press(110, 595)
    await app.until(textarea, 'the pending box')
    await save()
    expect(textarea()!.value).toBe('first')
    type('first plus more')
    key(textarea()!, 'Enter', { ctrlKey: true })
    await app.until(() => !textarea())
    expect(app.dirty()).toBe(true)
    await save()
    expect(await texts()).toEqual(['first plus more'])
  })

  /** Start a save whose answer waits, change things, let it finish */
  const during = async (change: () => Promise<void> | void) => {
    const release = app.holdSave()
    const n = app.saves.length + 1
    act(() => button('Save').click())
    await app.until(() => app.saves.length >= n, 'the save to start')
    await change()
    await act(async () => release())
    await saved(n)
  }

  it('to a box the save is writing go into that box', async () => {
    app = await openPdfApp(await blank())
    await typeBox('first')
    key(textarea()!, 'Enter', { ctrlKey: true })
    await app.until(() => !textarea())
    await during(async () => {
      press(110, 595)
      await app.until(textarea, 'the pending box')
      expect(textarea()!.value).toBe('first')
      type('first and second')
      key(textarea()!, 'Enter', { ctrlKey: true })
      await app.until(() => !textarea())
    })
    expect(app.dirty()).toBe(true)
    await save()
    expect(await texts()).toEqual(['first and second'])
  })

  it('to a box an autosave writes while it is typed in, or left with Escape', async () => {
    app = await openPdfApp(await blank())
    const toggle = document.querySelector<HTMLInputElement>('.autosave-toggle input')!
    if (!toggle.checked) act(() => toggle.click())
    const autosaving = async (change: () => Promise<void> | void) => {
      const release = app.holdSave()
      const n = app.saves.length + 1
      act(() => void window.dispatchEvent(new Event('blur')))
      await app.until(() => app.saves.length >= n, 'the autosave to start')
      await change()
      await act(async () => release())
      await saved(n)
    }
    await typeBox('typed')
    await autosaving(async () => {
      type('typed on and finished')
      key(textarea()!, 'Enter', { ctrlKey: true })
      await app.until(() => !textarea())
    })
    expect(await texts()).toEqual(['typed'])
    await save()
    expect(await texts()).toEqual(['typed on and finished'])

    await typeBox('never mind', 0, 300)
    await autosaving(() => key(textarea()!, 'Escape'))
    expect(await texts()).toContain('never mind')
    await save()
    expect(await texts()).toEqual(['typed on and finished'])
  })

  it('to a moved and a second saved box survive, from where the save left them', async () => {
    app = await openPdfApp(await fileWith(box('one', 600), box('two', 300), box('three', 100)))
    await app.until(() => hits().length === 3, 'the saved boxes')
    await drag(hits()[0]!, 100, 0)
    await drag(hits()[1]!, 100, 0)
    await drag(hits()[2]!, 100, 0)
    await during(async () => {
      // moved again, deleted, and moved back
      await drag(hits()[0]!, 50, 20)
      await drag(hits()[2]!, -100, 0)
      pointer(hits()[1]!, 'pointerdown', 0, 0)
      pointer(hits()[1]!, 'pointerup', 0, 0)
      act(() => (document.querySelector('.pdf-del-popup-danger') as HTMLElement).click())
    })
    expect(app.dirty()).toBe(true)
    await save()
    const left = await boxes()
    expect(left.map((a) => [a.text, ...a.rect.slice(0, 2).map(Math.round)])).toEqual([
      ['one', 250, 620],
      ['three', 100, 100],
    ])
    expect(app.dirty()).toBe(false)
    expect(document.querySelector('.pdf-toast-notice')).toBeNull()
  })

  it('take back a new box and an erased stroke the save has written', async () => {
    app = await openPdfApp(await blank())
    arm('Pen')
    const stroke = (y: number) => {
      pointer(layer(), 'pointerdown', 100 * zoom(), y * zoom())
      pointer(layer(), 'pointermove', 200 * zoom(), y * zoom())
      pointer(layer(), 'pointerup', 300 * zoom(), y * zoom())
    }
    stroke(100)
    stroke(130)
    await during(() => {
      act(() => button('Eraser').click())
      pointer(layer(), 'pointerdown', 200 * zoom(), 100 * zoom())
      pointer(layer(), 'pointerup', 200 * zoom(), 100 * zoom())
    })
    const inks = async () =>
      (await annots()).filter((a): a is SavedInkRead => a.type === 'ink').flatMap((a) => a.paths)
    expect(await inks()).toHaveLength(2)
    await save()
    const rest = await inks()
    expect(rest).toHaveLength(1)
    expect(rest[0]![1]).toBeCloseTo(670, 0)
  })

  it('by an eraser press that began before the save can be undone', async () => {
    app = await openPdfApp(await blank())
    arm('Pen')
    for (const y of [100, 130]) {
      pointer(layer(), 'pointerdown', 100 * zoom(), y * zoom())
      pointer(layer(), 'pointermove', 200 * zoom(), y * zoom())
      pointer(layer(), 'pointerup', 300 * zoom(), y * zoom())
    }
    await save()
    await app.idle(50)
    act(() => button('Eraser').click())
    pointer(layer(), 'pointerdown', 200 * zoom(), 100 * zoom())
    await save()
    await app.idle(50)
    pointer(layer(), 'pointermove', 200 * zoom(), 130 * zoom())
    expect(app.dirty()).toBe(true)
    expect(button('Undo').hasAttribute('disabled')).toBe(false)
  })
})

it('moving a saved text box renews the recovery copy', async () => {
  app = await openPdfApp(await fileWith(box('one', 600)))
  const copies: SavePdfRequest[] = []
  app.api.writeRecoveryCopy = async (r: SavePdfRequest) => {
    copies.push(r)
    return 'written'
  }
  await app.until(() => hits().length === 1, 'the saved box')
  await drag(hits()[0]!, 50, 0)
  app.emit('onRecoveryFlushRequest')
  await app.until(() => copies.length === 1, 'the first copy')
  await drag(hits()[0]!, 50, 0)
  app.emit('onRecoveryFlushRequest')
  await app.until(() => copies.length === 2, 'the second copy')
  expect(copies.map((c) => c.annotMoves!.map((m) => Math.round(m.dx)))).toEqual([[50], [100]])
})

it('one notice names everything a save had to leave out', async () => {
  app = await openPdfApp(await blank())
  const real = app.api.save as (r: SavePdfRequest) => Promise<object>
  app.api.save = async (r: SavePdfRequest) => ({
    ...(await real(r)),
    skippedRewrites: [{ replaceKey: 'k', pageIndex: 1, objNum: 4, reason: 'not-found' }],
    skippedAnnotMoves: [{ moveIndex: 0, pageIndex: 2, objNum: 5, reason: 'not-found' }],
  })
  await typeBox('hello')
  await save()
  const notice = document.querySelector('.pdf-toast-notice span')!.textContent!
  expect(notice.split('\n')).toHaveLength(2)
  expect(notice).toMatch(/2[\s\S]*3/)
})

describe('an open text box and what the person asks for next', () => {
  const autosave = async () => {
    const n = app.saves.length + 1
    act(() => void window.dispatchEvent(new Event('blur')))
    await app.until(() => app.saves.length >= n, 'the autosave')
    await app.until(() => document.querySelector('.tb-save-ok'), 'the saved badge')
  }
  const open = async (bytes: Uint8Array) => {
    app = await openPdfApp(bytes)
    const toggle = document.querySelector<HTMLInputElement>('.autosave-toggle input')!
    if (!toggle.checked) act(() => toggle.click())
  }
  const reopen = async (y: number, page = 0) => {
    if (!layer(page).classList.contains('pdf-ink-textbox')) arm('Annotation text box')
    await app.idle(50)
    press(110, y, page)
    await app.until(textarea, 'the saved box')
  }
  const click = (label: string) => act(() => button(label).click())
  const closed = () => app.until(() => !textarea(), 'the box to close')

  it('is finished by their Save, so that Escape does not go back past it', async () => {
    await open(await blank())
    await typeBox('a paragraph')
    await autosave()
    expect(app.dirty()).toBe(false)
    key(textarea()!, 's', { ctrlKey: true })
    await closed()
    key(document.body, 'Escape')
    await app.idle(50)
    expect(app.dirty()).toBe(false)
    expect(await texts()).toEqual(['a paragraph'])

    // an export and a copy settle it too
    await typeBox('exported', 0, 500)
    await autosave()
    app.emit('onExportImagesRequest')
    await closed()
    let copied: unknown = null
    app.api.sendSaveAsResult = (ok: unknown) => void (copied = ok)
    await typeBox('copied', 0, 400)
    await autosave()
    app.emit('onSaveAsRequest', '/copy.pdf')
    act(() => (document.querySelector('.pdf-modal .primary') as HTMLElement).click())
    await app.until(() => copied !== null, 'the copy')
    expect(textarea()).toBeNull()
    expect(await texts()).toEqual(['a paragraph', 'exported', 'copied'])
  })

  it('keeps its text when an autosave could not write it and that is undone', async () => {
    await open(await fileWith(box('before', 300)))
    const real = app.api.save
    const failing = async () => {
      const n = app.saves.length
      let asked = false
      app.api.save = async () => {
        asked = true
        return { ok: false, error: 'external-modified' }
      }
      act(() => void window.dispatchEvent(new Event('blur')))
      await app.until(() => asked, 'the autosave')
      await app.idle(50)
      expect(app.saves).toHaveLength(n)
      app.api.save = real
    }
    await typeBox('hello')
    await failing()
    click('Undo')
    expect(textarea()!.value).toBe('hello')
    expect(app.dirty()).toBe(true)
    click('Done')
    await closed()
    await save()
    expect(await texts()).toEqual(['before', 'hello'])

    // the same on a box of the file: it is still that box, not a second one
    await reopen(310)
    type('after')
    await failing()
    click('Undo')
    expect(app.dirty()).toBe(true)
    click('Done')
    await closed()
    await save()
    expect((await texts()).sort()).toEqual(['after', 'hello'])
  })

  it('of another program waits, unsaved, until it is finished', async () => {
    const theirs = await PDFDocument.load(await fileWith(box('theirs', 300)))
    const [ref] = theirs.getPage(0).node.Annots()!.asArray()
    theirs.context.lookup(ref, PDFDict).delete(PDFName.of('GenOfficeText'))
    await open(await theirs.save())
    expect((await boxes())[0]!.ours).toBeNull()
    await reopen(310)
    type('changed')
    act(() => void window.dispatchEvent(new Event('blur')))
    await app.idle(100)
    expect(app.saves).toHaveLength(0)
    expect(app.dirty()).toBe(true)
    key(textarea()!, 'Escape')
    expect(app.dirty()).toBe(false)
    expect((await boxes())[0]).toMatchObject({ text: 'theirs', ours: null })
    await reopen(310)
    type('changed')
    await save()
    expect((await boxes())[0]).toMatchObject({ text: 'changed', ours: { font: 'arial' } })
  })

  it('keeps its caret when an autosave renumbers its page, and waits for a composed letter', async () => {
    await open(await blank())
    act(() => button('Pages').click())
    await typeBox('on two', 1)
    click('Done')
    await closed()
    // the first page goes
    act(() => button('Pages').click())
    act(() => button('Delete page').click())
    const remaining = () => document.querySelectorAll('svg.pdf-ink-layer').length === 2
    await app.until(remaining, 'two pages')
    await reopen(590)
    const el = textarea()!
    type('on two!')
    el.setSelectionRange(2, 2)
    act(() => void el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })))
    act(() => void window.dispatchEvent(new Event('blur')))
    await app.idle(100)
    expect(app.saves).toHaveLength(0)
    act(() => void el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
    await autosave()
    expect(await texts()).toEqual(['on two!'])
    await app.until(textarea, 'the box on its page')
    expect(textarea()!.selectionStart).toBe(2)
    expect(textarea()!.selectionEnd).toBe(2)
    expect(document.activeElement).toBe(textarea())
  })

  it('opened again near the bottom moves up as it grows, and goes on fitting its text', async () => {
    await open(await blank())
    await typeBox('note', 0, 30)
    await save()
    const [before] = await boxes()
    await reopen(20)
    type('note, and quite a bit more of it than there was\nline two\nline three\nline four')
    click('Done')
    await closed()
    await save()
    const [after] = await boxes()
    expect(after!.rect[1]).toBeGreaterThanOrEqual(0)
    expect(after!.rect[3] - after!.rect[1]).toBeCloseTo(4 * 14 * 1.2 + 4, 0)
    expect(after!.rect[2] - after!.rect[0]).toBeGreaterThan(3 * (before!.rect[2] - before!.rect[0]))
  })
})

describe('a page turned under text boxes', () => {
  /** Where an annotation lies on the page as it is shown, and how many lines its text has */
  const shown = async () => {
    const doc = await PDFDocument.load(app.bytes())
    const page = doc.getPage(0)
    const [a] = await boxes()
    const dict = doc.context.lookup(PDFRef.of(a!.objNum), PDFDict)
    const ap = dict.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N')) as PDFRawStream
    const lines = new TextDecoder('latin1')
      .decode(decodePDFRawStream(ap).decode())
      .match(/T[jJ]\b/g)!.length
    return { rotate: page.getRotation().angle, rect: a!.rect, lines, bbox: ap.dict.toString() }
  }
  const turn = () => {
    act(() => button('Pages').click())
    act(() => button('Rotate right').click())
  }

  it.each(['turned', 'turned and back', 'opened on the turned page, and back'])(
    'takes an open one with it: %s',
    async (how) => {
      const back = how !== 'turned'
      app = await openPdfApp(
        await fileWith(box('Meeting notes for today', 40, { rect: [100, 40, 300, 64] })),
      )
      await app.until(() => hits().length === 1, 'the saved box')
      if (how.startsWith('opened')) turn()
      for (let i = 0; i < 2; i++) {
        pointer(hits()[0]!, 'pointerdown', 0, 0)
        pointer(hits()[0]!, 'pointerup', 0, 0)
      }
      await app.until(textarea, 'the editor')
      type('Meeting notes for today!')
      if (!how.startsWith('opened')) turn()
      if (back) act(() => button('Undo').click())
      await save()
      const { rotate, rect, lines } = await shown()
      expect(rotate).toBe(back ? 0 : 90)
      expect(lines).toBe(1)
      const [x0, y0, x1, y1] = rect
      expect(Math.min(x0, y0, 600 - x1, 800 - y1)).toBeGreaterThanOrEqual(0)
      // about the same middle of the paper, upright as the page is shown
      if (how.startsWith('opened')) {
        // it did not fit sideways that near the edge, so it opened a little further in
        expect(Math.abs(x0 - 100)).toBeLessThan(5)
        expect(Math.abs(y1 - 64)).toBeLessThan(50)
      } else if (back) expect([x0, y1]).toEqual([expect.closeTo(100, 0), expect.closeTo(64, 0)])
      else expect((y0 + y1) / 2 < 130 && x1 - x0 < y1 - y0).toBe(true)
    },
  )

  /** A box of one line, 200 wide, on a page turned a quarter: in the file, or not saved yet */
  const openTurned = async (how: string) => {
    let bytes = await fileWith(box('Meeting notes for today', 400, { rect: [100, 400, 300, 424] }))
    if (how === 'saved') bytes = await written(bytes, { rotations: [{ pageIndex: 0, delta: 90 }] })
    app = await openPdfApp(bytes)
    if (how !== 'saved') turn()
  }

  it.each(['saved', 'not saved'])('opens one at its own width, the turn %s', async (how) => {
    await openTurned(how)
    await app.until(() => hits().length === 1, 'the saved box')
    for (let i = 0; i < 2; i++) {
      pointer(hits()[0]!, 'pointerdown', 0, 0)
      pointer(hits()[0]!, 'pointerup', 0, 0)
    }
    await app.until(textarea, 'the editor')
    type('Meeting notes for today!')
    await save()
    const { rotate, rect, lines } = await shown()
    expect([rotate, lines]).toEqual([90, 1])
    expect(rect[3] - rect[1]).toBeGreaterThan(rect[2] - rect[0])
  })

  it.each(['saved', 'not saved'])('widens one from its own width, the turn %s', async (how) => {
    await openTurned(how)
    await app.until(() => hits().length === 1, 'the saved box')
    pointer(hits()[0]!, 'pointerdown', 0, 0)
    pointer(hits()[0]!, 'pointerup', 0, 0)
    await drag(document.querySelector('.pdf-ink-text-handle')!, 20, 0)
    await app.until(
      () => app.dirty() && !document.querySelector('.pdf-ink-text-handle'),
      'the edit',
    )
    await save()
    const { rotate, rect, lines } = await shown()
    expect(rotate).toBe(90)
    expect(lines).toBe(1)
    expect(rect[3] - rect[1]).toBeCloseTo(200 + (20 * 800) / 600, 0)
  })
})

describe('a drag that a save lands in', () => {
  const land = async (change: () => void, release: (item: Element) => void) => {
    const go = app.holdSave()
    const n = app.saves.length + 1
    act(() => button('Save').click())
    await app.until(() => app.saves.length >= n, 'the save to start')
    change()
    await act(async () => go())
    await saved(n)
    await app.until(() => hits().length === 1, 'the box in the saved file')
    release(hits()[0]!)
  }

  it.each(['over the box', 'elsewhere'])('moves the box, let go %s', async (where) => {
    app = await openPdfApp(await fileWith(box('one', 600)))
    await app.until(() => hits().length === 1, 'the saved box')
    await drag(hits()[0]!, 100, 0)
    const drop = (item: Element) => {
      const target = where === 'elsewhere' ? layer() : item
      pointer(target, 'pointermove', 50 * zoom(), 0)
      pointer(target, 'pointerup', 50 * zoom(), 0)
      expect(document.querySelectorAll('.pdf-ink-selected')).toHaveLength(0)
    }
    await land(() => pointer(hits()[0]!, 'pointerdown', 0, 0), drop)
    await save()
    expect((await boxes()).map((a) => Math.round(a.rect[0]))).toEqual([250])

    expect(document.querySelector('.pdf-toast-notice')).toBeNull()
  })

  it('moves a box that was new when the drag began', async () => {
    app = await openPdfApp(await blank())
    await typeBox('new', 0, 600)
    act(() => button('Done').click())
    await app.until(() => !textarea(), 'the box to close')
    act(() => button('Annotation text box').click())
    await app.until(() => hits().length === 1, 'the pending box')
    await land(
      () => pointer(hits()[0]!, 'pointerdown', 0, 0),
      () => {
        pointer(layer(), 'pointermove', 50 * zoom(), 0)
        pointer(layer(), 'pointerup', 50 * zoom(), 0)
      },
    )
    await save()
    expect((await boxes()).map((a) => Math.round(a.rect[0]))).toEqual([150])
  })
})

it('an undo during an autosave leaves the open box on what is back', async () => {
  app = await openPdfApp(await fileWith(box('before', 600)))
  const toggle = document.querySelector<HTMLInputElement>('.autosave-toggle input')!
  if (!toggle.checked) act(() => toggle.click())
  arm('Annotation text box')
  await app.idle(50)
  press(110, 610)
  await app.until(textarea, 'the saved box')
  type('changed')
  const release = app.holdSave()
  act(() => void window.dispatchEvent(new Event('blur')))
  await app.until(() => app.saves.length === 1, 'the autosave to start')
  act(() => button('Undo').click())
  await act(async () => release())
  await saved(1)
  expect(await texts()).toEqual(['changed'])
  key(textarea()!, 'Escape')
  expect(app.dirty()).toBe(true)
  await save()
  expect(await texts()).toEqual(['before'])
})

it('a click picks a highlighter stroke that is not saved yet; a press there does not move it', async () => {
  app = await openPdfApp(await blank(1))
  arm('Hand highlighter')
  for (const [name, x] of [
    ['pointerdown', 100],
    ['pointermove', 200],
    ['pointerup', 300],
  ] as const)
    pointer(layer(), name, x * zoom(), 100 * zoom())
  act(() => button('Hand highlighter').click())
  const page = layer().parentElement!
  const mark = () => page.querySelector<SVGGElement>('.pdf-ink-multiply .pdf-draw-shape')!
  expect(mark().style.pointerEvents).toBe('none')
  pointer(page.querySelector('.pdf-page-content')!, 'click', 200 * zoom(), 100 * zoom())
  expect(mark().style.pointerEvents).toBe('stroke')
  act(() => document.querySelector<HTMLElement>('.pdf-del-popup-danger')!.click())
  expect(mark()).toBeNull()
})

describe('what a save wrote is found again', () => {
  const HANGUL = '가나다라마바사아자차카타파하가나다라마바사아자차카타파하'
  const autosave = async () => {
    const n = app.saves.length + 1
    act(() => void window.dispatchEvent(new Event('blur')))
    await app.until(() => app.saves.length >= n, 'the autosave')
    await app.until(() => document.querySelector('.tb-save-ok'), 'the saved badge')
    await app.idle(50)
  }
  const open = async (bytes: Uint8Array, autosaves = false) => {
    app = await openPdfApp(bytes)
    const toggle = document.querySelector<HTMLInputElement>('.autosave-toggle input')!
    if (toggle.checked !== autosaves) act(() => toggle.click())
  }
  const click = (label: string) => act(() => button(label).click())
  const done = async () => {
    click('Done')
    await app.until(() => !textarea(), 'the box to close')
  }
  const during = async (change: () => Promise<void> | void) => {
    const release = app.holdSave()
    const n = app.saves.length + 1
    click('Save')
    await app.until(() => app.saves.length >= n, 'the save to start')
    await change()
    await act(async () => release())
    await saved(n)
  }
  const penStroke = (...points: [number, number][]) => {
    const at = (type: string, [x, y]: [number, number]) =>
      pointer(layer(), type, x * zoom(), (800 - y) * zoom())
    at('pointerdown', points[0]!)
    for (const p of points.slice(1)) at('pointermove', p)
    at('pointerup', points.at(-1)!)
  }
  const strokes = async (page = 0) =>
    (await annots(page))
      .filter((a): a is SavedInkRead => a.type === 'ink')
      .flatMap((a) => a.paths.map((p) => [Math.round(p[0]!), Math.round(p[1]!)]))

  it('an open box that grew and moved up at the page bottom is written once', async () => {
    await open(await blank(), true)
    await typeBox(HANGUL, 0, 28)
    await autosave()
    // the save made it taller and moved it up
    const sent = app.saves[0]!.drawings[0] as Extract<DrawingInput, { kind: 'freetext' }>
    const [wrote] = await boxes()
    expect(wrote!.rect[1]).toBe(0)
    expect(wrote!.rect[3]).toBeGreaterThan(sent.rect[3] + 1)
    expect(sent.rect[1]).toBeGreaterThan(1)
    expect(app.dirty()).toBe(false)

    type(`${HANGUL}가`)
    await autosave()
    expect(await texts()).toEqual([`${HANGUL}가`])
    expect(app.dirty()).toBe(false)
    key(textarea()!, 'Escape')
    await save()
    expect(await texts()).toEqual([])
  })

  it.each(['undone', 'changed'])('such a box %s during the save', async (what) => {
    // an old box with the same text in the same column is not taken for it
    await open(await fileWith(box(HANGUL, 300, { rect: [100, 300, 296, 320.8] })))
    await app.until(() => hits().length === 1, 'the old box')
    await typeBox(HANGUL, 0, 28)
    await done()
    await during(async () => {
      if (what === 'undone') return click('Undo')
      press(110, 20)
      await app.until(textarea, 'the pending box')
      type('short')
      await done()
    })
    expect(await texts()).toEqual([HANGUL, HANGUL])
    expect(app.dirty()).toBe(true)
    await save()
    expect(await texts()).toEqual(what === 'undone' ? [HANGUL] : [HANGUL, 'short'])
    expect((await boxes())[0]!.rect[3]).toBeCloseTo(320.8, 1)
  })

  it('a dot undone during the save goes', async () => {
    await open(await blank())
    arm('Pen')
    penStroke([100, 600], [200, 600], [300, 600])
    penStroke([330, 600])
    await during(() => click('Undo'))
    expect(await strokes()).toHaveLength(2)
    expect(app.dirty()).toBe(true)
    await save()
    expect(await strokes()).toEqual([[100, 600]])
  })

  it('on a blank page put in before it: retyped text', async () => {
    await open(await blank(1))
    click('Pages')
    click('Insert blank page')
    await app.until(() => document.querySelectorAll('svg.pdf-ink-layer').length === 2, 'the page')
    await typeBox('one', 1)
    await done()
    await during(async () => {
      press(110, 595, 1)
      await app.until(textarea, 'the pending box')
      type('one and more')
      await done()
    })
    expect(await texts(1)).toEqual(['one'])
    expect(app.dirty()).toBe(true)
    await save()
    expect(await texts(1)).toEqual(['one and more'])
    expect(document.querySelector('.pdf-toast-notice')).toBeNull()
  })

  it('on the last page after a blank one put in before it: an undone stroke', async () => {
    await open(await blank(2))
    click('Pages')
    click('Insert blank page')
    await app.until(() => document.querySelectorAll('svg.pdf-ink-layer').length === 3, 'the page')
    arm('Pen')
    const last = (y: number) => {
      for (const [name, x] of [
        ['pointerdown', 100],
        ['pointermove', 200],
        ['pointerup', 300],
      ] as const)
        pointer(layer(2), name, x * zoom(), (800 - y) * zoom())
    }
    last(600)
    last(500)
    await during(() => click('Undo'))
    expect(await strokes(2)).toHaveLength(2)
    expect(app.dirty()).toBe(true)
    await save()
    expect(await strokes(2)).toEqual([[100, 600]])
  })

  it('an autosave leaves a short new box near the right edge where it is', async () => {
    await open(await blank(), true)
    arm('Annotation text box')
    press(580, 600)
    await app.until(textarea, 'the text box editor')
    type('abc')
    const place = () => {
      const { left, top } = textarea()!.closest<HTMLElement>('.pdf-ink-textbox')!.style
      return [left, top]
    }
    const before = place()
    await autosave()
    expect(app.saves).toHaveLength(1)
    expect(place()).toEqual(before)
    expect((await boxes())[0]!.rect[0] * zoom()).toBeCloseTo(Number.parseFloat(before[0]!), 0)
    // and it goes on from there
    type('abcd')
    expect(place()).toEqual(before)
  })
})

describe('the box the writer made of one', () => {
  const page = async (rotate: number, crop: boolean): Promise<[Uint8Array, PageGeom]> => {
    const doc = await PDFDocument.create()
    const p = doc.addPage([600, 800])
    p.setRotation(degrees(rotate))
    if (crop) p.setCropBox(50, 60, 400, 500)
    const geom = crop
      ? { pw: 400, ph: 500, x0: 50, y0: 60, rot: rotate }
      : { pw: 600, ph: 800, rot: rotate }
    return [await doc.save(), geom]
  }

  it.each(
    [0, 90, 180, 270].flatMap((r) => [
      [r, false],
      [r, true],
    ]) as [number, boolean][],
  )('at the bottom of a page turned by %i (cropped: %s)', async (rotate, crop) => {
    const [bytes, geom] = await page(rotate, crop)
    const height = rotate % 180 === 0 ? geom.ph : geom.pw
    const at = (bottom: number, h = 20.8, lines = 3) => {
      const [ax, ay] = viewToPdf(geom, 40, height - bottom - h)
      const [bx, by] = viewToPdf(geom, 190, height - bottom)
      const rect = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
      return box('가나다라마바사아자차'.repeat(lines), 0, { rect })
    }
    // the last one all but fills the page: it moves up only as far as the top lets it
    const full = at(4, height - 10, Math.ceil(height / 16.8) + 2)
    for (const sent of [at(0.7), at(7), at(14), at(16.7), at(120), full]) {
      const other = at(200)
      const request = { path: '', markups: [], drawings: [other, sent], formValues: [], stamps: [] }
      const out = await applySaveRequest(bytes, request as unknown as SavePdfRequest)
      const file = (await readEditableAnnots(out.bytes, [0]))[0]!.annots
      expect(file).toHaveLength(2)
      expect(writtenAnnotOf(sent, file, geom)).toBe(file[1])
      expect(writtenAnnotOf(other, file, geom)).toBe(file[0])
    }
  })
})
