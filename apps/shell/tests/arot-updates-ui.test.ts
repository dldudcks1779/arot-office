/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArotUpdateApi, ArotUpdateState } from '../src/shared/arot-update'
import type { HomeApi } from '../src/shared/home-api'
import { ArotUpdates, UpdateStatusButton } from '../src/renderer/src/ArotUpdates'

const initial: ArotUpdateState = {
  currentVersion: '1.2.0',
  enabled: true,
  mounted: false,
  phase: 'idle',
}
let host: HTMLDivElement
let root: Root
let api: ArotUpdateApi
let emit: (state: ArotUpdateState) => void
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name)!

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  api = {
    get: async () => initial,
    onChange: (cb) => {
      emit = cb
      return vi.fn()
    },
    setEnabled: vi.fn(async () => {}),
    check: vi.fn(async () => {}),
    restart: vi.fn(async () => {}),
  }
  window.aiOffice = { arotUpdate: api } as HomeApi
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('public release settings', () => {
  it('shows the running version and enabled switch without requiring an account', async () => {
    api.get = async () => ({ ...initial, currentVersion: '3.1.2' })
    await act(async () => root.render(createElement(ArotUpdates)))
    expect(host.textContent).toContain('현재 버전 3.1.2')
    expect(host.querySelector('input, form')).toBeNull()
    expect(host.textContent).not.toMatch(/로그인|토큰|저장소 연결/)
    expect(host.querySelector('[role=switch]')?.getAttribute('aria-checked')).toBe('true')
    expect(api.setEnabled).not.toHaveBeenCalled()
  })

  it('keeps manual checks available while automatic updates are disabled', async () => {
    await act(async () => root.render(createElement(ArotUpdates)))
    const toggle = host.querySelector<HTMLButtonElement>('[role=switch]')!
    await act(async () => toggle.click())
    expect(api.setEnabled).toHaveBeenCalledWith(false)
    act(() => emit({ ...initial, enabled: false, phase: 'disabled' }))
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await act(async () => button('지금 확인').click())
    expect(api.check).toHaveBeenCalledOnce()
    act(() => emit({ ...initial, enabled: false, phase: 'current' }))
    expect(host.textContent).toContain('최신 버전입니다')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await act(async () => toggle.click())
    expect(api.setEnabled).toHaveBeenLastCalledWith(true)
  })

  it('changes from manual check to progress to restart without auto-restarting', async () => {
    const next = { ...initial, availableVersion: '1.2.1' }
    await act(async () => root.render(createElement(ArotUpdates)))
    act(() => emit({ ...initial, phase: 'current' }))
    await act(async () => button('지금 확인').click())
    expect(api.check).toHaveBeenCalledOnce()
    act(() => emit({ ...next, phase: 'downloading', percent: 38 }))
    expect(button('지금 확인').disabled).toBe(true)
    expect(host.querySelector('progress')?.value).toBe(38)
    act(() => emit({ ...next, phase: 'ready' }))
    expect(host.textContent).toContain('1.2.1')
    expect(host.textContent).toContain('앱을 종료하면 설치됩니다')
    expect(api.restart).not.toHaveBeenCalled()
    await act(async () => button('다시 시작 및 설치').click())
    expect(api.restart).toHaveBeenCalledOnce()
  })

  it('requires an explicit restart for a manual update when automation is off', async () => {
    api.get = async () => ({
      ...initial,
      phase: 'ready',
      enabled: false,
      availableVersion: '1.2.1',
    })
    await act(async () => root.render(createElement(ArotUpdates)))
    expect(host.textContent).not.toContain('앱을 종료하면 설치됩니다')
    expect(host.querySelector('[role=status]')?.textContent).toContain('다시 시작 및 설치')
    await act(async () => button('다시 시작 및 설치').click())
    expect(api.restart).toHaveBeenCalledOnce()
  })

  it('offers retry on error without exposing raw IPC exceptions', async () => {
    api.check = vi.fn(async () => {
      throw Error('internal detail')
    })
    await act(async () => root.render(createElement(ArotUpdates)))
    act(() => emit({ ...initial, phase: 'error', error: '인터넷 연결을 확인하세요.' }))
    expect(host.querySelector('[role=status]')?.textContent).toBe('인터넷 연결을 확인하세요.')
    await act(async () => button('지금 확인').click())
    expect(host.querySelector('[role=alert]')?.textContent).toContain('확인')
    expect(host.textContent).not.toContain('internal detail')
  })

  it('explains how to move the app off a mounted disk image before setup', async () => {
    api.get = async () => ({ ...initial, mounted: true })
    await act(async () => root.render(createElement(ArotUpdates)))
    expect(host.textContent).toContain('응용 프로그램')
    expect(host.querySelector('button')).toBeNull()
  })

  it('takes a push over a stale snapshot and opens settings from the tab strip', async () => {
    const onClick = vi.fn()
    let resolve!: (s: ArotUpdateState) => void
    api.get = () =>
      new Promise<ArotUpdateState>((r) => {
        resolve = r
      })
    await act(async () => root.render(createElement(UpdateStatusButton, { onClick })))
    expect(host.querySelector('button')).toBeNull()
    act(() => emit({ ...initial, phase: 'ready' }))
    await act(async () => resolve(initial))
    button('업데이트 준비 완료').click()
    expect(onClick).toHaveBeenCalledOnce()
  })
})
