/** The widths the editor gives the engine for the Hangul of fonts it has no widths for. */
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { STUDIO_PATCHES, applyPatch } from '../scripts/rhwp-patches.mjs'
import { HANGUL_FACES_MODULE, measureHangulFaces } from '../studio-plugin/hangul-faces.mjs'

const FACE = {
  id: 0,
  family: '강원교육모두 Bold',
  font: '100.000px "강원교육모두 Bold", serif',
  text: '가나',
}

/** A canvas context whose font can be rewritten, as the studio's substitution does. */
function canvas(widths: Record<string, number>, rewrite = (font: string) => font) {
  let font = '10px sans-serif'
  const measureText = vi.fn((text: string) => ({ width: widths[text] ?? 0 }))
  return {
    measureText,
    get font() {
      return font
    },
    set font(value: string) {
      font = rewrite(value)
    },
  }
}

describe('measureHangulFaces', () => {
  it('measures each syllable of a font that is on the PC, in the asked order', () => {
    const context = canvas({ 가: 80, 나: 74 })
    expect(
      measureHangulFaces(
        [FACE],
        () => context,
        () => true,
      ),
    ).toEqual([{ id: 0, advances: [80, 74] }])
  })

  it('leaves a font the PC does not have to the engine, without touching the canvas', () => {
    const create = vi.fn(() => canvas({ 가: 92, 나: 92 }))
    expect(measureHangulFaces([FACE], create, () => false)).toEqual([{ id: 0 }])
    expect(create).not.toHaveBeenCalled()
  })

  it('does not take the width of a stand-in for the font’s', () => {
    const context = canvas({ 가: 92, 나: 92 }, (font) => font.replace(/"[^"]*", /, ''))
    expect(
      measureHangulFaces(
        [FACE],
        () => context,
        () => true,
      ),
    ).toEqual([{ id: 0 }])
    expect(context.measureText).not.toHaveBeenCalled()
  })

  it('reads the family whatever the quotes and spacing', () => {
    const context = canvas({ 가: 80, 나: 80 }, (font) =>
      font.replace('"강원교육모두 Bold"', "'강원교육모두  bold'"),
    )
    expect(
      measureHangulFaces(
        [FACE],
        () => context,
        () => true,
      )[0]!.advances,
    ).toEqual([80, 80])
  })

  it('refuses a width no Hangul glyph can have', () => {
    for (const width of [0, 201, Number.NaN]) {
      const context = canvas({ 가: 80, 나: width })
      expect(
        measureHangulFaces(
          [FACE],
          () => context,
          () => true,
        ),
      ).toEqual([{ id: 0 }])
    }
  })

  it('answers every face by its id, and none when there is no canvas', () => {
    const faces = [FACE, { ...FACE, id: 1, family: 'Missing' }]
    const context = canvas({ 가: 80, 나: 80 })
    expect(
      measureHangulFaces(
        faces,
        () => context,
        (name) => name !== 'Missing',
      ),
    ).toEqual([{ id: 0, advances: [80, 80] }, { id: 1 }])
    expect(
      measureHangulFaces(
        [FACE],
        () => null,
        () => true,
      ),
    ).toEqual([{ id: 0 }])
  })
})

/** rhwp-studio/src/core/canvas-metric-session.ts at the pinned tag, without its comments. */
const SESSION_SOURCE = `import { CanvasSupplementalMetricProvider } from './supplemental-text-metrics.ts';
import type { SupplementalMetricGeneration, SupplementalMetricRequest } from './supplemental-text-metrics.ts';

export interface CanvasMetricDocument {
  collectCanvasMetricRequests(document: number, fonts: number): string;
  registerCanvasMetricReplies(document: number, fonts: number, revision: number, json: string): boolean;
  selectCanvasMetrics(enabled: boolean): boolean;
}

export class CanvasMetricSession {
  private provider = new CanvasSupplementalMetricProvider();
  private epoch = 0;

  async prepare(doc, generation, backend, isCurrent, fontsReady, createContext): Promise<boolean> {
    const epoch = ++this.epoch;
    const stale = (): boolean => epoch !== this.epoch || !isCurrent();
    this.provider.reset(generation);
      await fontsReady();
      const batch = JSON.parse(doc.collectCanvasMetricRequests(generation.document, generation.fonts)) as {
        revision: number; requests: SupplementalMetricRequest[];
      };
      const result = await this.provider.prepare(generation, batch.requests, fontsReady, createContext);
      if (stale() || result.status === 'stale') return false;
      const replies = result.metrics;
      const registered = doc.registerCanvasMetricReplies(generation.document, generation.fonts, batch.revision, JSON.stringify(replies));
      const selected = doc.selectCanvasMetrics(replies.length > 0);
      return registered || selected;
  }
}
`

describe('studio-hangul-faces patch', () => {
  /** Runs the patched session once against a fake engine; returns the engine's calls. */
  async function prepare(
    batch: object,
    options: { installed?: string[]; oldEngine?: boolean } = {},
  ) {
    const patched = applyPatch('studio-hangul-faces', SESSION_SOURCE)
    const { outputText } = ts.transpileModule(patched, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const modules: Record<string, object> = {
      [HANGUL_FACES_MODULE]: { measureHangulFaces },
      './local-fonts.ts': {
        resolveLocalFont: (name: string) => (options.installed?.includes(name) ? { name } : null),
      },
      './supplemental-text-metrics.ts': {
        CanvasSupplementalMetricProvider: class {
          reset() {}
          async prepare(_: object, requests: object[]) {
            return { status: 'ready', metrics: requests }
          }
        },
      },
    }
    const exports: { CanvasMetricSession?: new () => { prepare(...args: unknown[]): unknown } } = {}
    runInNewContext(outputText, { exports, require: (name: string) => modules[name] })
    const calls: [string, unknown][] = []
    const engine = {
      collectCanvasMetricRequests: () => JSON.stringify({ revision: 7, ...batch }),
      registerCanvasMetricReplies: () => (calls.push(['register', null]), true),
      selectCanvasMetrics: (on: boolean) => (calls.push(['select', on]), on),
      ...(options.oldEngine
        ? {}
        : {
            supplyCanvasHangulAdvances: (_d: number, _f: number, revision: number, json: string) =>
              calls.push(['hangul', [revision, JSON.parse(json)]]),
          }),
    }
    await new exports.CanvasMetricSession!().prepare(
      engine,
      { document: 1, fonts: 1 },
      'canvas2d',
      () => true,
      async () => {},
      () => canvas({ 가: 80, 나: 80 }),
    )
    return calls
  }

  it('gives the engine the Hangul widths first, and keeps them on without other replies', async () => {
    expect(
      await prepare({ requests: [], hangulFaces: [FACE] }, { installed: [FACE.family] }),
    ).toEqual([
      ['hangul', [7, [{ id: 0, advances: [80, 80] }]]],
      ['register', null],
      ['select', true],
    ])
  })

  it('says so when the PC lacks the font, and leaves the screen’s widths off', async () => {
    expect(await prepare({ requests: [], hangulFaces: [FACE] })).toEqual([
      ['hangul', [7, [{ id: 0 }]]],
      ['register', null],
      ['select', false],
    ])
  })

  it('keeps the widths measured before on when nothing is asked', async () => {
    expect(await prepare({ requests: [], hangulPrepared: true })).toEqual([
      ['register', null],
      ['select', true],
    ])
    expect(await prepare({ requests: [] })).toEqual([
      ['register', null],
      ['select', false],
    ])
  })

  it('does nothing new with an engine that cannot take them', async () => {
    const faces = { requests: [{ key: 'k' }], hangulFaces: [FACE] }
    expect(await prepare(faces, { installed: [FACE.family], oldEngine: true })).toEqual([
      ['register', null],
      ['select', true],
    ])
  })

  it('is part of the studio build', () => {
    expect(STUDIO_PATCHES).toContain('studio-hangul-faces')
  })
})
