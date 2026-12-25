/** @vitest-environment jsdom */
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installMiddleAutoscroll } from '@genoffice/ui'
import { useStagePan } from '../src/renderer/preview/use-stage-pan'

type PanApi = ReturnType<typeof useStagePan>

let root: Root
let container: HTMLDivElement
let api: PanApi
let mounted = true

function Harness({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  api = useStagePan(ref, enabled)
  return createElement(
    'div',
    { ref, 'data-testid': 'stage' },
    createElement('button', { 'data-testid': 'button' }, 'ok'),
    createElement('input', { 'data-testid': 'field' }),
  )
}

async function render(enabled = true): Promise<void> {
  await act(async () => {
    root.render(createElement(Harness, { enabled }))
  })
}

const stage = () => document.querySelector('[data-testid="stage"]') as HTMLDivElement

function pointer(
  target: Element,
  type: string,
  init: { button?: number; clientX?: number; clientY?: number; pointerId?: number } = {},
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  })
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 })
  Object.defineProperty(event, 'pointerType', { value: 'mouse' })
  target.dispatchEvent(event)
  return event
}

async function key(
  target: EventTarget,
  type: 'keydown' | 'keyup',
  keyValue = ' ',
): Promise<KeyboardEvent> {
  const event = new KeyboardEvent(type, {
    key: keyValue,
    code: 'Space',
    bubbles: true,
    cancelable: true,
  })
  await act(async () => {
    target.dispatchEvent(event)
  })
  return event
}

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  mounted = true
  await render()
})

afterEach(async () => {
  if (mounted) await act(async () => root.unmount())
  container.remove()
})

describe('useStagePan', () => {
  it('marks the stage so middle-button autoscroll leaves it alone', () => {
    expect(stage().hasAttribute('data-no-autoscroll')).toBe(true)
  })

  it('pans by minus the travel on a middle-button drag', async () => {
    const el = stage()
    el.scrollLeft = 100
    el.scrollTop = 200
    await act(async () => {
      pointer(el, 'pointerdown', { button: 1, clientX: 50, clientY: 50 })
    })
    expect(el.dataset.pan).toBe('active')

    await act(async () => {
      pointer(el, 'pointermove', { button: 1, clientX: 80, clientY: 30, pointerId: 1 })
    })
    expect(el.scrollLeft).toBe(70)
    expect(el.scrollTop).toBe(220)

    await act(async () => {
      pointer(el, 'pointerup', { button: 1, clientX: 80, clientY: 30 })
    })
    expect(el.hasAttribute('data-pan')).toBe(false)
  })

  it('pans on a middle drag without also starting middle-button autoscroll', async () => {
    const uninstall = installMiddleAutoscroll(window)
    try {
      const el = stage()
      el.scrollLeft = 100
      el.scrollTop = 100
      await act(async () => {
        pointer(el, 'pointerdown', { button: 1, clientX: 20, clientY: 20, pointerId: 9 })
        pointer(el, 'pointermove', { button: 1, clientX: 50, clientY: 40, pointerId: 9 })
      })
      expect(el.scrollLeft).toBe(70)
      expect(el.scrollTop).toBe(80)
      expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
      await act(async () => {
        pointer(el, 'pointerup', { button: 1, clientX: 50, clientY: 40, pointerId: 9 })
      })
    } finally {
      uninstall()
    }
  })

  it('does not pan on a left drag unless Space is held', async () => {
    const el = stage()
    el.scrollLeft = 100
    el.scrollTop = 100
    await act(async () => {
      pointer(el, 'pointerdown', { button: 0, clientX: 10, clientY: 10 })
      pointer(el, 'pointermove', { button: 0, clientX: 40, clientY: 50 })
    })
    expect(el.scrollLeft).toBe(100)
    expect(el.scrollTop).toBe(100)
    expect(el.hasAttribute('data-pan')).toBe(false)
  })

  it('holds Space for panning without scrolling or pressing, then drags with the left button', async () => {
    const el = stage()
    const down = await key(document.body, 'keydown')
    expect(down.defaultPrevented).toBe(true)
    expect(api.spaceHeld).toBe(true)
    expect(el.dataset.pan).toBe('ready')

    el.scrollLeft = 300
    el.scrollTop = 300
    await act(async () => {
      pointer(el, 'pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 4 })
    })
    expect(el.dataset.pan).toBe('active')
    await act(async () => {
      pointer(el, 'pointermove', { button: 0, clientX: 90, clientY: 130, pointerId: 4 })
    })
    expect(el.scrollLeft).toBe(310)
    expect(el.scrollTop).toBe(270)
    await act(async () => {
      pointer(el, 'pointerup', { button: 0, clientX: 90, clientY: 130, pointerId: 4 })
    })
    expect(el.dataset.pan).toBe('ready')

    const up = await key(document.body, 'keyup')
    expect(up.defaultPrevented).toBe(true)
    expect(api.spaceHeld).toBe(false)
    expect(el.hasAttribute('data-pan')).toBe(false)
  })

  it('leaves Space alone in form fields and buttons', async () => {
    const field = document.querySelector('[data-testid="field"]') as HTMLInputElement
    const button = document.querySelector('[data-testid="button"]') as HTMLButtonElement
    const inField = await key(field, 'keydown')
    expect(inField.defaultPrevented).toBe(false)
    expect(api.spaceHeld).toBe(false)
    const inButton = await key(button, 'keydown')
    expect(inButton.defaultPrevented).toBe(false)
    expect(stage().hasAttribute('data-pan')).toBe(false)
  })

  it('does not start a drag from a button or field even with Space held', async () => {
    const el = stage()
    await key(document.body, 'keydown')
    const button = document.querySelector('[data-testid="button"]') as HTMLButtonElement
    el.scrollLeft = 50
    await act(async () => {
      pointer(button, 'pointerdown', { button: 0, clientX: 10, clientY: 10 })
      pointer(button, 'pointermove', { button: 0, clientX: 40, clientY: 40 })
    })
    expect(el.scrollLeft).toBe(50)
    expect(el.dataset.pan).toBe('ready')
  })

  it('clears Space and any drag on window blur and pointercancel', async () => {
    const el = stage()
    await key(document.body, 'keydown')
    await act(async () => {
      pointer(el, 'pointerdown', { button: 0, clientX: 0, clientY: 0, pointerId: 2 })
    })
    expect(el.dataset.pan).toBe('active')
    await act(async () => {
      pointer(el, 'pointercancel', { button: 0, pointerId: 2 })
    })
    expect(el.dataset.pan).toBe('ready')

    await act(async () => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(api.spaceHeld).toBe(false)
    expect(el.hasAttribute('data-pan')).toBe(false)
  })

  it('scales pan messages from the frame, including travel on start and end', async () => {
    const el = stage()
    el.scrollLeft = 100
    el.scrollTop = 100
    act(() => api.onFramePan({ phase: 'start', dx: 5, dy: 10 }))
    expect(el.dataset.pan).toBe('active')
    expect(el.scrollLeft).toBe(95)
    expect(el.scrollTop).toBe(90)
    act(() => api.onFramePan({ phase: 'move', dx: 25, dy: -15 }))
    expect(el.scrollLeft).toBe(70)
    expect(el.scrollTop).toBe(105)
    act(() => api.onFramePan({ phase: 'end', dx: 3, dy: -4 }))
    expect(el.scrollLeft).toBe(67)
    expect(el.scrollTop).toBe(109)
    expect(el.hasAttribute('data-pan')).toBe(false)

    await key(document.body, 'keydown')
    act(() => api.onFramePan({ phase: 'start', dx: 0, dy: 0 }))
    expect(el.dataset.pan).toBe('active')
    act(() => api.onFramePan({ phase: 'end', dx: 0, dy: 0 }))
    expect(el.dataset.pan).toBe('ready')
  })

  it('does nothing when disabled', async () => {
    await render(false)
    const el = stage()
    expect(el.hasAttribute('data-no-autoscroll')).toBe(false)
    el.scrollLeft = 100
    await act(async () => {
      pointer(el, 'pointerdown', { button: 1, clientX: 0, clientY: 0 })
      pointer(el, 'pointermove', { button: 1, clientX: 30, clientY: 30 })
    })
    expect(el.scrollLeft).toBe(100)
    const down = await key(document.body, 'keydown')
    expect(down.defaultPrevented).toBe(false)
    expect(el.hasAttribute('data-pan')).toBe(false)
    act(() => api.onFramePan({ phase: 'move', dx: 40, dy: 40 }))
    expect(el.scrollLeft).toBe(100)
  })

  it('cleans up its attributes and listeners on unmount', async () => {
    const el = stage()
    await key(document.body, 'keydown')
    await act(async () => root.unmount())
    mounted = false
    expect(el.hasAttribute('data-pan')).toBe(false)
    expect(el.hasAttribute('data-no-autoscroll')).toBe(false)
    const down = await key(document.body, 'keydown')
    expect(down.defaultPrevented).toBe(false)
  })
})
