import { afterEach, describe, expect, it, vi } from 'vitest'
import { MapController, type MapHost, type MapStrings } from '../src/renderer/map/controller'
import { DocumentSession } from '../src/renderer/document/session'
import { documentOf, IDS, richSheet } from './helpers/fixtures'

const STRINGS: MapStrings = {
  newTopic: 'New Topic',
  summary: 'Summary',
  menu: {
    addChild: 'Child',
    addParent: 'Parent',
    addSibling: 'Sibling',
    removeNode: 'Delete',
    focus: 'Focus',
    cancelFocus: 'Exit focus',
    moveUp: 'Move up',
    moveDown: 'Move down',
    link: 'Relationship',
    linkBidirectional: 'Bidirectional',
    clickTips: 'Click target topic',
    summary: 'Summary',
  },
  menuRelationship: 'Relationship',
  menuLabel: 'Label',
  menuNote: 'Note',
  menuLink: 'Link',
  menuInsertPicture: 'Insert picture',
  menuRemovePicture: 'Remove picture',
  decoration: {
    priority: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Priority ${n}`),
    progress: [0, 13, 25, 38, 50, 63, 75, 88, 100].map((p) => `${p}%`),
    flag: 'Flag',
    star: 'Star',
    otherMarker: 'Marker',
    pictureNotShown: 'Picture not shown',
  },
}

const mounted: MapController[] = []
afterEach(() => {
  mounted.splice(0).forEach((c) => c.destroy())
  document.body.innerHTML = ''
})

async function mount(
  opts: {
    editable?: boolean
    contextMenu?: boolean
    topicResize?: boolean
    multiSelect?: boolean
  } = {},
) {
  const doc = await documentOf(richSheet())
  const session = new DocumentSession(doc)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const host: MapHost = {
    confirmDelete: vi.fn(async () => true),
    openLink: vi.fn(),
    onRequest: vi.fn(),
    onStateChange: vi.fn(),
  }
  const key = session.tabs()[0]!.key
  const controller = new MapController({
    el,
    session,
    sheetKey: key,
    strings: STRINGS,
    host,
    ...opts,
  })
  mounted.push(controller)
  return { doc, session, el, host, key, controller }
}

describe('MapController optional editable and desktop-only interaction flags', () => {
  it('defaults to editable=true with context menu enabled for desktop callers', async () => {
    const { controller, el } = await mount()
    expect(controller.editable).toBe(true)
    expect(controller.mind.editable).toBe(true)
    expect(el.querySelector('.context-menu')).not.toBeNull()
  })

  it('starts locked and without context menu when mobile options are passed', async () => {
    const { controller, el, host } = await mount({
      editable: false,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    expect(controller.editable).toBe(false)
    expect(controller.mind.editable).toBe(false)
    expect(el.querySelector('.context-menu')).toBeNull()

    // Format shortcut in view mode does nothing.
    const topicEl = controller.mind.findEle(IDS.a)
    controller.mind.selectNode(topicEl)
    const before = controller.textFormat()
    controller.mind.container.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }),
    )
    expect(controller.textFormat()).toEqual(before)

    // Link and note chips still fire in view mode.
    const noteChip = el.querySelector('.mm-chip-note') as HTMLElement | null
    if (noteChip) {
      noteChip.click()
      expect(host.onRequest).toHaveBeenCalledWith('note', expect.any(String))
    }
    const linkChip = el.querySelector('.mm-chip-link') as HTMLElement | null
    if (linkChip) {
      linkChip.click()
      expect(host.openLink).toHaveBeenCalled()
    }
  })

  it('toggles editable dynamically and cancels active editing/painter when locking', async () => {
    const { controller } = await mount({
      editable: false,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    controller.setEditable(true)
    expect(controller.editable).toBe(true)
    expect(controller.mind.editable).toBe(true)

    const topicEl = controller.mind.findEle(IDS.a)
    controller.mind.selectNode(topicEl)
    controller.startFormatPainter(false)
    expect(controller.formatPainter.active).toBe(true)

    controller.beginEdit()
    expect(controller.editingText).toBe(true)

    controller.setEditable(false)
    expect(controller.editable).toBe(false)
    expect(controller.mind.editable).toBe(false)
    expect(controller.editingText).toBe(false)
    expect(controller.formatPainter.active).toBe(false)
  })

  it('keeps view-mode fold/unfold screen-only and resyncs from document on entering edit mode', async () => {
    const { doc, session, controller, key } = await mount({
      editable: false,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    const baseline = await doc.save()
    expect(session.dirty).toBe(false)

    // Folding a branch with mind-elixir expandNode and setAllFolded in view mode stays screen-only.
    const branchEl = controller.mind.findEle(IDS.a)
    controller.mind.expandNode(branchEl, false)
    expect(controller.mind.getObjById(IDS.a, controller.mind.nodeData)?.expanded).toBe(false)
    expect(session.dirty).toBe(false)

    controller.setAllFolded(true)
    expect(session.dirty).toBe(false)

    // Quiet sync timer and explicit flush must not push view-mode folds into the document.
    await new Promise((r) => setTimeout(r, 360))
    controller.flush()
    expect(session.dirty).toBe(false)
    const savedInView = await session.produceBytes()
    expect(Buffer.compare(Buffer.from(savedInView), Buffer.from(baseline))).toBe(0)

    // Entering edit mode redraws from the document so view-only folds do not leak into the file.
    controller.setEditable(true)
    expect(session.dirty).toBe(false)
    expect(controller.mind.getObjById(IDS.a, controller.mind.nodeData)?.expanded).not.toBe(false)
    expect(session.view(key).root.children[0]?.folded).toBe(false)
    const savedAfterEnterEdit = await session.produceBytes()
    expect(Buffer.compare(Buffer.from(savedAfterEnterEdit), Buffer.from(baseline))).toBe(0)
  })
})
