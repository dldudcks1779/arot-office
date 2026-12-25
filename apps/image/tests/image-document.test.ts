import type { ImageCommand } from '@genoffice/image-engine'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EngineClient } from '../src/renderer/engine/client'
import { ImageDocument } from '../src/renderer/engine/image-document'

/** Stands in for the worker: answers when told to. */
class FakeEngine {
  head = 0
  fail = false
  /** how many files were made */
  files = 0
  readonly previews: { commands: ImageCommand[]; answer(): Promise<void> }[] = []
  private size = { width: 3200, height: 1600 }

  frame = (width = this.size.width, height = this.size.height) => ({
    width,
    height,
    close() {
      this.width = 0
    },
  })

  private state = () => ({
    info: { ...this.size, layers: [], history: [], position: 0, head: this.head },
    frame: this.frame(),
  })

  call(name: string, ...args: unknown[]): Promise<unknown> {
    if (name === 'open') {
      const source = { format: 'png', animated: false, deep: false }
      return Promise.resolve({ source, ...this.state() })
    }
    if (name === 'preview') {
      return new Promise((resolve) => {
        this.previews.push({
          commands: args[0] as ImageCommand[],
          answer: async () => {
            resolve(this.frame(1600, 800))
            await settled()
          },
        })
      })
    }
    if (name === 'encode') {
      const bytes = new Uint8Array([++this.files])
      return Promise.resolve({ bytes, ...this.size })
    }
    if (this.fail) return Promise.reject(new Error('refused'))
    this.head = name === 'undo' ? 0 : this.head + 1
    return Promise.resolve(this.state())
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve))
const brighter = (brightness: number): ImageCommand[] => [{ op: 'brightnessContrast', brightness }]

describe('the open picture', () => {
  let engine: FakeEngine
  let doc: ImageDocument
  const open = (restored = false) =>
    doc.open({ filePath: 'C:/a.png', bytes: new Uint8Array(4), sizeBytes: 4, restored })

  beforeEach(async () => {
    engine = new FakeEngine()
    doc = new ImageDocument(engine as unknown as EngineClient)
    await open()
  })

  it('is unsaved after an edit and not after undoing it', async () => {
    expect(doc.getView()!.dirty).toBe(false)
    await doc.apply('invert', [{ op: 'invert' }])
    expect(doc.getView()!.dirty).toBe(true)
    await doc.undo()
    expect(doc.getView()!.dirty).toBe(false)
  })

  it('stays unsaved when an edit came while it was being saved', async () => {
    await doc.apply('invert', [{ op: 'invert' }])
    const written = doc.getView()!.info.head
    await doc.apply('sepia', [{ op: 'sepia' }])
    doc.markSaved('C:/a.png', 10, written)
    expect(doc.getView()!.dirty).toBe(true)
  })

  it('is unsaved from the start when it was brought back after a crash', async () => {
    await open(true)
    expect(doc.getView()!.dirty).toBe(true)
    await doc.apply('invert', [{ op: 'invert' }])
    await doc.undo()
    expect(doc.getView()!.dirty).toBe(true)
  })

  it('works out only the latest of many slider moves', async () => {
    for (const value of [1, 2, 3, 4]) doc.tryOut(brighter(value))
    expect(engine.previews).toHaveLength(1)
    await engine.previews[0].answer()
    expect(engine.previews.map((p) => p.commands)).toEqual([brighter(1), brighter(4)])
    await engine.previews[1].answer()
    expect(engine.previews).toHaveLength(2)
    // shrunk for speed, but it stands for the full size
    expect(doc.getView()!.shown).toMatchObject({ width: 3200, height: 1600 })
    expect(doc.getView()!.shown.bitmap.width).toBe(1600)
  })

  it('does not show a trial that arrives after it was dropped', async () => {
    doc.tryOut(brighter(9))
    doc.tryOut([])
    await engine.previews[0].answer()
    expect(doc.getView()!.shown.bitmap.width).toBe(3200)
    doc.tryOut(brighter(9))
    await doc.apply('invert', [{ op: 'invert' }])
    await engine.previews[1].answer()
    expect(doc.getView()!.shown.bitmap.width).toBe(3200)
  })

  it('saves the file whose size was shown, and makes a new one after an edit', async () => {
    const choice = { format: 'jpeg', quality: 80, maxBytes: null, keepMetadata: true } as const
    const shown = await doc.encode(choice)
    expect(await doc.encode({ ...choice })).toBe(shown)
    await doc.encode({ ...choice, maxBytes: 500 })
    expect(engine.files).toBe(2)
    await doc.apply('invert', [{ op: 'invert' }])
    await doc.encode({ ...choice, maxBytes: 500 })
    expect(engine.files).toBe(3)
  })

  it('keeps showing the picture when an edit is refused', async () => {
    doc.tryOut(brighter(9))
    await engine.previews[0].answer()
    engine.fail = true
    await expect(doc.apply('invert', [{ op: 'invert' }])).rejects.toThrow('refused')
    expect(doc.getView()).toMatchObject({ busy: false, dirty: false })
    expect(doc.getView()!.shown.bitmap.width).toBe(3200)
  })
})
