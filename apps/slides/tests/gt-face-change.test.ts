import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as opentype from 'opentype.js'
import type { RunStyle } from '@genoffice/pptx-render'

// The harfbuzz wasm only resolves in electron builds; ground-truth measuring never shapes
vi.mock('../../../node_modules/harfbuzzjs/dist/harfbuzz.js', () => ({ default: vi.fn() }))
vi.mock('../../../node_modules/harfbuzzjs/dist/harfbuzz.wasm?asset', () => ({ default: '' }))

import {
  createSystemFontMetrics,
  getPrivateFontData,
  listPrivateFontFaces,
  registerEmbeddedFonts,
  resetFontRegistry,
  setUserFontDir,
} from '../src/main/fonts'
import { refineComplexWidths } from '../src/main/shaped-metrics'

// A deck embeds a subset of a family whose unused glyphs are blank and zero-width (the
// characters show as missing); the user then installs the full font through the app's font
// store. Layout widths must follow the face the renderer draws from then on — a width measured
// on the subset kept for the full face draws those characters on top of their neighbours.

const FAMILY = 'Zz Swap Sans'
const UPM = 1000

function sfnt(missingAdvance: number): Uint8Array {
  const box = (adv: number) => {
    const p = new opentype.Path()
    if (!adv) return p
    p.moveTo(50, 0)
    p.lineTo(50, 700)
    p.lineTo(adv - 50, 700)
    p.lineTo(adv - 50, 0)
    p.close()
    return p
  }
  const font = new opentype.Font({
    familyName: FAMILY,
    styleName: 'Regular',
    unitsPerEm: UPM,
    ascender: 800,
    descender: -200,
    glyphs: [
      new opentype.Glyph({
        name: '.notdef',
        unicode: 0,
        advanceWidth: 500,
        path: new opentype.Path(),
      }),
      new opentype.Glyph({ name: 'A', unicode: 65, advanceWidth: 600, path: box(600) }),
      // 'B' is the character the subset left out: blank, and zero-width when missingAdvance is 0
      new opentype.Glyph({
        name: 'B',
        unicode: 66,
        advanceWidth: missingAdvance,
        path: box(missingAdvance),
      }),
    ],
  })
  return new Uint8Array(font.toArrayBuffer())
}

/**
 * A renderer page as far as refineComplexWidths sees it: FontFaces registered from the bytes
 * main serves, and measureText drawing with the newest face of the family (Chromium matches the
 * last added face among equal descriptors).
 */
function rendererPage() {
  type Face = { family: string; adv: Map<string, number>; upm: number }
  const faces: Face[] = []
  class FontFace {
    family: string
    weight: string
    style: string
    status = 'loaded'
    adv = new Map<string, number>()
    upm = UPM
    constructor(family: string, data: ArrayBuffer, desc: { weight: string; style: string }) {
      this.family = family
      this.weight = desc.weight
      this.style = desc.style
      const f = opentype.parse(data)
      this.upm = f.unitsPerEm
      for (const ch of 'AB') {
        const gid = f.charToGlyphIndex(ch)
        if (gid) this.adv.set(ch, f.glyphs.get(gid).advanceWidth ?? 0)
      }
    }
    load() {
      return Promise.resolve(this)
    }
  }
  const fontSet = {
    add: (f: Face) => faces.push(f),
    delete: (f: Face) => {
      const i = faces.indexOf(f)
      if (i >= 0) faces.splice(i, 1)
      return i >= 0
    },
    forEach: (cb: (f: Face) => void) => faces.forEach(cb),
  }
  const ctx = {
    font: '',
    measureText(text: string) {
      const fam = /100px ["']([^"']+)["']/.exec(this.font)?.[1]
      const face = [...faces].reverse().find((f) => f.family === fam)
      let w = 0
      // glyphs the face lacks fall back to some other font, 0.5em here
      for (const ch of text) w += face?.adv.has(ch) ? (face.adv.get(ch)! / face.upm) * 100 : 50
      return { width: w }
    },
  }
  const window: Record<string, unknown> = {
    slidesApi: {
      privateFontFaces: async () => listPrivateFontFaces(),
      privateFontData: async (id: string) => getPrivateFontData(id),
    },
  }
  const document = { fonts: fontSet, createElement: () => ({ getContext: () => ctx }) }
  const wc = {
    executeJavaScript: (code: string) =>
      new Function('window', 'document', 'FontFace', `return ${code}`)(
        window,
        document,
        FontFace,
      ) as Promise<unknown>,
  }
  return { wc }
}

const style: RunStyle = { fontFamily: FAMILY, fontSizePx: 100, bold: false, italic: false }
const store = mkdtempSync(join(tmpdir(), 'slides-gt-face-change-'))
afterAll(() => rmSync(store, { recursive: true, force: true }))

/** First layout pass, renderer ground truth for the misses, second pass (what openAndBuild does). */
async function layoutWidth(text: string, page: ReturnType<typeof rendererPage>) {
  const m = createSystemFontMetrics()
  m.measure(text, style)
  await refineComplexWidths(page.wc)
  return createSystemFontMetrics().measure(text, style)
}

describe('ground-truth widths after the face behind a family changes', () => {
  it('a deck reopened after installing the full font measures the installed face', async () => {
    setUserFontDir(store)
    resetFontRegistry()
    registerEmbeddedFonts([{ typeface: FAMILY, style: 'regular', sfnt: sfnt(0) }])

    // Opened with only the embedded subset: 'B' is blank and zero-width, measured and drawn alike
    const before = rendererPage()
    expect(await layoutWidth('B', before)).toBe(0)

    // "Install font file": the full font lands in the store and the registry is rebuilt
    writeFileSync(join(store, `${FAMILY}.ttf`), sfnt(600))
    resetFontRegistry()

    // The deck opened again in a new tab (fresh renderer, same main process)
    const fresh = rendererPage()
    // the installed face draws 'B' 0.6em wide; laying it out 0 wide stacks it on its neighbour
    expect(await layoutWidth('B', fresh)).toBeCloseTo(60, 3)
  })

  it('the tab that was open during the install swaps its face before measuring', async () => {
    // The install happens while the deck is open: the renderer that registered the subset
    // earlier must not keep measuring (and drawing) with it.
    const store2 = mkdtempSync(join(tmpdir(), 'slides-gt-face-change-tab-'))
    try {
      setUserFontDir(store2)
      resetFontRegistry()
      registerEmbeddedFonts([
        { typeface: 'Zz Swap Tab', style: 'regular', sfnt: renamed(sfnt(0), 'Zz Swap Tab') },
      ])
      const tab = rendererPage()
      const tabStyle = { ...style, fontFamily: 'Zz Swap Tab' }
      const m1 = createSystemFontMetrics()
      m1.measure('AB', tabStyle)
      await refineComplexWidths(tab.wc)
      expect(createSystemFontMetrics().measure('AB', tabStyle)).toBeCloseTo(60, 3)

      writeFileSync(join(store2, 'Zz Swap Tab.ttf'), renamed(sfnt(600), 'Zz Swap Tab'))
      resetFontRegistry()
      const m2 = createSystemFontMetrics()
      m2.measure('AB', tabStyle)
      await refineComplexWidths(tab.wc)
      // laid out and drawn with the installed face: 'A' + 'B' = 1.2em
      expect(createSystemFontMetrics().measure('AB', tabStyle)).toBeCloseTo(120, 3)
    } finally {
      rmSync(store2, { recursive: true, force: true })
    }
  })
})

/** The same sfnt under another family name (a second family keeps the cases independent). */
function renamed(bytes: Uint8Array, family: string): Uint8Array {
  const f = opentype.parse(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  )
  const glyphs = [] as opentype.Glyph[]
  for (let i = 0; i < f.glyphs.length; i++) glyphs.push(f.glyphs.get(i))
  const out = new opentype.Font({
    familyName: family,
    styleName: 'Regular',
    unitsPerEm: f.unitsPerEm,
    ascender: f.ascender,
    descender: f.descender,
    glyphs,
  })
  return new Uint8Array(out.toArrayBuffer())
}
