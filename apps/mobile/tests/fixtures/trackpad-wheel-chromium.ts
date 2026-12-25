import {
  FOCUSING_SHEET,
  IContextService,
  IUniverInstanceService,
  UniverInstanceType,
} from '@univerjs/core'
import { IRenderManagerService, SHEET_VIEWPORT_KEY } from '@univerjs/engine-render'
import MindElixir from 'mind-elixir'
import { createMobileUniver } from '../../src/renderer/editors/sheets/grid/createMobileUniver'
import { installSheetWheelScroll } from '../../src/renderer/editors/sheets/grid/wheelScroll'
import {
  attachForwardedWheelScroll,
  attachLineModeWheelPan,
  attachOwnWheelPan,
  createWheelTurnAccumulator,
  dominantTurnDelta,
  normalizeWheelDelta,
} from '../../src/renderer/editors/wheelScroll'

declare global {
  interface Window {
    mountUniverFixed: () => Promise<void>
    setUniverFocusSheet: (focused: boolean) => void
    readUniverScroll: () => { x: number; y: number }
    mountMindmapFixed: () => void
    readMindmapPos: () => { x: number; y: number }
    setupDomFixtures: () => void
    readTurnCounts: () => { epub: number; ppt: number }
    readHwpStats: () => {
      beforeScroll: number
      afterScroll: number
      afterPrevented: number
      afterZoomHits: number
    }
  }
}

let activeRuntime: ReturnType<typeof createMobileUniver> | null = null
let activeMindElixirHost: HTMLElement | null = null
const turnCounts = { epub: 0, ppt: 0 }
const hwpStats = { afterPrevented: 0, afterZoomHits: 0 }

window.mountUniverFixed = async () => {
  const host = document.getElementById('univer-host')!
  host.innerHTML = ''
  const runtime = createMobileUniver({ container: host, darkMode: false })
  activeRuntime = runtime
  installSheetWheelScroll(host, runtime)
  const cellData: Record<number, Record<number, { v: string }>> = {}
  for (let r = 0; r < 200; r++) {
    cellData[r] = { 0: { v: `R${r}` }, 1: { v: `V${r}` } }
  }
  runtime.univerAPI.createWorkbook({
    id: 'wb-trackpad',
    name: 'Trackpad',
    sheetOrder: ['s1'],
    sheets: { s1: { id: 's1', name: 'Sheet1', rowCount: 200, columnCount: 26, cellData } },
  })
  // Wait until Univer finishes initializing the main viewport and its ScrollBar.
  for (let i = 0; i < 40; i++) {
    const injector = runtime.univer.__getInjector()
    const wb = injector
      .get(IUniverInstanceService)
      .getCurrentUnitOfType(UniverInstanceType.UNIVER_SHEET)
    const render = wb ? injector.get(IRenderManagerService).getRenderById(wb.getUnitId()) : null
    const viewMain = render?.scene?.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)
    if (viewMain?.getScrollBar()) break
    await new Promise((r) => setTimeout(r, 50))
  }
  await new Promise((r) => setTimeout(r, 100))
}

window.setUniverFocusSheet = (focused: boolean) => {
  if (!activeRuntime) return
  activeRuntime.univer.__getInjector().get(IContextService).setContextValue(FOCUSING_SHEET, focused)
}

window.readUniverScroll = () => {
  if (!activeRuntime) return { x: 0, y: 0 }
  const injector = activeRuntime.univer.__getInjector()
  const wb = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType(UniverInstanceType.UNIVER_SHEET)
  const render = wb ? injector.get(IRenderManagerService).getRenderById(wb.getUnitId()) : null
  const viewMain = render?.scene?.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)
  return { x: viewMain?.viewportScrollX ?? 0, y: viewMain?.viewportScrollY ?? 0 }
}

window.mountMindmapFixed = () => {
  const host = document.getElementById('mindmap-host')!
  host.innerHTML = ''
  activeMindElixirHost = host
  const me = new MindElixir({
    el: host,
    direction: MindElixir.SIDE,
    draggable: true,
    contextMenu: false,
    toolBar: false,
    keypress: false,
  })
  me.init({
    nodeData: {
      id: 'root',
      topic: 'Root',
      children: Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, topic: `Node ${i}` })),
    },
  })
  attachLineModeWheelPan(me.container, (dx, dy) => me.move(dx, dy))
}

window.readMindmapPos = () => {
  const mapEl = activeMindElixirHost?.querySelector('.map-canvas') as HTMLElement | null
  const rect = mapEl?.getBoundingClientRect()
  return { x: rect?.left ?? 0, y: rect?.top ?? 0 }
}

window.setupDomFixtures = () => {
  // 1. HWP #scroll-container BEFORE fix (rhwp-studio bubble wheel handler)
  const hwpBefore = document.getElementById('hwp-before')!
  hwpBefore.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault()
        hwpBefore.scrollTop = hwpBefore.scrollTop + e.deltaY
      }
    },
    { passive: false },
  )

  // 2. HWP #scroll-container AFTER fix (shared attachOwnWheelPan from editors/wheelScroll)
  const hwpAfter = document.getElementById('hwp-after')!
  hwpAfter.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        hwpStats.afterZoomHits += 1
        e.preventDefault()
        return
      }
      if (!e.shiftKey) {
        hwpStats.afterPrevented += 1
        e.preventDefault()
        hwpAfter.scrollTop = hwpAfter.scrollTop + e.deltaY
      }
    },
    { passive: false },
  )
  attachOwnWheelPan(hwpAfter)

  // 3. HTML Edit hit-layer forwarding (shared attachForwardedWheelScroll from editors/wheelScroll)
  const htmlHit = document.getElementById('html-hit')!
  const htmlScroller = document.getElementById('html-scroller')!
  attachForwardedWheelScroll(htmlHit, () => htmlScroller)

  // 4. EPUB paged accumulator
  const epubStage = document.getElementById('epub-stage')!
  const epubAcc = createWheelTurnAccumulator()
  epubStage.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const { dx, dy } = normalizeWheelDelta(e)
      const step = epubAcc.feed(dominantTurnDelta(dx, dy, false), performance.now())
      if (step !== 0) turnCounts.epub += step
    },
    { passive: false },
  )

  // 5. PPT stage accumulator
  const pptStage = document.getElementById('ppt-stage')!
  const pptAcc = createWheelTurnAccumulator()
  pptStage.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const { dx, dy } = normalizeWheelDelta(e)
      const step = pptAcc.feed(dominantTurnDelta(dx, dy, false), performance.now())
      if (step !== 0) turnCounts.ppt += step
    },
    { passive: false },
  )
}

window.readTurnCounts = () => ({ ...turnCounts })
window.readHwpStats = () => ({
  beforeScroll: document.getElementById('hwp-before')!.scrollTop,
  afterScroll: document.getElementById('hwp-after')!.scrollTop,
  afterPrevented: hwpStats.afterPrevented,
  afterZoomHits: hwpStats.afterZoomHits,
})
