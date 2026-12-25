// Mobile PPTX freehand ink tests:
// - Untouched slide byte identity and exact original restoration on undo
// - Cross-compatibility with PC apps/slides loader (inkNodesOf / inkNodeHitTest)
// - Round-trip save -> reopen, eraser drag coalescing, clear slide, cross-slide undo/redo
// - Redaction (REDACT_EXT_URI) false-positive fix and fail-closed safety
// - Two-finger pinch zoom + pan while zoomed, stylus/finger routing, and UI edit bar/sheet
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openPptx } from '@genoffice/pptx-engine'
import { buildRenderSlide } from '@genoffice/pptx-render'
import {
  createMobileClient,
  type MobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { ReaderPosition, ReaderSettings } from '@genoffice/mobile-bridge/readers'
import { setRedactExt } from '../../../packages/pptx-engine/src/redaction-xml'
import {
  encodeInkPayload,
  inkNodeHitTest,
  inkNodesOf,
  strokeBounds,
  type InkRaster,
  type InkStroke,
} from '../../slides/src/renderer/ink'
import type {
  EditorAiContext,
  EditorDocument,
  EditorFrameProps,
  EditorHost,
} from '../src/renderer/editors/editorKind'
import { openDeck } from '../src/renderer/editors/readers/pptx/deck'
import {
  createPptxController,
  PPTX_RENDER_WIDTH_PX,
} from '../src/renderer/editors/readers/pptx/pptxDocument'
import { createPptxEditorKind } from '../src/renderer/editors/readers/pptx/pptxKind'
import { RedactionMarkError } from '../src/renderer/editors/readers/pptx/pptxRedaction'
import { readPptxForAi } from '../src/renderer/editors/readers/pptx/pptxAiText'
import {
  FINGER_TAP_PREFS_KEY,
  PEN_PREFS_KEY,
  saveFingerTapEnabled,
} from '../src/renderer/editors/shared/penInput'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { EditorLayer } from '../src/renderer/shell/EditorLayer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SLOW = 60_000
const PPTX_FIXTURES = resolve(__dirname, '../../../packages/pptx-engine/tests/fixtures')
/** Valid 1x1 transparent PNG base64 used where jsdom has no native canvas encoder. */
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

vi.mock('../../slides/src/renderer/SlideThumb', () => ({
  SlideThumb: (props: { slide: { nodes: readonly unknown[] } }) => (
    <div data-testid="slide-thumb" data-nodes={props.slide.nodes.length} />
  ),
}))

vi.mock('../src/renderer/editors/readers/shared/keepScreenOn', () => ({
  useReaderKeepScreenOn: () => {},
}))

vi.mock('../src/renderer/editors/readers/pptx/images', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../src/renderer/editors/readers/pptx/images')>()
  return {
    ...actual,
    loadSlideImages(urls: readonly string[], onLoaded: (m: Map<string, HTMLImageElement>) => void) {
      let cancelled = false
      queueMicrotask(() => {
        if (!cancelled) onLoaded(new Map(urls.map((u) => [u, document.createElement('img')])))
      })
      return {
        cancel() {
          cancelled = true
        },
      }
    },
  }
})

const fixtureBytes = (relPath: string): Uint8Array =>
  new Uint8Array(readFileSync(resolve(PPTX_FIXTURES, relPath)))
const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string): Uint8Array => new Uint8Array(Buffer.from(b64, 'base64'))

function makeRaster(stroke: InkStroke): InkRaster {
  const bounds = strokeBounds(stroke)
  const rel: InkStroke = {
    ...stroke,
    points: stroke.points.map((p) => ({ x: p.x - bounds.x, y: p.y - bounds.y })),
  }
  return {
    base64: TINY_PNG_BASE64,
    xPx: bounds.x,
    yPx: bounds.y,
    wPx: Math.max(1, bounds.w),
    hPx: Math.max(1, bounds.h),
    payload: encodeInkPayload(rel),
  }
}

async function zipParts(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const zip = await JSZip.loadAsync(bytes)
  const parts = new Map<string, Uint8Array>()
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir) parts.set(name, await entry.async('uint8array'))
  }
  return parts
}

interface Call {
  readonly command: string
  readonly args?: Record<string, unknown>
}

interface Bridge {
  readonly client: MobileClient
  readonly calls: Call[]
  state: { position: ReaderPosition | null; settings: ReaderSettings | null }
}

function makeBridge(bytesBase64: string): Bridge {
  const bridge: Bridge = {
    client: null as unknown as MobileClient,
    calls: [],
    state: { position: null, settings: null },
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      bridge.calls.push({ command, args })
      switch (command) {
        case 'mobile_read_file_bytes':
          return { bytesBase64 } as T
        case 'mobile_readers_get_state':
          return { ...bridge.state } as T
        case 'mobile_readers_set_position':
          bridge.state.position = args!.position as ReaderPosition
          return { ok: true } as T
        case 'mobile_readers_set_settings':
          bridge.state.settings = args!.settings as ReaderSettings
          return { ok: true } as T
        case 'mobile_save_file_bytes':
        case 'mobile_share_file':
          return { ok: true } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  ;(bridge as { client: MobileClient }).client = createMobileClient(transport)
  return bridge
}

const SESSION: MobileDocSession = {
  sessionId: 's-ink',
  docKey: 'doc-ink',
  name: 'Deck.pptx',
  ext: 'pptx',
  format: 'pptx',
  writable: true,
  ephemeral: false,
}

const activeState = (dirty: boolean): ActiveDocState => ({
  session: SESSION,
  dirty,
  isUntitled: false,
  encrypted: false,
  distribution: false,
  trackingDropped: false,
})

const t = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

const mounted: { root: Root; container: HTMLElement }[] = []

async function tick(ms = 10): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, ms))
  })
}

async function waitFor(check: () => boolean, timeoutMs = 20_000): Promise<void> {
  const until = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out waiting')
    await tick()
  }
}

const byTestId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
const byAria = (label: string): HTMLElement | null =>
  document.querySelector(`[aria-label="${label}"]`)

async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to click')
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

function dispatchPointer(
  target: Element,
  type: string,
  init: {
    pointerId?: number
    pointerType?: string
    clientX: number
    clientY: number
    button?: number
    buttons?: number
    coalesced?: Array<{ clientX: number; clientY: number }>
  },
) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: init.pointerId ?? 1,
    pointerType: init.pointerType ?? 'touch',
    clientX: init.clientX,
    clientY: init.clientY,
    button: init.button ?? 0,
    buttons: init.buttons ?? 0,
  })
  if (init.coalesced) {
    Object.defineProperty(ev, 'getCoalescedEvents', {
      value: () =>
        init.coalesced!.map(
          (p) =>
            new PointerEvent(type, {
              pointerId: init.pointerId ?? 1,
              pointerType: init.pointerType ?? 'touch',
              clientX: p.clientX,
              clientY: p.clientY,
            }),
        ),
    })
  }
  act(() => {
    target.dispatchEvent(ev)
  })
}

const originalRect = HTMLElement.prototype.getBoundingClientRect
const originalGetContext = HTMLCanvasElement.prototype.getContext
const originalToDataUrl = HTMLCanvasElement.prototype.toDataURL
let urlSeq = 0

beforeEach(() => {
  window.localStorage.removeItem(PEN_PREFS_KEY)
  window.localStorage.removeItem(FINGER_TAP_PREFS_KEY)
  URL.createObjectURL = () => `blob:ink-test/${++urlSeq}`
  URL.revokeObjectURL = () => {}
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  HTMLElement.prototype.getBoundingClientRect = function () {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 360,
      height: 202.5,
      right: 360,
      bottom: 202.5,
      toJSON: () => ({}),
    } as DOMRect
  }
  // Minimal Canvas2D mock so PC rasterizeStroke works in jsdom
  HTMLCanvasElement.prototype.getContext = (() => ({
    scale: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.toDataURL = () => `data:image/png;base64,${TINY_PNG_BASE64}`
})

afterEach(() => {
  while (mounted.length > 0) {
    const item = mounted.pop()!
    act(() => item.root.unmount())
    item.container.remove()
  }
  HTMLElement.prototype.getBoundingClientRect = originalRect
  HTMLCanvasElement.prototype.getContext = originalGetContext
  HTMLCanvasElement.prototype.toDataURL = originalToDataUrl
  vi.restoreAllMocks()
})

describe('PPTX ink persistence, byte identity, and PC slides compatibility', () => {
  it(
    'keeps untouched slides byte-identical, round-trips through PC apps/slides inkNodesOf, and restores exact bytes on undo',
    async () => {
      const original = fixtureBytes('01_standard_business.pptx')
      const origParts = await zipParts(original)
      const bridge = makeBridge(toBase64(original))
      const controller = createPptxController({
        client: bridge.client,
        docKey: 'doc-byte-id',
        base64: toBase64(original),
      })
      try {
        expect(await controller.waitReady()).toBe('ready')
        expect(controller.slideCount()).toBe(5)

        const penStroke: InkStroke = {
          tool: 'pen',
          color: 'D13438',
          width: 3,
          points: [
            { x: 120, y: 140 },
            { x: 260, y: 180 },
            { x: 340, y: 160 },
          ],
        }
        const hlStroke: InkStroke = {
          tool: 'highlighter',
          color: 'FFE600',
          width: 20,
          points: [
            { x: 400, y: 300 },
            { x: 640, y: 300 },
          ],
        }

        const id1 = controller.addInkStroke(0, makeRaster(penStroke))
        const id2 = controller.addInkStroke(0, makeRaster(hlStroke))
        expect(id1).not.toBeNull()
        expect(id2).not.toBeNull()
        expect(controller.slideInkCount(0)).toBe(2)

        const saved = await controller.saveBytes()
        const savedParts = await zipParts(saved)

        // Untouched slides 2..5 and their rels, presentation, theme, layouts, masters must be byte-identical
        for (const [name, origBytes] of origParts) {
          if (
            name === 'ppt/slides/slide1.xml' ||
            name === 'ppt/slides/_rels/slide1.xml.rels' ||
            name === '[Content_Types].xml'
          ) {
            continue
          }
          expect(savedParts.has(name), `missing part ${name}`).toBe(true)
          expect(
            Buffer.compare(Buffer.from(savedParts.get(name)!), Buffer.from(origBytes)),
            `untouched part changed: ${name}`,
          ).toBe(0)
        }

        // Open the mobile-saved .pptx with the PC apps/slides loader (pptx-engine + pptx-render + ink.ts)
        const pcOpened = await openPptx(saved)
        const pcRender = buildRenderSlide(pcOpened.deck.slides[0]!, pcOpened.deck.size, {
          fitWidthPx: PPTX_RENDER_WIDTH_PX,
          slideNo: 1,
        })
        const pcInk = inkNodesOf(pcRender)
        expect(pcInk).toHaveLength(2)
        expect(pcInk[0]!.stroke.tool).toBe('pen')
        expect(pcInk[0]!.stroke.color).toBe('D13438')
        expect(pcInk[0]!.stroke.width).toBe(3)
        expect(pcInk[1]!.stroke.tool).toBe('highlighter')
        expect(pcInk[1]!.stroke.color).toBe('FFE600')
        expect(pcInk[1]!.stroke.width).toBe(20)
        // PC eraser hit-test hits the stroke and misses far away
        expect(inkNodeHitTest(pcInk[0]!, { x: 260, y: 180 }, 8)).toBe(true)
        expect(inkNodeHitTest(pcInk[0]!, { x: 900, y: 600 }, 8)).toBe(false)
        expect(inkNodeHitTest(pcInk[1]!, { x: 520, y: 300 }, 8)).toBe(true)

        // Undo both strokes -> every single zip part matches original byte-for-byte (0 orphan media)
        controller.undo()
        controller.undo()
        expect(controller.slideInkCount(0)).toBe(0)
        const restored = await controller.saveBytes()
        const restoredParts = await zipParts(restored)
        expect([...restoredParts.keys()].sort()).toEqual([...origParts.keys()].sort())
        for (const [name, origBytes] of origParts) {
          expect(
            Buffer.compare(Buffer.from(restoredParts.get(name)!), Buffer.from(origBytes)),
            `restored part mismatch: ${name}`,
          ).toBe(0)
        }
      } finally {
        controller.dispose()
      }
    },
    SLOW,
  )

  it(
    'reopens saved ink, coalesces eraser drags into one undo step, cleans up media, and jumps slides on undo/redo',
    async () => {
      const original = fixtureBytes('01_standard_business.pptx')
      const bridge1 = makeBridge(toBase64(original))
      const c1 = createPptxController({
        client: bridge1.client,
        docKey: 'doc-reopen-1',
        base64: toBase64(original),
      })
      let savedWithInk: Uint8Array
      try {
        expect(await c1.waitReady()).toBe('ready')
        c1.addInkStroke(
          0,
          makeRaster({
            tool: 'pen',
            color: '111111',
            width: 3,
            points: [
              { x: 100, y: 100 },
              { x: 200, y: 100 },
            ],
          }),
        )
        c1.addInkStroke(
          0,
          makeRaster({
            tool: 'pen',
            color: '0070C0',
            width: 5,
            points: [
              { x: 100, y: 200 },
              { x: 200, y: 200 },
            ],
          }),
        )
        c1.goTo(1)
        c1.addInkStroke(
          1,
          makeRaster({
            tool: 'highlighter',
            color: 'FFE600',
            width: 20,
            points: [
              { x: 150, y: 150 },
              { x: 350, y: 150 },
            ],
          }),
        )
        savedWithInk = await c1.saveBytes()
      } finally {
        c1.dispose()
      }

      // Reopen saved file in a brand-new controller
      const bridge2 = makeBridge(toBase64(savedWithInk))
      const c2 = createPptxController({
        client: bridge2.client,
        docKey: 'doc-reopen-2',
        base64: toBase64(savedWithInk),
      })
      try {
        expect(await c2.waitReady()).toBe('ready')
        expect(c2.slideInkCount(0)).toBe(2)
        expect(c2.slideInkCount(1)).toBe(1)

        // Erase both strokes on slide 0 as ONE coalesced drag gesture
        c2.hold('test', [0])
        const inkIds0 = inkNodesOf(c2.entry(0)!.slide!).map((entry) => entry.node.sourceId)
        expect(inkIds0).toHaveLength(2)

        expect(c2.eraseInkElements(0, [inkIds0[0]!], 'drag-1')).toBe(1)
        expect(c2.eraseInkElements(0, [inkIds0[1]!], 'drag-1')).toBe(1)
        expect(c2.slideInkCount(0)).toBe(0)

        // One single undo restores BOTH strokes from the coalesced drag
        c2.undo()
        expect(c2.slideInkCount(0)).toBe(2)

        // Redo removes both again, and clearSlideInk on slide 1 clears slide 1 in one step
        c2.redo()
        expect(c2.slideInkCount(0)).toBe(0)
        c2.goTo(1)
        expect(c2.clearSlideInk(1)).toBe(1)
        expect(c2.slideInkCount(1)).toBe(0)

        // Cross-slide undo jumps back from slide 1 to slide 0 on the second undo
        c2.undo()
        expect(c2.current()).toBe(1)
        expect(c2.slideInkCount(1)).toBe(1)
        c2.undo()
        expect(c2.current()).toBe(0)
        expect(c2.slideInkCount(0)).toBe(2)

        // Clear all ink and verify no orphan PNGs remain beyond original fixture media
        c2.clearSlideInk(0)
        c2.clearSlideInk(1)
        const cleaned = await c2.saveBytes()
        const origMedia = [...(await zipParts(original)).keys()].filter((k) =>
          k.startsWith('ppt/media/'),
        )
        const cleanedMedia = [...(await zipParts(cleaned)).keys()].filter((k) =>
          k.startsWith('ppt/media/'),
        )
        expect(cleanedMedia.sort()).toEqual(origMedia.sort())
      } finally {
        c2.dispose()
      }
    },
    SLOW,
  )

  it(
    'restores <p:timing> animations on undo after erasing an animated ink stroke, even when followed by another stroke and save',
    async () => {
      // Build a deck with one ink stroke on slide 1 that has a PowerPoint <p:timing> animation
      const base = fixtureBytes('01_standard_business.pptx')
      const seedBridge = makeBridge(toBase64(base))
      const seedCtrl = createPptxController({
        client: seedBridge.client,
        docKey: 'doc-timing-seed',
        base64: toBase64(base),
      })
      let seededBytes: Uint8Array
      try {
        expect(await seedCtrl.waitReady()).toBe('ready')
        seedCtrl.addInkStroke(
          0,
          makeRaster({
            tool: 'pen',
            color: 'D13438',
            width: 3,
            points: [
              { x: 100, y: 120 },
              { x: 240, y: 160 },
            ],
          }),
        )
        seededBytes = await seedCtrl.saveBytes()
      } finally {
        seedCtrl.dispose()
      }

      const zip = await JSZip.loadAsync(seededBytes)
      const s1Path = 'ppt/slides/slide1.xml'
      const s1Xml = await zip.file(s1Path)!.async('string')
      const inkIdMatch = /<p:cNvPr\b[^>]*\bid="(\d+)"[^>]*\bname="aislides-ink\b/.exec(s1Xml)
      expect(inkIdMatch).not.toBeNull()
      const spid = inkIdMatch![1]!
      const timingXml =
        `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">` +
        `<p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq">` +
        `<p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>` +
        `<p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
        `<p:childTnLst><p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect">` +
        `<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr>` +
        `<p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
        `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>` +
        `<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
        `<p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par>` +
        `</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst>` +
        `</p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`
      zip.file(s1Path, s1Xml.replace('</p:sld>', `${timingXml}</p:sld>`))
      const animatedBytes = await zip.generateAsync({ type: 'uint8array' })

      const bridge = makeBridge(toBase64(animatedBytes))
      const ctrl = createPptxController({
        client: bridge.client,
        docKey: 'doc-timing-test',
        base64: toBase64(animatedBytes),
      })
      try {
        expect(await ctrl.waitReady()).toBe('ready')
        ctrl.hold('test', [0])
        const inkIds = inkNodesOf(ctrl.entry(0)!.slide!).map((entry) => entry.node.sourceId)
        expect(inkIds).toHaveLength(1)

        // Erase animated ink -> engine prunes its <p:timing> from slide.bodySuffix
        expect(ctrl.eraseInkElements(0, [inkIds[0]!])).toBe(1)
        const afterEraseXml = await (
          await JSZip.loadAsync(await ctrl.saveBytes())
        )
          .file(s1Path)!
          .async('string')
        expect(afterEraseXml).not.toContain('<p:timing>')

        // Undo erase, then draw a second stroke and save -> original <p:timing> must survive verbatim
        ctrl.undo()
        ctrl.addInkStroke(
          0,
          makeRaster({
            tool: 'highlighter',
            color: 'FFE600',
            width: 20,
            points: [
              { x: 300, y: 200 },
              { x: 500, y: 200 },
            ],
          }),
        )
        const savedAfterUndoAndDraw = await ctrl.saveBytes()
        const savedXml = await (
          await JSZip.loadAsync(savedAfterUndoAndDraw)
        )
          .file(s1Path)!
          .async('string')
        const savedTimingMatch = /<p:timing>[\s\S]*?<\/p:timing>/.exec(savedXml)
        expect(savedTimingMatch).not.toBeNull()
        expect(savedTimingMatch![0]).toBe(timingXml)
      } finally {
        ctrl.dispose()
      }
    },
    SLOW,
  )
})

describe('PPTX ink redaction safety (deck.ts marksAtOpen false-positive fix)', () => {
  const SECRET = 'TOP-SECRET-9876'

  async function redactedSlideDeck(): Promise<Uint8Array> {
    const zip = await JSZip.loadAsync(fixtureBytes('01_standard_business.pptx'))
    const path = 'ppt/slides/slide1.xml'
    const xml = await zip.file(path)!.async('string')
    // Wrap the first <a:r> with a redaction mark and secret text, plus add a redacted picture
    // maliciously named with the aislides-ink prefix to prove eraser cannot touch it.
    const markedRun = `<a:r>${setRedactExt('<a:rPr lang="en-US"/>', 'secret-id')}<a:t>${SECRET}</a:t></a:r>`
    const redactedPic =
      `<p:pic><p:nvPicPr><p:cNvPr id="999" name="aislides-ink decoy" descr='${encodeInkPayload({
        tool: 'pen',
        color: '111111',
        width: 3,
        points: [{ x: 10, y: 10 }],
      })}'/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
      '<p:blipFill><a:blip r:embed="rId2"/></p:blipFill>' +
      setRedactExt(
        '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100000" cy="100000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>',
        'passport',
      ) +
      '</p:pic>'
    const patched = xml
      .replace(/<a:r>[\s\S]*?<\/a:r>/, markedRun)
      .replace('</p:spTree>', `${redactedPic}</p:spTree>`)
    zip.file(path, patched)
    return zip.generateAsync({ type: 'uint8array' })
  }

  const aiCtx: EditorAiContext = {
    getMode: () => 'edit',
    getCapabilities: () => ({
      writable: true,
      encrypted: false,
      distribution: false,
      isUntitled: false,
    }),
    switchToEdit: () => {},
    setUndo: () => {},
    getLang: () => 'ko',
  }

  it(
    'keeps AI reading unblocked with {{label}} intact when ink is added or erased on a redacted slide, and protects redacted pictures',
    async () => {
      const input = await redactedSlideDeck()
      const bridge = makeBridge(toBase64(input))
      const controller = createPptxController({
        client: bridge.client,
        docKey: 'doc-redact-ink',
        base64: toBase64(input),
      })
      try {
        expect(await controller.waitReady()).toBe('ready')
        // Decoy redacted picture must NOT be counted as erasable ink
        expect(controller.slideInkCount(0)).toBe(0)
        expect(controller.clearSlideInk(0)).toBe(0)

        // Add ink on the redacted slide
        const inkId = controller.addInkStroke(
          0,
          makeRaster({
            tool: 'pen',
            color: 'D13438',
            width: 3,
            points: [
              { x: 50, y: 50 },
              { x: 150, y: 150 },
            ],
          }),
        )
        expect(inkId).not.toBeNull()
        expect(controller.slideInkCount(0)).toBe(1)

        // Redaction mark is intact -> markedPartChanged must be false (no false positive!)
        expect(controller.marksAtOpen(0).markedPartChanged).toBe(false)
        const aiDeck = readPptxForAi({
          slideCount: controller.slideCount(),
          current: controller.current(),
          isHidden: (i) => controller.isHidden(i),
          partXml: (i) => controller.partXml(i),
          notesDraft: (i) => controller.notesDraft(i),
          marksAtOpen: (i) => controller.marksAtOpen(i),
        })
        expect(aiDeck.slides[0]!.text).toContain('{{secret-id}}')
        expect(aiDeck.slides[0]!.text).not.toContain(SECRET)

        // Erase ink -> still no false positive and redaction stays intact
        expect(controller.eraseInkElements(0, [inkId!])).toBe(1)
        expect(controller.marksAtOpen(0).markedPartChanged).toBe(false)
        const aiDeckAfter = readPptxForAi({
          slideCount: controller.slideCount(),
          current: controller.current(),
          isHidden: (i) => controller.isHidden(i),
          partXml: (i) => controller.partXml(i),
          notesDraft: (i) => controller.notesDraft(i),
          marksAtOpen: (i) => controller.marksAtOpen(i),
        })
        expect(aiDeckAfter.slides[0]!.text).toContain('{{secret-id}}')
        expect(aiDeckAfter.slides[0]!.text).not.toContain(SECRET)
      } finally {
        controller.dispose()
      }

      // Direct tampering of archive slide bytes must still fail closed with RedactionMarkError
      const deck = await openDeck(input)
      try {
        const tampered = new TextEncoder().encode('<p:sld/>')
        deck.applyArchiveSnapshot(new Map([['ppt/slides/slide1.xml', tampered]]))
        expect(deck.marksAtOpen(0).markedPartChanged).toBe(true)
        expect(() =>
          readPptxForAi({
            slideCount: deck.slideCount,
            current: 0,
            isHidden: (i) => deck.isHidden(i),
            partXml: (i) => deck.partXml(i),
            notesDraft: () => null,
            marksAtOpen: (i) => deck.marksAtOpen(i),
          }),
        ).toThrow(RedactionMarkError)
      } finally {
        deck.dispose()
      }

      // End-to-end EditorDocument.createAiRun succeeds on redacted deck too
      const kind = createPptxEditorKind()
      const opened = await kind.open({
        session: SESSION,
        client: bridge.client,
        isUntitled: false,
      })
      const doc = opened.start({
        client: bridge.client,
        markDirty: vi.fn(),
        updateSession: vi.fn(),
        setNotice: vi.fn(),
        showToast: vi.fn(),
        contentChanged: vi.fn(),
        refreshHome: vi.fn(async () => {}),
        openSession: vi.fn(async () => {}),
        translate: t,
        windowClass: () => 'compact',
      })
      try {
        const run = await doc.createAiRun!(aiCtx)
        expect(run.skill.buildContext?.() ?? '').toContain('{{secret-id}}')
        expect(run.skill.buildContext?.() ?? '').not.toContain(SECRET)
      } finally {
        doc.dispose?.()
      }
    },
    SLOW,
  )
})

describe('PPTX ink UI flow, non-modal sheet, gestures, and tablet layout', () => {
  async function mountPptx(initialMode: DocumentMode = 'view', width = 390) {
    Object.defineProperty(window, 'innerWidth', {
      value: width,
      configurable: true,
      writable: true,
    })
    const bytes = fixtureBytes('01_standard_business.pptx')
    const bridge = makeBridge(toBase64(bytes))
    const kind = createPptxEditorKind({ positionDelayMs: 20, undoDelayMs: 60_000 })
    const opened = await kind.open({ session: SESSION, client: bridge.client, isUntitled: false })

    let mode: DocumentMode = initialMode
    let dirty = false
    let renderFn: () => void = () => {}

    const markDirty = vi.fn((next: boolean) => {
      dirty = next
      renderFn()
    })
    const showToast = vi.fn()
    const contentChanged = vi.fn()
    const host: EditorHost = {
      client: bridge.client,
      markDirty,
      updateSession: vi.fn(),
      setNotice: vi.fn(),
      showToast,
      contentChanged,
      refreshHome: vi.fn(async () => {}),
      openSession: vi.fn(async () => {}),
      translate: t,
      windowClass: () => (width >= 840 ? 'expanded' : 'compact'),
    }

    const doc: EditorDocument = opened.start(host)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push({ root, container })

    const render = () => {
      const frame: EditorFrameProps = {
        docTitle: SESSION.name,
        docFormat: 'pptx',
        saveState: dirty ? 'dirty' : 'saved',
        mode,
        canEdit: true,
        aiEnabled: false,
        noticeBanner: null,
        aiPanelContent: null,
        onBack: vi.fn(),
        onEnterEdit: () => {
          mode = 'edit'
          render()
        },
        onDone: () => {
          void doc.save?.(activeState(dirty), false).then((ok) => {
            if (ok) {
              mode = 'view'
              render()
            }
          })
        },
        onExitEdit: () => {
          mode = 'view'
          render()
        },
        onSave: () => {
          void doc.save?.(activeState(dirty), false)
        },
        onSaveAs: () => {
          void doc.save?.(activeState(dirty), true)
        },
        onShare: () => {
          void doc.share(activeState(dirty))
        },
        onOpenBackups: vi.fn(),
      }
      const Workspace = doc.Workspace
      act(() =>
        root.render(
          <MobileLocaleProvider lang="ko">
            <BackStackProvider>
              <EditorLayer covered={false}>
                <Workspace frame={frame} mode={mode} canEdit={true} lang="ko" theme="light" />
              </EditorLayer>
            </BackStackProvider>
          </MobileLocaleProvider>,
        ),
      )
    }
    renderFn = render
    render()
    await waitFor(() => byTestId('pptx-position') !== null)
    return { bridge, doc, host }
  }

  it(
    'draws with coalesced events, opens non-modal sheet, clears slide ink, and saves back on [Done]',
    async () => {
      const { bridge, host } = await mountPptx('view')

      // Tap [Edit] -> [Pen] active, notes hidden on phone, settings chip visible
      await click(byTestId('editor-mode-toggle'))
      expect(byTestId('pptx-tool-pen')!.getAttribute('aria-pressed')).toBe('true')
      expect(byTestId('pptx-notes-input')).toBeNull()
      expect(byTestId('pptx-ink-settings')).not.toBeNull()

      // Open non-modal ink settings sheet, switch width & color
      await click(byTestId('pptx-ink-settings'))
      expect(byTestId('pptx-ink-sheet')).not.toBeNull()
      await click(byTestId('pptx-ink-width-5'))
      expect(byTestId('pptx-ink-width-5')!.getAttribute('aria-checked')).toBe('true')

      // Drawing on the slide auto-closes the non-modal sheet and commits the stroke
      const layer = byTestId('pptx-ink-layer')!
      dispatchPointer(layer, 'pointerdown', { pointerType: 'touch', clientX: 60, clientY: 60 })
      expect(byTestId('pptx-ink-sheet')).toBeNull()
      dispatchPointer(layer, 'pointermove', {
        pointerType: 'touch',
        clientX: 160,
        clientY: 110,
        coalesced: [
          { clientX: 100, clientY: 80 },
          { clientX: 160, clientY: 110 },
        ],
      })
      expect(byTestId('pptx-ink-live-stroke')).not.toBeNull()
      dispatchPointer(layer, 'pointerup', { pointerType: 'touch', clientX: 160, clientY: 110 })
      expect(byTestId('pptx-ink-live-stroke')).toBeNull()
      expect(host.markDirty).toHaveBeenCalledWith(true)
      expect(host.contentChanged).toHaveBeenCalled()

      // Switch to eraser -> drag across the drawn stroke -> erases it; undo restores it
      await click(byTestId('pptx-tool-eraser'))
      dispatchPointer(layer, 'pointerdown', { pointerType: 'touch', clientX: 100, clientY: 80 })
      dispatchPointer(layer, 'pointermove', { pointerType: 'touch', clientX: 120, clientY: 90 })
      dispatchPointer(layer, 'pointerup', { pointerType: 'touch', clientX: 120, clientY: 90 })
      await click(byTestId('pptx-ink-settings'))
      expect(byTestId('pptx-ink-eraser-hint')).not.toBeNull()
      // Stroke was erased by the drag, so clear button is disabled until we undo
      expect((byTestId('pptx-ink-clear-slide') as HTMLButtonElement).disabled).toBe(true)
      await click(byAria(t('undo')))
      expect((byTestId('pptx-ink-clear-slide') as HTMLButtonElement).disabled).toBe(false)
      // Now test clear-slide button + toast + undo restore
      const clearBtn = byTestId('pptx-ink-clear-slide') as HTMLButtonElement
      await click(clearBtn)
      expect(host.showToast).toHaveBeenCalledWith(t('readersPptxInkCleared'))
      await click(byAria(t('undo')))

      // Tap [Done] -> saves .pptx containing the stroke
      await click(byTestId('editor-mode-toggle'))
      await waitFor(
        () => bridge.calls.filter((c) => c.command === 'mobile_save_file_bytes').length === 1,
      )
      const savedBase64 = bridge.calls.find((c) => c.command === 'mobile_save_file_bytes')!.args!
        .bytesBase64 as string
      const pcOpened = await openPptx(fromBase64(savedBase64))
      const pcRender = buildRenderSlide(pcOpened.deck.slides[0]!, pcOpened.deck.size, {
        fitWidthPx: PPTX_RENDER_WIDTH_PX,
        slideNo: 1,
      })
      expect(inkNodesOf(pcRender)).toHaveLength(1)
      expect(inkNodesOf(pcRender)[0]!.stroke.width).toBe(5)
    },
    SLOW,
  )

  it(
    'supports two-finger pinch zoom + pan in finger-drawing mode and separates stylus from finger after pen contact',
    async () => {
      await mountPptx('edit')
      const layer = byTestId('pptx-ink-layer')!
      const stage = byTestId('pptx-stage')!

      // Two-finger pinch zoom + midpoint pan while [Pen] is active in finger-drawing mode
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 1,
        pointerType: 'touch',
        clientX: 120,
        clientY: 100,
      })
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 220,
        clientY: 100,
      })
      // Second finger aborts the half-started single-finger stroke
      expect(byTestId('pptx-ink-live-stroke')).toBeNull()
      // Spread apart (zoom 2x) AND shift midpoint right/down by (+40, +30)
      dispatchPointer(stage, 'pointermove', {
        pointerId: 1,
        pointerType: 'touch',
        clientX: 110,
        clientY: 130,
      })
      dispatchPointer(stage, 'pointermove', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 310,
        clientY: 130,
      })
      expect(stage.getAttribute('data-zoomed')).toBe('true')
      const zoomBox = stage.querySelector<HTMLElement>('.mobile-pptx-zoom')!
      expect(zoomBox.style.transform).toContain('scale(2)')
      expect(zoomBox.style.transform).toContain('translate(40px, 30px)')
      dispatchPointer(stage, 'pointerup', {
        pointerId: 1,
        pointerType: 'touch',
        clientX: 110,
        clientY: 130,
      })
      dispatchPointer(stage, 'pointerup', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 310,
        clientY: 130,
      })

      // Stylus touches once -> penSeen remembered; finger now swipes slides instead of drawing
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 10,
        pointerType: 'pen',
        clientX: 100,
        clientY: 100,
      })
      dispatchPointer(layer, 'pointermove', {
        pointerId: 10,
        pointerType: 'pen',
        clientX: 140,
        clientY: 120,
      })
      dispatchPointer(layer, 'pointerup', {
        pointerId: 10,
        pointerType: 'pen',
        clientX: 140,
        clientY: 120,
      })
      expect(JSON.parse(window.localStorage.getItem(PEN_PREFS_KEY)!)).toEqual({
        penSeen: true,
        fingerDraws: false,
      })
    },
    SLOW,
  )

  it(
    'erases with a lone finger and takes it back when a second one lands',
    async () => {
      await mountPptx('edit')
      const layer = byTestId('pptx-ink-layer')!
      const stage = byTestId('pptx-stage')!
      const at = (type: string, el: Element, pointerId: number, x: number, y: number) =>
        dispatchPointer(el, type, { pointerId, pointerType: 'touch', clientX: x, clientY: y })
      const draw = (y: number) => {
        at('pointerdown', layer, 1, 60, y)
        at('pointermove', layer, 1, 200, y)
        at('pointerup', layer, 1, 200, y)
      }
      draw(60)
      draw(120)
      await click(byTestId('pptx-tool-eraser'))
      const button = (label: Parameters<typeof t>[0]) => byAria(t(label)) as HTMLButtonElement
      const clear = async () => {
        if (!byTestId('pptx-ink-clear-slide')) await click(byTestId('pptx-ink-settings'))
        return byTestId('pptx-ink-clear-slide') as HTMLButtonElement
      }
      const nodes = () => Number(byTestId('slide-thumb')!.getAttribute('data-nodes'))
      const all = nodes()

      // a two-finger tap whose first finger rests on a stroke undoes the last stroke
      at('pointerdown', layer, 11, 120, 60)
      at('pointerdown', stage, 12, 260, 60)
      at('pointerup', layer, 11, 121, 62)
      at('pointerup', stage, 12, 260, 60)
      expect(nodes()).toBe(all - 1)
      await click(button('redo'))
      expect(nodes()).toBe(all)
      await click(button('undo'))

      // the first finger erased already: a second one brings it back, and the redo stays
      at('pointerdown', layer, 13, 120, 90)
      at('pointermove', layer, 13, 120, 60)
      expect(nodes()).toBe(all - 2)
      at('pointerdown', stage, 14, 260, 90)
      expect(nodes()).toBe(all - 1)
      at('pointermove', stage, 13, 120, 61)
      at('pointerup', stage, 13, 120, 61)
      at('pointerup', stage, 14, 260, 90)
      expect(nodes()).toBe(all - 1)
      await click(button('redo'))
      expect(nodes()).toBe(all)

      // alone it erases: a tap when it lifts, and one drag is one undo step
      at('pointerdown', layer, 15, 120, 120)
      expect(nodes()).toBe(all)
      at('pointerup', layer, 15, 120, 120)
      expect(nodes()).toBe(all - 1)
      at('pointerdown', layer, 16, 120, 90)
      at('pointermove', layer, 16, 120, 60)
      at('pointerup', layer, 16, 120, 60)
      expect((await clear()).disabled).toBe(true)
      await click(button('undo'))
      await click(button('undo'))
      expect(nodes()).toBe(all)

      // a pen is not held back
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 20,
        pointerType: 'pen',
        clientX: 120,
        clientY: 60,
        buttons: 1,
      })
      expect(nodes()).toBe(all - 1)
      dispatchPointer(layer, 'pointerup', {
        pointerId: 20,
        pointerType: 'pen',
        clientX: 120,
        clientY: 60,
      })
    },
    SLOW,
  )

  it(
    'keeps the slide while the pen writes and a palm moves beside it',
    async () => {
      await mountPptx('edit')
      const layer = byTestId('pptx-ink-layer')!
      const stage = byTestId('pptx-stage')!
      const at = (type: string, el: Element, pointerId: number, kind: string, x: number) =>
        dispatchPointer(el, type, { pointerId, pointerType: kind, clientX: x, clientY: 100 })
      const swipe = (pointerId: number) => {
        at('pointerdown', stage, pointerId, 'touch', 300)
        at('pointermove', stage, pointerId, 'touch', 150)
        at('pointerup', stage, pointerId, 'touch', 100)
      }
      // the palm rests first; the pen comes down and the palm slides and lifts
      at('pointerdown', stage, 40, 'touch', 300)
      at('pointerdown', layer, 41, 'pen', 100)
      at('pointermove', stage, 40, 'touch', 150)
      at('pointerup', stage, 40, 'touch', 100)
      swipe(42)
      // two contacts of a hand do not zoom either
      at('pointerdown', stage, 43, 'touch', 300)
      at('pointerdown', stage, 44, 'touch', 340)
      at('pointermove', stage, 44, 'touch', 500)
      expect(stage.getAttribute('data-zoomed')).toBeNull()
      at('pointerup', stage, 43, 'touch', 300)
      at('pointerup', stage, 44, 'touch', 500)
      expect(byTestId('pptx-position')!.textContent).toBe('1 / 5')
      at('pointerup', layer, 41, 'pen', 100)
      // with the pen away a finger turns the slide
      swipe(45)
      expect(byTestId('pptx-position')!.textContent).toBe('2 / 5')
    },
    SLOW,
  )

  it(
    'keeps side-by-side notes layout on tablets (>=840px) while drawing',
    async () => {
      await mountPptx('edit', 1024)
      const root = document.querySelector<HTMLElement>('.mobile-pptx')!
      expect(root.getAttribute('data-notes')).toBe('side')
      expect(byTestId('pptx-tool-pen')!.getAttribute('aria-pressed')).toBe('true')
      expect(byTestId('pptx-notes-toggle')).not.toBeNull()
    },
    SLOW,
  )

  it(
    'blocks wheel slide turns in pen/highlighter/eraser modes while keeping zoomed wheel pan and navigate-mode turns',
    async () => {
      await mountPptx('edit')
      const stage = byTestId('pptx-stage')!
      const layer = byTestId('pptx-ink-layer')!
      const wheel = (deltaY: number, deltaX = 0) => {
        act(() => {
          stage.dispatchEvent(
            new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true }),
          )
        })
      }

      // Pen, highlighter, and eraser (singlePointer='none'): wheel at 1x does NOT turn slides
      for (const toolTestId of ['pptx-tool-pen', 'pptx-tool-highlighter', 'pptx-tool-eraser']) {
        const btn = byTestId(toolTestId)!
        if (btn.getAttribute('aria-pressed') !== 'true') await click(btn)
        wheel(120)
        expect(byTestId('pptx-position')!.textContent).toBe('1 / 5')
      }

      // Stylus mode (singlePointer='swipe-pan'): wheel at 1x still does NOT turn slides
      await click(byTestId('pptx-tool-pen'))
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 30,
        pointerType: 'pen',
        clientX: 100,
        clientY: 100,
      })
      dispatchPointer(layer, 'pointerup', {
        pointerId: 30,
        pointerType: 'pen',
        clientX: 100,
        clientY: 100,
      })
      wheel(120)
      expect(byTestId('pptx-position')!.textContent).toBe('1 / 5')

      // While zoomed in ink mode, wheel still pans the zoomed slide
      dispatchPointer(stage, 'pointerdown', {
        pointerId: 31,
        pointerType: 'touch',
        clientX: 120,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointerdown', {
        pointerId: 32,
        pointerType: 'touch',
        clientX: 220,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointermove', {
        pointerId: 31,
        pointerType: 'touch',
        clientX: 70,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointermove', {
        pointerId: 32,
        pointerType: 'touch',
        clientX: 270,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointerup', {
        pointerId: 31,
        pointerType: 'touch',
        clientX: 70,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointerup', {
        pointerId: 32,
        pointerType: 'touch',
        clientX: 270,
        clientY: 100,
      })
      expect(stage.getAttribute('data-zoomed')).toBe('true')
      wheel(15, 25)
      const zoomBox = stage.querySelector<HTMLElement>('.mobile-pptx-zoom')!
      expect(zoomBox.style.transform).toContain('translate(-25px, -15px)')
      expect(byTestId('pptx-position')!.textContent).toBe('1 / 5')

      // Leaving ink mode (to Notes / view) resets to navigate mode and wheel turns slides again
      await click(byTestId('editor-mode-toggle'))
      await waitFor(() => byTestId('pptx-tool-pen') === null)
      // Return to 1x by jumping slides or toggling view; stage resets zoom only on slide change,
      // so reset zoom via pinch back to 1x first.
      dispatchPointer(stage, 'pointerdown', {
        pointerId: 33,
        pointerType: 'touch',
        clientX: 70,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointerdown', {
        pointerId: 34,
        pointerType: 'touch',
        clientX: 270,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointermove', {
        pointerId: 33,
        pointerType: 'touch',
        clientX: 120,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointermove', {
        pointerId: 34,
        pointerType: 'touch',
        clientX: 220,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointerup', {
        pointerId: 33,
        pointerType: 'touch',
        clientX: 120,
        clientY: 100,
      })
      dispatchPointer(stage, 'pointerup', {
        pointerId: 34,
        pointerType: 'touch',
        clientX: 220,
        clientY: 100,
      })
      expect(stage.getAttribute('data-zoomed')).toBeNull()
      wheel(120)
      expect(byTestId('pptx-position')!.textContent).toBe('2 / 5')
    },
    SLOW,
  )

  const fingerTap = (target: Element, ids: readonly number[]) => {
    ids.forEach((pointerId, i) =>
      dispatchPointer(target, 'pointerdown', { pointerId, clientX: 60 + i * 60, clientY: 150 }),
    )
    ids.forEach((pointerId, i) =>
      dispatchPointer(target, 'pointerup', { pointerId, clientX: 60 + i * 60, clientY: 150 }),
    )
  }
  const drawFingerStroke = (layer: Element, pointerId: number) => {
    dispatchPointer(layer, 'pointerdown', { pointerId, clientX: 60, clientY: 60 })
    dispatchPointer(layer, 'pointermove', { pointerId, clientX: 160, clientY: 110 })
    dispatchPointer(layer, 'pointerup', { pointerId, clientX: 160, clientY: 110 })
  }
  /** Nodes of the slide on screen (the mocked SlideThumb reports them); ink adds one each. */
  const slideNodes = (): number =>
    Number(
      byTestId('pptx-stage')!
        .querySelector('[data-testid="slide-thumb"]')!
        .getAttribute('data-nodes'),
    )

  it(
    'undoes with a two-finger tap and redoes with a three-finger tap, unless switched off',
    async () => {
      await mountPptx('edit')
      const layer = byTestId('pptx-ink-layer')!
      const base = slideNodes()
      drawFingerStroke(layer, 1)
      expect(slideNodes()).toBe(base + 1)

      fingerTap(layer, [11, 12])
      expect(byTestId('pptx-ink-live-stroke')).toBeNull()
      expect(slideNodes()).toBe(base)

      fingerTap(layer, [13, 14, 15])
      expect(slideNodes()).toBe(base + 1)

      // switched off on the device (the PDF pen menu owns the switch): taps do nothing
      saveFingerTapEnabled(false, window.localStorage)
      fingerTap(layer, [16, 17])
      expect(slideNodes()).toBe(base + 1)
    },
    SLOW,
  )

  it(
    'erases while the pen side button is held, and goes back to the pen when it is let go',
    async () => {
      await mountPptx('edit')
      const layer = byTestId('pptx-ink-layer')!
      const base = slideNodes()
      drawFingerStroke(layer, 1)
      expect(slideNodes()).toBe(base + 1)

      // side button held as the pen lands: erases across the stroke, draws nothing
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 20,
        pointerType: 'pen',
        clientX: 100,
        clientY: 80,
        buttons: 3,
      })
      expect(byTestId('pptx-ink-live-stroke')).toBeNull()
      expect(layer.getAttribute('data-erasing')).toBe('true')
      dispatchPointer(layer, 'pointermove', {
        pointerId: 20,
        pointerType: 'pen',
        clientX: 120,
        clientY: 90,
        button: -1,
        buttons: 3,
      })
      dispatchPointer(layer, 'pointerup', {
        pointerId: 20,
        pointerType: 'pen',
        clientX: 120,
        clientY: 90,
      })
      expect(layer.getAttribute('data-erasing')).toBeNull()
      expect(slideNodes()).toBe(base)
      // the tool is still the pen
      expect(byTestId('pptx-tool-pen')!.getAttribute('aria-pressed')).toBe('true')

      // two fingers right after the pen lifted are a palm, not an undo
      fingerTap(layer, [28, 29])
      expect(slideNodes()).toBe(base)
      // a moment later they undo the erase
      const realNow = performance.now.bind(performance)
      vi.spyOn(performance, 'now').mockImplementation(() => realNow() + 1000)
      fingerTap(layer, [30, 31])
      expect(slideNodes()).toBe(base + 1)

      // the eraser end does the same
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 21,
        pointerType: 'pen',
        clientX: 100,
        clientY: 80,
        button: 5,
        buttons: 32,
      })
      dispatchPointer(layer, 'pointerup', {
        pointerId: 21,
        pointerType: 'pen',
        clientX: 100,
        clientY: 80,
      })
      expect(slideNodes()).toBe(base)

      // a plain pen draws; pressing the button mid-stroke keeps what was drawn and erases on
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 22,
        pointerType: 'pen',
        clientX: 20,
        clientY: 150,
        buttons: 1,
      })
      dispatchPointer(layer, 'pointermove', {
        pointerId: 22,
        pointerType: 'pen',
        clientX: 80,
        clientY: 150,
        button: -1,
        buttons: 1,
      })
      expect(byTestId('pptx-ink-live-stroke')).not.toBeNull()
      dispatchPointer(layer, 'pointermove', {
        pointerId: 22,
        pointerType: 'pen',
        clientX: 82,
        clientY: 150,
        button: 2,
        buttons: 3,
      })
      expect(byTestId('pptx-ink-live-stroke')).toBeNull()
      expect(layer.getAttribute('data-erasing')).toBe('true')
      // let go mid-stroke: drawing again from here
      dispatchPointer(layer, 'pointermove', {
        pointerId: 22,
        pointerType: 'pen',
        clientX: 84,
        clientY: 190,
        button: 2,
        buttons: 1,
      })
      expect(layer.getAttribute('data-erasing')).toBeNull()
      dispatchPointer(layer, 'pointermove', {
        pointerId: 22,
        pointerType: 'pen',
        clientX: 140,
        clientY: 190,
        button: -1,
        buttons: 1,
      })
      expect(byTestId('pptx-ink-live-stroke')).not.toBeNull()
      dispatchPointer(layer, 'pointerup', {
        pointerId: 22,
        pointerType: 'pen',
        clientX: 140,
        clientY: 190,
      })
      // the part before the button and the part after it are two strokes
      expect(slideNodes()).toBe(base + 2)
      // a mouse right button still does nothing
      dispatchPointer(layer, 'pointerdown', {
        pointerId: 23,
        pointerType: 'mouse',
        clientX: 20,
        clientY: 20,
        button: 2,
        buttons: 2,
      })
      expect(layer.getAttribute('data-erasing')).toBeNull()
      expect(byTestId('pptx-ink-live-stroke')).toBeNull()
    },
    SLOW,
  )
})
