import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInputGate } from '../src/renderer/editors/inputGate'

const frames: HTMLIFrameElement[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const frame of frames.splice(0)) frame.remove()
})
function frame() {
  const element = document.createElement('iframe')
  document.body.appendChild(element)
  frames.push(element)
  const win = element.contentWindow!
  return {
    win,
    fire: (name: string) => {
      const event = new Event(name, { bubbles: true, cancelable: true })
      win.document.body.dispatchEvent(event)
      return !event.defaultPrevented
    },
  }
}

describe('the gate of an editor frame', () => {
  it('opens when the last one that closed it is done, each with its own', async () => {
    const gate = createInputGate()
    const page = frame()
    gate.attach(page.win)
    const first = (await gate.close())!
    const second = (await gate.close())!
    expect([first.held(), second.held()]).toEqual([true, true])
    second.release()
    second.release()
    expect([first.held(), second.held()]).toEqual([true, false])
    expect(page.fire('beforeinput')).toBe(false)
    first.release()
    expect(gate.isClosed()).toBe(false)
    expect(page.fire('beforeinput')).toBe(true)
  })

  it('ends all of them when told to open', async () => {
    const gate = createInputGate()
    gate.attach(frame().win)
    const first = (await gate.close())!
    const second = (await gate.close())!
    gate.open()
    expect([gate.isClosed(), first.held(), second.held()]).toEqual([false, false, false])
  })

  it('opens for a frame that is loaded only what was closed until then', async () => {
    const gate = createInputGate()
    const old = frame()
    const detach = gate.attach(old.win)
    const other = (await gate.close())!
    const until = (await gate.close())!
    until.releaseOnLoad()
    expect(until.held()).toBe(true)
    detach()
    const next = frame()
    gate.attach(next.win)
    gate.loaded()
    expect([other.held(), until.held()]).toEqual([true, false])
    expect(next.fire('keydown')).toBe(false)
    other.release()
    expect(next.fire('keydown')).toBe(true)
  })

  it('waits with everyone for a composition', async () => {
    const gate = createInputGate()
    const page = frame()
    gate.attach(page.win)
    page.fire('compositionstart')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const both = [gate.close(), gate.close()]
    page.fire('compositionend')
    // not by the time limit
    await vi.advanceTimersByTimeAsync(10)
    expect(gate.isClosed()).toBe(true)
    for (const own of await Promise.all(both)) own!.release()
    expect(gate.isClosed()).toBe(false)
  })
})
