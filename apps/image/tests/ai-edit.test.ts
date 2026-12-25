import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  initImageEngineSync,
  ImageSession,
  type Face,
  type ImageCommand,
} from '@genoffice/image-engine'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawn } from '../src/renderer/engine/protocol'
import type { ImageView } from '../src/renderer/engine/image-document'
import type { ImageAiHost } from '../src/renderer/ai/host'
import { translate } from '../src/renderer/ai/edit-commands'
import { frameFor, instructionFor, wholeFrame } from '../src/renderer/ai/generate'
import { createImageSkill } from '../src/renderer/ai/image-skill'
import { describe as inWords, shownSize } from '../src/renderer/ai/look'

/** Letters are half as wide as they are high; what is drawn stays blank. */
class Canvas {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    const ctx = {
      font: '',
      measureText: (words: string) => ({
        width: (words.length * Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 0)) / 2,
        fontBoundingBoxAscent: 0,
        fontBoundingBoxDescent: 0,
      }),
      getImageData: (_x: number, _y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
      }),
    }
    return new Proxy(ctx, { get: (o, key) => o[key as keyof typeof ctx] ?? (() => {}) })
  }
}

/** The real engine behind the page's side of it. */
class Page implements ImageAiHost {
  readonly session: ImageSession
  source = { format: 'jpeg' as const, animated: false, deep: false }
  moving: Blob | null = null

  constructor(width: number, height: number) {
    const data = new Uint8ClampedArray(width * height * 4).map((_, i) =>
      i % 4 === 3 ? 255 : i % 251,
    )
    this.session = ImageSession.fromPixels({ width, height, data })
  }
  view = () =>
    ({ info: this.session.info(), source: this.source, moving: this.moving }) as ImageView
  selected = () => null
  settle = async () => {}
  edit = async (commands: ImageCommand[], drawn: Drawn[]) => {
    const ids = drawn.map((pixels) => this.session.addResource(pixels))
    this.session.apply(
      'ai',
      commands.map((c) =>
        'resource' in c && c.resource !== undefined ? { ...c, resource: ids[c.resource] } : c,
      ),
    )
  }
  found: Face[] = []
  faces = async () => this.found
  takeBack = async () => false
  shrunk = () => Promise.reject(new Error('not here'))
  preview = () => Promise.reject(new Error('not here'))
}

beforeAll(() => {
  vi.stubGlobal('OffscreenCanvas', Canvas)
  const wasm = createRequire(import.meta.url).resolve(
    '@genoffice/image-engine/pkg/image_engine_bg.wasm',
  )
  initImageEngineSync(readFileSync(wasm))
})

describe('the copy the model sees', () => {
  it('is small enough that no provider shrinks it again', () => {
    for (const picture of [
      { width: 4000, height: 3000 },
      { width: 9000, height: 900 },
      { width: 800, height: 600 },
    ]) {
      const shown = shownSize(picture)
      expect(Math.max(shown.width, shown.height)).toBeLessThanOrEqual(1568)
      expect(shown.width * shown.height).toBeLessThanOrEqual(1_150_000)
      expect(shown.width / shown.height).toBeCloseTo(picture.width / picture.height, 0)
    }
    expect(shownSize({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 })
  })
})

describe('commands from the model', () => {
  const half = { x: 2, y: 2 }
  let page: Page
  const run = (...commands: unknown[]) => translate(commands, page.view().info, half)

  beforeEach(() => {
    page = new Page(400, 200)
  })

  it('are in the pixels it was shown, and stay inside the picture', () => {
    const region = { x: 150, y: 80, width: 100, height: 100 }
    expect(run({ op: 'mosaic', region }).commands).toEqual([
      { op: 'mosaic', region: { x: 300, y: 160, width: 100, height: 40 }, blockSize: 17 },
    ])
    expect(run({ op: 'blur', radius: 3 }).commands).toEqual([{ op: 'blur', radius: 6 }])
    expect(() =>
      run({ op: 'invert' }, { op: 'crop', region: { x: 300, y: 0, width: 9, height: 9 } }),
    ).toThrow('commands[1]: the region is empty or outside the picture, which is 200 x 100 now')
  })

  it('count in the picture as the commands before left it', async () => {
    const { commands, scale } = run(
      { op: 'crop', region: { x: 50, y: 0, width: 100, height: 100 } },
      { op: 'resize', percent: 25 },
      { op: 'rotate', degrees: 90 },
      { op: 'sepia', region: { x: 50, y: 0, width: 80, height: 50 } },
    )
    expect(commands).toEqual([
      { op: 'crop', x: 100, y: 0, width: 200, height: 200 },
      { op: 'resize', width: 50, height: 50 },
      { op: 'rotate', degrees: 90 },
      { op: 'sepia', region: { x: 25, y: 0, width: 25, height: 25 } },
    ])
    await page.edit(commands, [])
    expect(page.view().info).toMatchObject({ width: 50, height: 50 })
    expect(scale).toEqual({ x: 0.5, y: 0.5 })
  })

  it('wait for the engine where only it knows the new size', () => {
    expect(() =>
      run({ op: 'straighten', degrees: 2 }, { op: 'text', text: 'a', at: { x: 0, y: 0 } }),
    ).toThrow('commands[1]: the size after straighten is not known yet')
  })

  it('keep words in the picture, however long they are', async () => {
    const at = { x: 190, y: 95 }
    const { commands, drawn } = run({ op: 'text', text: 'much too long for this', at, size: 40 })
    await page.edit(commands, drawn)
    const [, words] = page.view().info.layers
    expect(words.x).toBeGreaterThanOrEqual(0)
    expect(words.x + words.width).toBeLessThanOrEqual(400)
    expect(words.y + words.height).toBeLessThanOrEqual(200)
  })

  it('erase a small thing where the model saw it', () => {
    expect(run({ op: 'erase', region: { x: 10, y: 10, width: 5, height: 5 } }).commands).toEqual([
      { op: 'erase', region: { x: 20, y: 20, width: 10, height: 10 } },
    ])
  })

  it('highlight a line of words, and number steps in order', async () => {
    const first = run(
      { op: 'highlight', region: { x: 20, y: 30, width: 60, height: 10 } },
      { op: 'number', at: { x: 50, y: 50 } },
      { op: 'number', at: { x: 80, y: 50 } },
      { op: 'number', at: { x: 110, y: 50 }, value: 7 },
      { op: 'number', at: { x: 140, y: 50 } },
    )
    expect(first.commands[0]).toMatchObject({
      op: 'stroke',
      points: [
        [50, 70],
        [150, 70],
      ],
      width: 20,
      opacity: 0.4,
    })
    await page.edit(first.commands, first.drawn)
    const words = inWords(page.view().info, half, null)
    expect([...words.matchAll(/number (\d+), middle at x (\d+)/g)].map((m) => m[1])).toEqual([
      '1',
      '2',
      '7',
      '8',
    ])
    const [, one] = page.view().info.layers
    const changed = run({ op: 'changeNote', note: one.id, value: 5, at: { x: 10, y: 20 } })
    await page.edit(changed.commands, changed.drawn)
    expect(inWords(page.view().info, half, null)).toContain('number 5, middle at x 10, y 20')
    expect(() => run({ op: 'number', at: { x: 1, y: 1 }, value: 1.5 })).toThrow('whole number')
  })

  it('change and delete a note by its number', async () => {
    const added = run(
      { op: 'text', text: 'ab', at: { x: 100, y: 10 }, align: 'center', size: 10 },
      { op: 'arrow', from: { x: 0, y: 0 }, to: { x: 50, y: 50 } },
    )
    await page.edit(added.commands, added.drawn)
    const [, words, arrow] = page.view().info.layers
    expect(words.x + words.width / 2).toBeCloseTo(200, 0)

    const changed = run(
      { op: 'changeNote', note: words.id, text: 'abcd', color: '#00FF00' },
      { op: 'deleteNote', note: arrow.id },
    )
    await page.edit(changed.commands, changed.drawn)
    expect(inWords(page.view().info, half, words.id)).toContain(
      `note ${words.id} (selected by the user): text "abcd"`,
    )
    expect(page.view().info.layers).toHaveLength(2)
    expect(() => run({ op: 'deleteNote', note: arrow.id })).toThrow(`there is no note ${arrow.id}`)
    expect(() => run({ op: 'deleteNote', note: 1 })).toThrow('there is no note 1')
  })

  it.each([
    [{ op: 'explode' }, 'there is no op "explode"'],
    [{ op: 'rotate', degrees: 45 }, 'use straighten'],
    [{ op: 'text', text: 'a', at: { x: 0, y: 0 }, color: 'red' }, 'color must be written like'],
    [{ op: 'crop' }, 'region must be {x, y, width, height}'],
    [null, 'there is no op'],
  ])('say what is wrong with %j', (command, message) => {
    expect(() => run(command)).toThrow(message)
  })
})

describe('the tools', () => {
  let page: Page
  const edited = vi.fn()
  const skill = () =>
    createImageSkill({
      host: () => page,
      generate: () => Promise.reject(new Error('not here')),
      onEdited: edited,
    })
  const call = (of: ReturnType<typeof skill>, input: Record<string, unknown>) =>
    Promise.resolve(of.executeTool({ id: '1', name: 'edit_image', input }))

  beforeEach(() => {
    edited.mockClear()
    page = new Page(400, 200)
  })

  it('cover every face the engine finds but the ones to keep, in one undo step', async () => {
    const face = (x: number, score: number) => ({ x, y: 40, width: 40, height: 50, score })
    page.found = [face(20, 0.9), face(120, 0.9), face(300, 0.6)]
    const tool = skill()
    tool.startRun({ x: 2, y: 2 })
    const cover = (input: Record<string, unknown>) =>
      Promise.resolve(tool.executeTool({ id: '1', name: 'cover_faces', input }))
    const done = await cover({ keep: [{ x: 70, y: 30 }] })
    expect(done.isError).toBeFalsy()
    expect(done.output).toMatch(
      /^Done. Covered 2, .*: 6,15 28x34; 146,15 28x34 \(may not be a face\)$/,
    )
    expect(page.view().info.history).toHaveLength(1)

    expect((await cover({ with: 'a bag' })).isError).toBe(true)
    page.found = []
    const none = await cover({ with: 'sticker' })
    expect(none).toMatchObject({ mutated: false })
    expect(none.output).toContain('no faces were found')
    expect(page.view().info.history).toHaveLength(1)
  })

  it('make one undo step of a call and tell the model what there is now', async () => {
    const tool = skill()
    tool.startRun({ x: 2, y: 2 })
    const done = await call(tool, {
      commands: [
        { op: 'crop', region: { x: 0, y: 0, width: 100, height: 100 } },
        { op: 'box', region: { x: 10, y: 10, width: 20, height: 20 } },
      ],
    })
    expect(done.isError).toBeFalsy()
    expect(done.output).toContain('size: 100 x 100')
    expect(page.view().info.history).toHaveLength(1)
    expect(edited).toHaveBeenCalledWith(2)
  })

  it('change nothing when the engine refuses, and say which command it was', async () => {
    const tool = skill()
    tool.startRun({ x: 1, y: 1 })
    const refused = await call(tool, {
      commands: [{ op: 'invert' }, { op: 'temperature', amount: 900 }],
    })
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('commands[1]: amount is 900; it goes from -100 to 100')
    expect(page.view().info.history).toHaveLength(0)
    expect(edited).not.toHaveBeenCalled()
  })

  it('leave a picture alone that is not the one the model saw', async () => {
    const tool = skill()
    tool.startRun({ x: 1, y: 1 })
    page.source = { ...page.source }
    const commands = [{ op: 'invert' }]
    expect((await call(tool, { commands })).output).toContain('went to another picture')

    tool.startRun({ x: 1, y: 1 })
    page.session.apply('crop', [{ op: 'crop', x: 0, y: 0, width: 50, height: 50 }])
    expect((await call(tool, { commands })).isError).toBe(true)

    tool.startRun({ x: 1, y: 1 })
    page.moving = new Blob()
    expect((await call(tool, { commands })).output).toContain('moving picture')
  })

  it('tell a model without eyes that it has none', () => {
    const tool = skill()
    tool.startRun(null)
    expect(tool.buildContext!()).toContain('you cannot see the open picture')
    tool.startRun({ x: 1, y: 1 })
    expect(tool.buildContext!()).toContain('first attached image')
  })
})

describe('the frame for the image model', () => {
  const photo = { width: 3000, height: 2000 }
  const ratios = { '1:1': 1, '3:2': 1.5, '2:3': 2 / 3 }

  it.each([
    { x: 1400, y: 900, width: 200, height: 200 },
    { x: 0, y: 0, width: 600, height: 100 },
    { x: 2900, y: 500, width: 100, height: 900 },
    { x: 0, y: 1500, width: 3000, height: 500 },
  ])('holds %j, in a shape the model makes', (region) => {
    const { area, ratio } = frameFor(region, photo)
    expect(area.width / area.height).toBeCloseTo(ratios[ratio], 1)
    expect(area.x).toBeLessThanOrEqual(region.x)
    expect(area.y).toBeLessThanOrEqual(region.y)
    expect(area.x + area.width).toBeGreaterThanOrEqual(region.x + region.width)
    expect(area.y + area.height).toBeGreaterThanOrEqual(region.y + region.height)
    expect(area.x + area.width).toBeLessThanOrEqual(photo.width)
    expect(area.y + area.height).toBeLessThanOrEqual(photo.height)
  })

  it('is the whole picture when nothing smaller holds the region', () => {
    const banner = { width: 4000, height: 500 }
    const frame = frameFor({ x: 0, y: 0, width: 3000, height: 500 }, banner)
    expect(frame).toEqual(wholeFrame(banner))
    expect(frame.ratio).toBe('3:2')
  })

  it('says where in it the change belongs', () => {
    const region = { x: 100, y: 100, width: 100, height: 50 }
    const area = { x: 50, y: 50, width: 200, height: 200 }
    const told = instructionFor('a cat', region, { area, ratio: '1:1' })
    expect(told).toContain('from 25% to 75% of its width and 25% to 50% of its height')
    expect(instructionFor('a cat', null, { area, ratio: '1:1' })).toBe('a cat')
  })
})
