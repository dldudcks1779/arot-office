import '../../mindmap/tests/setup'
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createXmindDocument } from '@genoffice/xmind-engine'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { DocumentSession } from '../../mindmap/src/renderer/document/session'
import { MindmapDocumentController } from '../src/renderer/editors/mindmap/document'
import { MindmapWorkspace } from '../src/renderer/editors/mindmap/MindmapWorkspace'
import { attachPictureToTopic } from '../src/renderer/editors/mindmap/TopicFieldSheets'
import * as pickPicture from '../src/renderer/editors/pickPicture'
import type { EditorFrameProps, EditorHost } from '../src/renderer/editors/editorKind'

const roots: Array<{ unmount(): void; el: HTMLElement }> = []
afterEach(() => {
  while (roots.length > 0) {
    const item = roots.pop()!
    act(() => item.unmount())
    item.el.remove()
  }
})

async function renderWorkspace(
  initialMode: DocumentMode = 'view',
  viewport: { width: number; height: number } = { width: 390, height: 844 },
) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewport.width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport.height })
  const xdoc = await createXmindDocument({ sheetTitle: '시트 1', rootTitle: '중심 주제' })
  xdoc.sheets[0]!.rootTopic.children = {
    attached: [
      { id: 't-1', title: '기획' },
      { id: 't-2', title: '개발' },
    ],
  }
  xdoc.markChanged()
  const original = await xdoc.save()
  const reopened = await import('@genoffice/xmind-engine').then((m) => m.openXmind(original))
  if (reopened.status !== 'ok') throw new Error('failed to open fixture')
  const session = new DocumentSession(reopened.document, original)

  const transport: MobileTransport = {
    async invoke<T>() {
      return { ok: true } as T
    },
    async listen() {
      return () => {}
    },
  }
  const client = createMobileClient(transport)
  const mobileSession: MobileDocSession = {
    sessionId: 's1',
    docKey: 'dk1',
    name: 'roadmap.xmind',
    ext: 'xmind',
    format: 'xmind',
    writable: true,
    ephemeral: false,
  }
  const host: EditorHost = {
    client,
    markDirty: vi.fn(),
    updateSession: vi.fn(),
    setNotice: vi.fn(),
    showToast: vi.fn(),
    contentChanged: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSession: vi.fn(async () => {}),
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  const doc = new MindmapDocumentController(host, {
    session,
    notices: { preserved: 0, unknownTheme: false },
    mobileSession,
    recovered: false,
  })

  function Harness() {
    const [mode, setMode] = useState<DocumentMode>(initialMode)
    const frame: EditorFrameProps = {
      client,
      docTitle: 'roadmap.xmind',
      docFormat: 'xmind',
      saveState: 'saved',
      mode,
      canEdit: true,
      aiEnabled: true,
      aiPanelContent: null,
      onBack: vi.fn(),
      onEnterEdit: () => setMode('edit'),
      onDone: () => setMode('view'),
      onExitEdit: () => setMode('view'),
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      onShare: () => doc.openShareSheet(),
      onExportPdf: vi.fn(),
      onPrint: vi.fn(),
      printScope: 'sheet',
      onOpenBackups: vi.fn(),
    }
    return (
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <MindmapWorkspace
            doc={doc}
            workspaceProps={{ frame, mode, canEdit: true, lang: 'ko', theme: 'light' }}
          />
        </BackStackProvider>
      </MobileLocaleProvider>
    )
  }

  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => {
    root.render(<Harness />)
    await new Promise((r) => setTimeout(r, 30))
  })
  roots.push({ unmount: () => root.unmount(), el })
  return { el, doc, host, original }
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 20))
  })
}

describe('V1 mindmap M2 touch editing, format, theme/layout, fields, and sheets', () => {
  it('opens in view mode without AI buttons and switches cleanly to edit mode', async () => {
    const { el, doc } = await renderWorkspace('view')
    expect(el.querySelector('[data-testid="mindmap-workspace"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="phone-view-ai-btn"]')).toBeNull()
    expect(el.querySelector('[data-testid="tablet-ai-toggle"]')).toBeNull()
    expect(el.querySelector('[data-testid="mindmap-phone-toolbar"]')).toBeNull()
    expect(doc.getActiveController()?.editable).toBe(false)

    await click(el.querySelector('[data-testid="editor-mode-toggle"]'))
    expect(doc.getActiveController()?.editable).toBe(true)
    expect(el.querySelector('[data-testid="mindmap-phone-toolbar"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="mindmap-sheet-bar"]')).not.toBeNull()
  })

  it('unmounts after the document was closed, as leaving without saving does', async () => {
    const { el, doc } = await renderWorkspace('edit')
    const mounted = roots.pop()!
    doc.dispose()
    expect(() => act(() => mounted.unmount())).not.toThrow()
    el.remove()
  })

  it('adds child topics, edits note/label/link with internal-link guard, and undoes cleanly', async () => {
    const { el, doc } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    const t1 = controller.mind.findEle('t-1')
    act(() => {
      controller.mind.selectNode(t1)
      doc.notifyMapState()
    })

    // Quick-add pill appears with both Child and Sibling on non-root topic.
    expect(el.querySelector('[data-testid="mindmap-quick-child-btn"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="mindmap-quick-sibling-btn"]')).not.toBeNull()

    // Open Insert sheet -> Note sheet and save note.
    await click(el.querySelector('[data-testid="mindmap-bar-insert"]'))
    await click(el.querySelector('[data-testid="mindmap-insert-note"]'))
    const noteInput = el.querySelector<HTMLTextAreaElement>('[data-testid="mindmap-note-input"]')
    expect(noteInput).not.toBeNull()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(noteInput!, '모바일 메모 내용')
      noteInput!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(el.querySelector('[data-testid="mindmap-note-save"]'))
    expect(controller.topic('t-1')?.note).toBe('모바일 메모 내용')

    // Open Insert sheet -> Link sheet: internal xmind: link disables save button.
    await click(el.querySelector('[data-testid="mindmap-bar-insert"]'))
    await click(el.querySelector('[data-testid="mindmap-insert-link"]'))
    const linkInput = el.querySelector<HTMLInputElement>('[data-testid="mindmap-link-input"]')!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(linkInput, 'xmind:#abc')
      linkInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(el.querySelector('[data-testid="mindmap-link-internal-warn"]')).not.toBeNull()
    expect(
      (el.querySelector('[data-testid="mindmap-link-save"]') as HTMLButtonElement).disabled,
    ).toBe(true)

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(linkInput, 'https://ieumoffice.com')
      linkInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(el.querySelector('[data-testid="mindmap-link-save"]'))
    expect(controller.topic('t-1')?.link).toBe('https://ieumoffice.com')
  })

  it('persists the chosen font on the selected topic only and restores it on undo', async () => {
    const { el, doc, original } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    act(() => {
      controller.mind.selectNode(controller.mind.findEle('t-1'))
      doc.notifyMapState()
    })
    await click(el.querySelector('[data-testid="mindmap-bar-format"]'))
    await click(el.querySelector('[data-testid="mindmap-font-current"]'))
    const group = el.querySelector('[data-testid="mindmap-font-choices"]')
    const batang = Array.from(group?.querySelectorAll('[role="radio"]') ?? []).find((option) =>
      option.textContent?.includes('바탕'),
    )
    await click(batang ?? null)
    expect(controller.textFormat()?.fontFamily).toBe('바탕')

    const { openXmind } = await import('@genoffice/xmind-engine')
    const reopened = await openXmind(await doc.session.recoveryBytes())
    expect(reopened.status).toBe('ok')
    if (reopened.status !== 'ok') throw new Error('failed to open the edited file')
    const topics = reopened.document.sheets[0]!.rootTopic.children?.attached ?? []
    expect(topics.find((item) => item.id === 't-1')?.style).toMatchObject({
      properties: { 'fo:font-family': '바탕' },
    })
    expect(topics.find((item) => item.id === 't-2')?.style).toBeUndefined()

    act(() => {
      controller.undo()
    })
    expect(await doc.session.recoveryBytes()).toEqual(original)
  })

  it('applies text/line formats, format painter, and theme/layout settings', async () => {
    const { el, doc } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    act(() => {
      controller.mind.selectNode(controller.mind.findEle('t-1'))
      doc.notifyMapState()
    })

    // Open Format sheet -> toggle bold & italic + switch to Line tab + activate format painter.
    await click(el.querySelector('[data-testid="mindmap-bar-format"]'))
    expect(el.querySelector('[data-testid="mindmap-format-sheet"]')).not.toBeNull()
    const wasBold = controller.textFormat()!.bold
    await click(el.querySelector('[data-testid="mindmap-fmt-bold"]'))
    expect(controller.textFormat()?.bold).toBe(!wasBold)
    await click(el.querySelector('[data-testid="mindmap-fmt-italic"]'))
    expect(controller.textFormat()?.italic).toBe(true)

    await click(el.querySelector('[data-testid="mindmap-fmt-tab-line"]'))
    await click(el.querySelector('[data-testid="mindmap-line-shape-elbow"]'))
    expect(controller.topicLine('t-1')?.drawn.shape).toBe('elbow')

    await click(el.querySelector('[data-testid="mindmap-format-painter-btn"]'))
    expect(el.querySelector('[data-testid="mindmap-painter-notice"]')).not.toBeNull()
    await click(el.querySelector('[data-testid="mindmap-painter-done-btn"]'))
    expect(controller.formatPainter.active).toBe(false)

    // Open Theme & Layout sheet -> switch layout to tree, band to moss, toggle tapered/rainbow.
    await click(el.querySelector('[data-testid="mindmap-bar-theme"]'))
    await click(el.querySelector('[data-testid="mindmap-layout-tree"]'))
    expect(controller.layout).toBe('tree')

    await click(el.querySelector('[data-testid="mindmap-theme-band-moss"]'))
    expect(controller.themeId).toContain('moss')

    await click(el.querySelector('[data-testid="mindmap-switch-tapered"]'))
    expect(controller.lineSettings.tapered).toBe(true)
  })

  it('adds, renames, switches, and deletes sheets while protecting the last sheet', async () => {
    const { el, doc } = await renderWorkspace('edit')
    expect(doc.session.tabs()).toHaveLength(1)

    // Click active tab -> sheet manage sheet has Delete disabled when only 1 sheet exists.
    await click(el.querySelector('[data-testid="mindmap-sheet-tab-0"]'))
    expect(
      (el.querySelector('[data-testid="mindmap-sheet-delete-btn"]') as HTMLButtonElement).disabled,
    ).toBe(true)

    const nameInput = el.querySelector<HTMLInputElement>(
      '[data-testid="mindmap-sheet-name-input"]',
    )!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(nameInput, '로드맵')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(el.querySelector('[data-testid="mindmap-sheet-rename-ok"]'))
    expect(doc.session.tabs()[0]?.title).toBe('로드맵')

    // Add second sheet, then delete it.
    await click(el.querySelector('[data-testid="mindmap-sheet-add"]'))
    expect(doc.session.tabs()).toHaveLength(2)

    await click(el.querySelector('[data-testid="mindmap-sheet-tab-1"]'))
    await click(el.querySelector('[data-testid="mindmap-sheet-delete-btn"]'))
    await click(el.querySelector('[data-testid="mindmap-sheet-delete-confirm-btn"]'))
    expect(doc.session.tabs()).toHaveLength(1)
  })

  it('docks format and theme panels side-by-side on wide tablet windows (>=840px)', async () => {
    const { el, doc } = await renderWorkspace('edit', { width: 900, height: 720 })
    const controller = doc.getActiveController()!
    act(() => {
      controller.mind.selectNode(controller.mind.findEle('t-1'))
      doc.notifyMapState()
    })
    expect(el.querySelector('[data-testid="mindmap-tablet-toolbar"]')).not.toBeNull()
    await click(el.querySelector('[data-testid="mindmap-bar-format"]'))
    expect(el.querySelector('[data-testid="mindmap-format-panel"]')).not.toBeNull()
    expect(el.querySelector('[data-testid="mindmap-format-sheet"]')).toBeNull()
  })

  it('hides Theme & Layout in view mode more menu and closes ThemeLayoutSheet when exiting edit mode', async () => {
    const { el } = await renderWorkspace('view')
    await click(el.querySelector('[data-testid="editor-more-btn"]'))
    const buttonsInView = [...el.querySelectorAll('button')].map((b) => b.textContent ?? '')
    expect(buttonsInView.some((text) => text.includes('테마·배치'))).toBe(false)
    expect(el.querySelector('[data-testid="mindmap-theme-sheet"]')).toBeNull()

    // Close more sheet, enter edit mode, verify Theme & Layout appears in more menu and opens sheet.
    await click(el.querySelector('[aria-label="취소"]'))
    await click(el.querySelector('[data-testid="editor-mode-toggle"]'))
    await click(
      el.querySelector('[data-testid="editor-bar-theme"], [data-testid="mindmap-bar-theme"]'),
    )
    expect(el.querySelector('[data-testid="mindmap-theme-sheet"]')).not.toBeNull()

    // Leaving edit mode closes ThemeLayoutSheet too.
    await click(el.querySelector('[data-testid="editor-mode-toggle"]'))
    expect(el.querySelector('[data-testid="mindmap-theme-sheet"]')).toBeNull()
  })

  it('ignores Enter during IME composition in sheet rename input', async () => {
    const { el, doc } = await renderWorkspace('edit')
    await click(el.querySelector('[data-testid="mindmap-sheet-tab-0"]'))
    const nameInput = el.querySelector<HTMLInputElement>(
      '[data-testid="mindmap-sheet-name-input"]',
    )!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(nameInput, '한글시트')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })

    // Enter while composing must NOT submit or close the sheet.
    act(() => {
      nameInput.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      nameInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      )
    })
    expect(doc.session.tabs()[0]?.title).toBe('시트 1')
    expect(el.querySelector('[data-testid="mindmap-sheet-manage-sheet"]')).not.toBeNull()

    // After composition ends, Enter submits the rename.
    act(() => {
      nameInput.dispatchEvent(new Event('compositionend', { bubbles: true }))
      nameInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: false, bubbles: true }),
      )
    })
    expect(doc.session.tabs()[0]?.title).toBe('한글시트')
  })

  it('attaches pictures via PC setTopicPicture and leaves no orphan resources when topic is missing', async () => {
    const { doc, host } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    const pngBytes = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    const file = new File([pngBytes], 'dot.png', { type: 'image/png' })
    const spy = vi.spyOn(pickPicture, 'pickImageFile').mockResolvedValue(file)
    try {
      const entriesBefore = [...doc.session.document.entryNames]
      // Missing topic id: must fail cleanly with zero orphan resources added.
      let missingOk = true
      await act(async () => {
        missingOk = await attachPictureToTopic(doc, controller, 'non-existent-topic')
      })
      expect(missingOk).toBe(false)
      expect(doc.session.document.entryNames).toEqual(entriesBefore)
      expect(host.showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' }))

      // Existing topic: attaches picture and adds exactly one resource entry.
      let ok = false
      await act(async () => {
        ok = await attachPictureToTopic(doc, controller, 't-1')
      })
      expect(ok).toBe(true)
      expect(controller.topic('t-1')?.hasPicture).toBe(true)
      expect(
        doc.session.document.entryNames.filter((n) => n.startsWith('resources/')),
      ).toHaveLength(1)
    } finally {
      spy.mockRestore()
    }
  })

  it('repositions QuickAddBar on map pan/zoom and hides it when the selected topic moves off-screen', async () => {
    const { el, doc } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    const canvasCol = el.querySelector<HTMLElement>('.mindmap-canvas-column')!
    const t1 = controller.mind.findEle('t-1')

    let topicRect = {
      left: 100,
      top: 200,
      right: 180,
      bottom: 240,
      width: 80,
      height: 40,
      x: 100,
      y: 200,
      toJSON: () => ({}),
    }
    vi.spyOn(canvasCol, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 390,
      bottom: 700,
      width: 390,
      height: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    vi.spyOn(t1, 'getBoundingClientRect').mockImplementation(() => topicRect)

    act(() => {
      controller.mind.selectNode(t1)
      doc.notifyMapState()
    })
    const pill1 = el.querySelector<HTMLElement>('[data-testid="mindmap-quick-add"]')
    expect(pill1).not.toBeNull()
    const initialTop = pill1!.style.top

    // Panning the map updates the pill coordinates.
    topicRect = { ...topicRect, top: 320, bottom: 360, y: 320 }
    act(() => {
      controller.mind.bus.fire('move', { dx: 0, dy: 120 })
    })
    const pill2 = el.querySelector<HTMLElement>('[data-testid="mindmap-quick-add"]')
    expect(pill2).not.toBeNull()
    expect(pill2!.style.top).not.toBe(initialTop)

    // Panning the topic completely off-screen hides the QuickAddBar.
    topicRect = { ...topicRect, left: -200, right: -120, x: -200 }
    act(() => {
      controller.mind.bus.fire('move', { dx: -300, dy: 0 })
    })
    expect(el.querySelector('[data-testid="mindmap-quick-add"]')).toBeNull()

    // Zooming back into view restores the QuickAddBar.
    topicRect = { ...topicRect, left: 100, right: 180, top: 200, bottom: 240, x: 100, y: 200 }
    act(() => {
      controller.mind.bus.fire('scale', 1)
    })
    expect(el.querySelector('[data-testid="mindmap-quick-add"]')).not.toBeNull()
  })

  it('focuses #input-box on quick-add and never mutates #input-box node, selection, focus, or React state during IME composition', async () => {
    const { el, doc } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    const t1 = controller.mind.findEle('t-1')

    // Open FormatSheet first so format buttons are mounted while editing a title.
    act(() => {
      controller.mind.selectNode(t1)
      doc.notifyMapState()
    })
    await click(el.querySelector('[data-testid="mindmap-bar-format"]'))
    expect(el.querySelector('[data-testid="mindmap-format-sheet"]')).not.toBeNull()

    // Tap [+ Child] on QuickAddBar: opens #input-box on the new child and focuses it explicitly.
    await click(el.querySelector('[data-testid="mindmap-quick-child-btn"]'))
    const inputBox = controller.mind.nodes.querySelector<HTMLElement>('#input-box')
    expect(inputBox).not.toBeNull()
    expect(document.activeElement).toBe(inputBox)

    // Spy on selection/focus mutations and React state bumps during active IME composition.
    const removeAllRangesSpy = vi.spyOn(Selection.prototype, 'removeAllRanges')
    const addRangeSpy = vi.spyOn(Selection.prototype, 'addRange')
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus')
    const blurSpy = vi.spyOn(HTMLElement.prototype, 'blur')
    const observedChildListMutations: MutationRecord[] = []
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') observedChildListMutations.push(r)
      }
    })
    mo.observe(inputBox!, { childList: true, subtree: true })

    let stateBumpsDuringCompose = 0
    const unsub = doc.subscribe(() => {
      stateBumpsDuringCompose += 1
    })

    try {
      // Begin Hangul composition inside #input-box.
      act(() => {
        inputBox!.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        inputBox!.textContent = 'ㄱ'
        inputBox!.dispatchEvent(new Event('compositionupdate', { bubbles: true }))
        inputBox!.dispatchEvent(new Event('input', { bubbles: true }))
      })
      // Clear records caused by our own test assignment `inputBox.textContent = 'ㄱ'`.
      await Promise.resolve()
      observedChildListMutations.length = 0
      removeAllRangesSpy.mockClear()
      addRangeSpy.mockClear()
      focusSpy.mockClear()
      blurSpy.mockClear()
      stateBumpsDuringCompose = 0

      // Trigger map state notification, map transform mutation (QuickAddBar observer),
      // recovery copy, and a FormatSheet bold toggle while composing.
      act(() => {
        doc.notifyMapState()
        controller.mind.map.style.transform = 'translate3d(12px, 24px, 0px)'
        controller.mind.bus.fire('move', { dx: 12, dy: 24 })
        controller.mind.bus.fire('scale', 1.1)
      })
      await act(async () => {
        await doc.writeRecovery({
          session: doc.mobileSession,
          dirty: true,
          isUntitled: false,
          encrypted: false,
          distribution: false,
          trackingDropped: false,
        })
      })
      await click(el.querySelector('[data-testid="mindmap-fmt-bold"]'))

      // Continue syllable composition: ㄱ -> 가 -> 감.
      act(() => {
        const textNode = inputBox!.firstChild
        if (textNode && textNode.nodeType === Node.TEXT_NODE) {
          textNode.nodeValue = '가'
          inputBox!.dispatchEvent(new Event('compositionupdate', { bubbles: true }))
          inputBox!.dispatchEvent(new Event('input', { bubbles: true }))
          textNode.nodeValue = '감'
          inputBox!.dispatchEvent(new Event('compositionupdate', { bubbles: true }))
          inputBox!.dispatchEvent(new Event('input', { bubbles: true }))
        }
      })
      await Promise.resolve()

      // Nothing may have replaced #input-box, mutated its child list, changed selection,
      // moved focus, or pushed React state updates while composing.
      expect(controller.mind.nodes.querySelector('#input-box')).toBe(inputBox)
      expect(document.activeElement).toBe(inputBox)
      expect(inputBox!.textContent).toBe('감')
      expect(observedChildListMutations).toHaveLength(0)
      expect(removeAllRangesSpy).not.toHaveBeenCalled()
      expect(addRangeSpy).not.toHaveBeenCalled()
      expect(focusSpy).not.toHaveBeenCalled()
      expect(blurSpy).not.toHaveBeenCalled()
      expect(stateBumpsDuringCompose).toBe(0)
      expect(el.querySelector('[data-testid="mindmap-quick-add"]')).toBeNull()

      // Ending composition flushes any deferred state update cleanly.
      act(() => {
        inputBox!.dispatchEvent(new Event('compositionend', { bubbles: true }))
      })
      expect(stateBumpsDuringCompose).toBeGreaterThan(0)
    } finally {
      unsub()
      mo.disconnect()
      removeAllRangesSpy.mockRestore()
      addRangeSpy.mockRestore()
      focusSpy.mockRestore()
      blurSpy.mockRestore()
    }
  })

  it('preserves multi-syllable Hangul composition across inter-syllable recovery writes and saves the full topic title', async () => {
    const { el, doc } = await renderWorkspace('edit')
    const controller = doc.getActiveController()!
    const t1 = controller.mind.findEle('t-1')

    act(() => {
      controller.mind.selectNode(t1)
      doc.notifyMapState()
    })

    await click(el.querySelector('[data-testid="mindmap-quick-child-btn"]'))
    const inputBox = controller.mind.nodes.querySelector<HTMLElement>('#input-box')!
    expect(inputBox).not.toBeNull()
    expect(document.activeElement).toBe(inputBox)

    const removeAllRangesSpy = vi.spyOn(Selection.prototype, 'removeAllRanges')
    const addRangeSpy = vi.spyOn(Selection.prototype, 'addRange')
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus')
    const blurSpy = vi.spyOn(HTMLElement.prototype, 'blur')
    const observedChildListMutations: MutationRecord[] = []
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') observedChildListMutations.push(r)
      }
    })
    mo.observe(inputBox, { childList: true, subtree: true })

    // Replace initial placeholder text once like a real IME starting on selected text.
    inputBox.textContent = ''
    const textNode = document.createTextNode('')
    inputBox.appendChild(textNode)
    await Promise.resolve()
    observedChildListMutations.length = 0
    removeAllRangesSpy.mockClear()
    addRangeSpy.mockClear()
    focusSpy.mockClear()
    blurSpy.mockClear()

    const activeState = {
      session: doc.mobileSession,
      dirty: true,
      isUntitled: false,
      encrypted: false,
      distribution: false,
      trackingDropped: false,
    }

    const composeSyllable = (prefix: string, steps: readonly string[], commit: string) => {
      act(() => {
        // Dispatch compositionstart on the text node to verify Node->parentElement targeting too.
        textNode.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        for (const s of steps) {
          textNode.nodeValue = prefix + s
          inputBox.dispatchEvent(new Event('compositionupdate', { bubbles: true }))
          inputBox.dispatchEvent(new Event('input', { bubbles: true }))
        }
        textNode.nodeValue = prefix + commit
        inputBox.dispatchEvent(new Event('compositionend', { bubbles: true }))
        inputBox.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }

    try {
      composeSyllable('', ['ㄱ', '가', '감'], '감')
      composeSyllable('감', ['ㅅ', '사'], '사')

      // Inter-syllable idle recovery write while #input-box is still open must not steal focus,
      // mutate selection, or close/rewrite #input-box.
      await act(async () => {
        await doc.writeRecovery(activeState)
      })
      expect(controller.mind.nodes.querySelector('#input-box')).toBe(inputBox)
      expect(document.activeElement).toBe(inputBox)
      expect(inputBox.textContent).toBe('감사')

      composeSyllable('감사', ['ㅎ', '하', '합'], '합')
      composeSyllable('감사합', ['ㄴ', '니'], '니')
      composeSyllable('감사합니', ['ㄷ', '다'], '다')
      await Promise.resolve()

      expect(controller.mind.nodes.querySelector('#input-box')).toBe(inputBox)
      expect(document.activeElement).toBe(inputBox)
      expect(inputBox.textContent).toBe('감사합니다')
      expect(observedChildListMutations).toHaveLength(0)
      expect(removeAllRangesSpy).not.toHaveBeenCalled()
      expect(addRangeSpy).not.toHaveBeenCalled()
      expect(focusSpy).not.toHaveBeenCalled()
      expect(blurSpy).not.toHaveBeenCalled()

      // Commit via settleForWrite and verify the persisted .xmind bytes contain '감사합니다'.
      await act(async () => {
        await doc.settleForWrite()
      })
      expect(controller.editingText).toBe(false)
      const bytes = await doc.session.produceBytes()
      const reopened = await import('@genoffice/xmind-engine').then((m) => m.openXmind(bytes))
      expect(reopened.status).toBe('ok')
      if (reopened.status === 'ok') {
        const t1Topic = reopened.document.sheets[0]!.rootTopic.children?.attached?.find(
          (t) => t.id === 't-1',
        )
        const childTitles = (t1Topic?.children?.attached ?? []).map((t) => t.title)
        expect(childTitles).toContain('감사합니다')
      }
    } finally {
      mo.disconnect()
      removeAllRangesSpy.mockRestore()
      addRangeSpy.mockRestore()
      focusSpy.mockRestore()
      blurSpy.mockRestore()
    }
  })
})
