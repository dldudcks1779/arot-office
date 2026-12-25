/**
 * What the person does while a save is running (ink/late-ink.ts), in the mounted editor over a
 * real file. The rule: once the save has landed, what is shown and what the next save writes
 * are what the person had when the reload finished. Every kind of pending change of a pen
 * group, a shape, a text box and a text highlight meets every thing that can happen to it.
 */
import { act } from 'react'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applySaveRequest } from '../src/main/save-pdf'
import { readEditableAnnots } from '../src/main/read-editable-annots'
import type { DrawingInput, SavePdfRequest } from '../src/shared/ipc'
import type { SavedEditableAnnot } from '../src/shared/saved-annots'
import { openPdfApp, type PdfApp } from './helpers/pdf-app'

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

vi.setConfig({ testTimeout: 60_000 })
beforeAll(() => {
  ;(SVGElement.prototype as unknown as { setPointerCapture(): void }).setPointerCapture = () => {}
  // loading the whole editor takes longer than a test may
  return import('../src/renderer/App')
}, 120_000)

const color: [number, number, number] = [0, 0, 0]
const textBox = (text: string): DrawingInput => ({
  kind: 'freetext',
  pageIndex: 0,
  rect: [100, 600, 250, 624],
  text,
  fontSize: 14,
  color,
  bold: false,
  font: 'arial',
})
const pen = (...ys: number[]): DrawingInput => ({
  kind: 'ink',
  pageIndex: 0,
  color,
  width: 2,
  tool: 'ballpoint',
  paths: ys.map((y) => [100, y, 300, y]),
})
const square: DrawingInput = {
  kind: 'rect',
  pageIndex: 0,
  color,
  width: 2,
  rect: [100, 500, 300, 600],
}

const fileWith = async (...drawings: DrawingInput[]): Promise<Uint8Array> => {
  const doc = await PDFDocument.create()
  doc.addPage([600, 800])
  const request = { path: '', markups: [], drawings, formValues: [], stamps: [] }
  return (await applySaveRequest(await doc.save(), request as unknown as SavePdfRequest)).bytes
}

/** An annotation in a few words: its kind, what it says or its strokes, and where it is */
const inWords = (a: SavedEditableAnnot): string => {
  const at = (n: number) => String(Math.round(n / 5) * 5)
  if (a.type === 'freetext') return `${a.text}@${at(a.rect[0])},${at(a.rect[3])}`
  if (a.type === 'ink') return a.paths.map((p) => `ink@${at(p[0]!)},${at(p[1]!)}`).join(' ')
  return `${a.type}@${at(a.points[0]!)},${at(a.points[1]!)}`
}
const inFile = async () =>
  (await readEditableAnnots(app.bytes(), [0]))[0]!.annots
    .flatMap((a) => inWords(a).split(' '))
    .sort()

const layer = () => document.querySelector('svg.pdf-ink-layer')!
const zoom = () => Number(layer().getAttribute('width')) / 600
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label),
  )!
const click = (label: string) => act(() => button(label).click())
function pointer(target: Element, type: string, x: number, y: number) {
  const e = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x * zoom(),
    clientY: (800 - y) * zoom(),
  })
  Object.defineProperty(e, 'pointerType', { value: 'mouse' })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  act(() => void target.dispatchEvent(e))
}
const stroke = (target: Element, ...points: [number, number][]) => {
  pointer(target, 'pointerdown', ...points[0]!)
  for (const p of points.slice(1)) pointer(target, 'pointermove', ...p)
  pointer(target, 'pointerup', ...points.at(-1)!)
}

/** Take a tool; null puts away the one in hand */
let inHand: string | null = null
const take = (tool: string | null) => {
  if (inHand === tool) return
  if (inHand === null) click('Annotate')
  click(tool ?? inHand!)
  inHand = tool
}
const write = (y: number) => {
  take('Pen')
  stroke(layer(), [100, y], [200, y], [300, y])
}
const erase = (...ys: number[]) => {
  take('Eraser')
  stroke(layer(), ...ys.map((y): [number, number] => [200, y]))
}
const hit = () => app.until(() => document.querySelector('.pdf-ink-text-hit'), 'the text box')
const textarea = () => document.querySelector<HTMLTextAreaElement>('.pdf-ink-textarea')
const type = (text: string) =>
  act(() => {
    const el = textarea()!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
const retype = async (text: string) => {
  const box = await hit()
  stroke(box, [110, 610])
  stroke(box, [110, 610])
  await app.until(textarea, 'the editor')
  type(text)
  click('Done')
  await app.until(() => !textarea(), 'the editor to close')
}
const remove = async (target: Element) => {
  stroke(target, [110, 610])
  act(() => document.querySelector<HTMLElement>('.pdf-del-popup-danger')!.click())
}
// the page thumbnails draw them too
const pendingShape = () =>
  app.until(() => layer().parentElement!.querySelector('.pdf-draw-shape'), 'the shape')
const saved = async (n: number) => {
  await app.until(() => app.saves.length >= n, `save ${n}`)
  await app.until(() => document.querySelector('.tb-save-ok'), 'the saved badge')
}
const save = async () => {
  const n = app.saves.length + 1
  click('Save')
  await saved(n)
}

type Do = () => Promise<unknown> | unknown
interface Kind {
  file: () => Promise<Uint8Array>
  /** The pending change the save takes along, and what the person has then */
  make: Do
  has: string[]
  /** What an undo of it leaves */
  before: string[]
  /** Changes on top, or on what an undo left: [what is done, what the person has then] */
  change?: [Do, string[]]
  delete?: [Do, string[]]
  move?: [Do, string[]]
  undoChange?: [Do, string[]]
  undoDelete?: [Do, string[]]
  undoMove?: [Do, string[]]
}
const at = (y: number) => `ink@100,${y}`
const drawn = async (text: string) => {
  take('Annotation text box')
  pointer(layer(), 'pointerdown', 100, 624)
  await app.until(textarea, 'the editor')
  type(text)
  click('Done')
  await app.until(() => !textarea(), 'the editor to close')
  take(null)
}
const drag = async () => stroke(await hit(), [110, 610], [160, 600])
const dragShape = async () => {
  take(null)
  stroke(await pendingShape(), [150, 600], [200, 600])
}

const kinds: Record<string, Kind> = {
  'a new pen group': {
    file: () => fileWith(),
    make: () => [700, 670, 640].forEach(write),
    has: [at(640), at(670), at(700)],
    before: [at(670), at(700)],
    change: [() => write(610), [at(610), at(640), at(670), at(700)]],
    delete: [() => erase(700, 640), []],
    move: [dragShape, ['ink@150,700', at(640), at(670)]],
    undoChange: [() => write(610), [at(610), at(670), at(700)]],
    undoDelete: [() => erase(700), [at(670)]],
  },
  'a rewritten pen group': {
    file: () => fileWith(pen(700, 670, 640)),
    make: () => erase(700),
    has: [at(640), at(670)],
    before: [at(640), at(670), at(700)],
    change: [() => erase(670), [at(640)]],
    delete: [() => erase(670, 640), []],
    move: [dragShape, ['ink@150,640', 'ink@150,670']],
    undoChange: [() => erase(640), [at(670), at(700)]],
    undoDelete: [() => erase(700, 640), []],
  },
  'a deleted pen group': {
    file: () => fileWith(pen(700, 670, 640)),
    make: () => erase(700, 640),
    has: [],
    before: [at(640), at(670), at(700)],
    undoChange: [() => erase(670), [at(640), at(700)]],
    undoDelete: [() => erase(700, 640), []],
  },
  'a new shape': {
    file: () => fileWith(),
    make: () => {
      click('Annotate')
      click('Rectangle')
      stroke(
        layer().parentElement!.querySelector('.pdf-draw-layer')!,
        [100, 500],
        [200, 550],
        [300, 600],
      )
      click('Rectangle')
    },
    has: ['square@100,500'],
    before: [],
    delete: [async () => remove(await pendingShape()), []],
    move: [dragShape, ['square@150,500']],
  },
  'a moved shape': {
    file: () => fileWith(),
    make: async () => {
      await kinds['a new shape']!.make()
      await dragShape()
    },
    has: ['square@150,500'],
    before: ['square@100,500'],
    change: [dragShape, ['square@200,500']],
    undoMove: [dragShape, ['square@150,500']],
    undoDelete: [async () => remove(await pendingShape()), []],
  },
  'a deleted shape': {
    file: () => fileWith(square),
    make: () => erase(600),
    has: [],
    before: ['square@100,500'],
    undoDelete: [() => erase(600), []],
  },
  'a new text box': {
    file: () => fileWith(),
    make: () => drawn('one'),
    has: ['one@100,625'],
    before: [],
    change: [() => retype('two'), ['two@100,625']],
    delete: [async () => remove(await hit()), []],
    move: [drag, ['one@150,615']],
    undoChange: [() => drawn('other'), ['other@100,625']],
  },
  'a rewritten text box': {
    file: () => fileWith(textBox('one')),
    make: () => retype('two'),
    has: ['two@100,625'],
    before: ['one@100,625'],
    change: [() => retype('three'), ['three@100,625']],
    delete: [async () => remove(await hit()), []],
    move: [drag, ['two@150,615']],
    undoChange: [() => retype('three'), ['three@100,625']],
    undoDelete: [async () => remove(await hit()), []],
    undoMove: [drag, ['one@150,615']],
  },
  'a moved text box': {
    file: () => fileWith(textBox('one')),
    make: drag,
    has: ['one@150,615'],
    before: ['one@100,625'],
    change: [() => retype('two'), ['two@150,615']],
    delete: [async () => remove(await hit()), []],
    move: [drag, ['one@200,605']],
    undoChange: [() => retype('three'), ['three@100,625']],
    undoDelete: [async () => remove(await hit()), []],
    undoMove: [async () => stroke(await hit(), [110, 610], [110, 560]), ['one@100,575']],
  },
  'a deleted text box': {
    file: () => fileWith(textBox('one')),
    make: async () => remove(await hit()),
    has: [],
    before: ['one@100,625'],
    undoChange: [() => retype('three'), ['three@100,625']],
    undoDelete: [
      async () => {
        // the click that picked it first must not make this one a double click
        await app.idle(500)
        await remove(await hit())
      },
      [],
    ],
    undoMove: [drag, ['one@150,615']],
  },
}

/** Start a save whose answer waits, do something, let it land */
const during = async (what: Do) => {
  const release = app.holdSave()
  const n = app.saves.length + 1
  click('Save')
  await app.until(() => app.saves.length >= n, 'the save to start')
  await what()
  await act(async () => release())
  await saved(n)
}

describe.each(Object.entries(kinds))('%s, while it is being saved', (_name, kind) => {
  const undo = () => click('Undo')
  const cases: [string, Do, string[]][] = [
    ['nothing', () => {}, kind.has],
    ['undo', undo, kind.before],
    [
      'undo and redo',
      () => {
        undo()
        click('Redo')
      },
      kind.has,
    ],
  ]
  for (const name of ['change', 'delete', 'move'] as const)
    if (kind[name]) cases.push([name, ...kind[name]])
  for (const name of ['undoChange', 'undoDelete', 'undoMove'] as const) {
    const then = kind[name]
    if (then)
      cases.push([
        `undo, then ${name.slice(4).toLowerCase()}`,
        async () => {
          undo()
          await then[0]()
        },
        then[1],
      ])
  }

  it.each(cases)('%s', async (_what, what, has) => {
    inHand = null
    app = await openPdfApp(await kind.file())
    await app.idle(50)
    await kind.make()
    await during(what)
    expect(await inFile()).toEqual(kind.has)
    // what is shown: the text boxes of the page, and nothing pending when nothing changed
    const boxes = has.filter((w) => !/^(ink|square)@/.test(w)).length
    take(null)
    await app.until(
      () => document.querySelectorAll('.pdf-ink-text-hit').length === boxes,
      'the boxes shown',
    )
    if (app.dirty()) await save()
    expect(await inFile()).toEqual([...has].sort())
    expect(app.dirty()).toBe(false)
    expect(document.querySelector('.pdf-toast-notice')).toBeNull()
  })
})

it('a text highlight erased or brought back while it is being saved', async () => {
  inHand = null
  const doc = await PDFDocument.load(await fileWith())
  const quads = [[100, 700, 300, 700, 100, 680, 300, 680]]
  const markup = { pageIndex: 0, type: 'highlight', color: [1, 1, 0], quads }
  const request = { path: '', markups: [markup], drawings: [], formValues: [], stamps: [] }
  app = await openPdfApp(
    (await applySaveRequest(await doc.save(), request as unknown as SavePdfRequest)).bytes,
  )
  const highlights = async () => {
    const page = (await PDFDocument.load(app.bytes())).getPage(0)
    return (page.node.Annots()?.asArray() ?? []).filter(
      (ref) =>
        page.doc.context.lookup(ref, PDFDict).get(PDFName.of('Subtype')) ===
        PDFName.of('Highlight'),
    ).length
  }
  const rub = async () => {
    // the page's saved highlights are read a moment after it shows
    await app.idle(100)
    erase(690)
  }
  await rub()
  expect(app.dirty()).toBe(true)
  await during(() => click('Undo'))
  expect(await highlights()).toBe(0)
  expect(app.dirty()).toBe(true)
  // back as a pending highlight: this save writes it, and it is erased meanwhile
  await during(rub)
  expect(await highlights()).toBe(1)
  expect(app.dirty()).toBe(true)
  await save()
  expect(await highlights()).toBe(0)
})

/** Keep PDF.js from finishing a page until the returned function runs */
function holdRenders(): () => void {
  const real = window.requestAnimationFrame
  const waiting: FrameRequestCallback[] = []
  window.requestAnimationFrame = (draw) => waiting.push(draw)
  return () => {
    window.requestAnimationFrame = real
    for (const draw of waiting) real(draw)
  }
}

it('a stroke erased while the saved file is being read back does not bring another one back', async () => {
  inHand = null
  app = await openPdfApp(await fileWith())
  for (const y of [700, 670, 640, 610]) write(y)
  // the new document shows, but its pages are not drawn yet: the reload waits for them
  let shown = false
  app.api.watchDiskFile = () => void (shown = true)
  const release = app.holdSave()
  click('Save')
  await app.until(() => app.saves.length === 1, 'the save to start')
  erase(700)
  const draw = holdRenders()
  await act(async () => release())
  await app.until(() => shown, 'the new document')
  await app.idle(50)
  expect(document.querySelector('.tb-save-ok')).toBeNull()
  erase(670)
  draw()
  await saved(1)
  await save()
  expect(await inFile()).toEqual([at(610), at(640)])
})

it("another program's text box comes back with its text when its change is undone in a save", async () => {
  inHand = null
  const doc = await PDFDocument.load(await fileWith(textBox('theirs')))
  const [ref] = doc.getPage(0).node.Annots()!.asArray()
  doc.context.lookup(ref, PDFDict).delete(PDFName.of('GenOfficeText'))
  app = await openPdfApp(await doc.save())
  await remove(await hit())
  await during(() => click('Undo'))
  // it is drawn this app's way now, and the person is told
  expect(document.querySelector('.pdf-toast-notice')).not.toBeNull()
  await save()
  expect(await inFile()).toEqual(['theirs@100,625'])
})
