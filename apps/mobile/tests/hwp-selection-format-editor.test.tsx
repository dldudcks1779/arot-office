// Bold from the HWP block menu runs the same page-editor command as the floating row's bold,
// marks the document edited, and asks the page editor to keep the block over the format.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const studio = vi.hoisted(() => ({
  iframe: null as HTMLIFrameElement | null,
  execute: null as null | ((command: string) => Promise<void>),
  invoke: null as null | ((id: string, method: string, args: unknown[]) => unknown),
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    const doc = iframe.contentDocument!
    doc.body.innerHTML = '<div id="scroll-container"><div id="scroll-content"></div></div>'
    studio.iframe = iframe
    return {
      element: iframe,
      chrome: { set: vi.fn(async () => {}) },
      commands: {
        execute: vi.fn((command: string) => studio.execute!(command)),
        context: vi.fn(async () => ({ isDirty: false })),
      },
      plugins: {
        load: vi.fn(async () => {}),
        invoke: vi.fn(async (id: string, method: string, args: unknown[]) =>
          studio.invoke!(id, method, args),
        ),
      },
      loadFile: vi.fn(async () => {}),
      exportHwp: vi.fn(async () => new Uint8Array([1])),
      exportHwpx: vi.fn(async () => new Uint8Array([1])),
      notifySaved: vi.fn(async () => {}),
      destroy: vi.fn(() => iframe.remove()),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({
  registerMobileKoreanFonts: vi.fn(async () => {}),
}))

import {
  HwpMobileEditor,
  type HwpMobileEditorHandle,
} from '../src/renderer/editors/HwpMobileEditor'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const layout = {
  version: 4,
  adjustable: true,
  canEditRange: true,
  start: { x: 40, top: 200, bottom: 220 },
  end: { x: 120, top: 200, bottom: 220 },
}

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  for (const name of ['clientWidth', 'clientHeight'] as const) {
    Object.defineProperty(HTMLIFrameElement.prototype, name, {
      get: () => (name === 'clientWidth' ? 400 : 700),
      configurable: true,
    })
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete (HTMLIFrameElement.prototype as { clientWidth?: number }).clientWidth
  delete (HTMLIFrameElement.prototype as { clientHeight?: number }).clientHeight
})

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
  })
}

describe('HWP block menu bold', () => {
  it('runs format:bold like the floating row, marks the document edited and keeps the block', async () => {
    const commands: string[] = []
    studio.execute = async (command) => void commands.push(command)
    const requests: Array<{ action: string }> = []
    studio.invoke = (_id, method, args) => {
      if (method !== 'mobileTextSelection') return null
      const request = args[0] as { action: string }
      requests.push(request)
      return request.action === 'clear' ? null : layout
    }
    const onDirty = vi.fn()
    const onDocumentEdited = vi.fn()
    const ref = createRef<HwpMobileEditorHandle>()
    act(() =>
      root.render(
        <HwpMobileEditor
          ref={ref}
          fileName="a.hwp"
          documentBytes={new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])}
          mode="edit"
          canEdit
          lang="en"
          theme="light"
          onDirty={onDirty}
          onDocumentEdited={onDocumentEdited}
          onOpenFormatSheet={() => {}}
        />,
      ),
    )
    await flush()
    const surface = studio.iframe!.contentDocument!.getElementById('scroll-container')!
    const press = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 60,
      clientY: 210,
    })
    Object.defineProperties(press, {
      pointerType: { value: 'touch' },
      pointerId: { value: 1 },
      isPrimary: { value: true },
    })
    act(() => {
      surface.dispatchEvent(press)
      surface.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    })
    await flush()
    const bold = host.querySelector<HTMLButtonElement>('[data-testid="hwp-selection-bold"]')
    expect(bold).not.toBeNull()
    commands.length = 0
    onDirty.mockClear()
    act(() => bold!.click())
    await flush()
    expect(commands).toEqual(['format:bold'])
    expect(onDirty).toHaveBeenCalled()
    expect(onDocumentEdited).toHaveBeenCalled()
    expect(requests.at(-1)).toEqual({ action: 'formatted', version: 4 })
    expect(host.querySelector('[data-testid="hwp-selection-menu"]')).not.toBeNull()

    // the floating row's bold runs the very same command
    commands.length = 0
    act(() => ref.current!.runAction('bold'))
    await flush()
    expect(commands).toEqual(['format:bold'])
  })
})
