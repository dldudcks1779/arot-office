/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArotUpdateApi, ArotUpdateState } from '../src/shared/arot-update'
import type { HomeApi } from '../src/shared/home-api'
import { ArotUpdates, UpdateStatusButton } from '../src/renderer/src/ArotUpdates'

const initial: ArotUpdateState = {
  currentVersion: '1.0.1',
  configured: false,
  mounted: false,
  phase: 'disconnected',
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
    openTokenPage: vi.fn(async () => {}),
    configure: vi.fn(async () => {}),
    check: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    restart: vi.fn(async () => {}),
  }
  window.aiOffice = { arotUpdate: api } as HomeApi
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('private release settings', () => {
  it('clears the masked token immediately and never shows raw IPC failures', async () => {
    const sample = 'github_pat_test_only'
    api.configure = vi.fn(async () => {
      throw Error(sample)
    })
    await act(async () => root.render(createElement(ArotUpdates)))
    await act(async () => button('GitHub에서 토큰 만들기').click())
    expect(api.openTokenPage).toHaveBeenCalledOnce()
    const input = host.querySelector('input')!
    expect(input.type).toBe('password')
    input.value = '  ' + sample
    await act(async () => {
      button('연결하고 확인').click()
      expect(input.value).toBe('')
    })
    expect(api.configure).toHaveBeenCalledWith(sample)
    expect(host.innerHTML).not.toContain(sample)
    expect(host.querySelector('[role=alert]')?.textContent).toContain('토큰')
  })

  it('changes from manual check to progress to restart without auto-restarting', async () => {
    const connected = { ...initial, configured: true }
    const next = { ...connected, availableVersion: '1.0.2' }
    await act(async () => root.render(createElement(ArotUpdates)))
    act(() => emit({ ...connected, phase: 'current' }))
    await act(async () => button('지금 확인').click())
    expect(api.check).toHaveBeenCalledOnce()
    act(() => emit({ ...next, phase: 'downloading', percent: 38 }))
    expect(button('지금 확인').disabled).toBe(true)
    expect(host.querySelector('progress')?.value).toBe(38)
    act(() => emit({ ...next, phase: 'ready' }))
    expect(host.textContent).toContain('1.0.2')
    expect(api.restart).not.toHaveBeenCalled()
    await act(async () => button('다시 시작 및 설치').click())
    expect(api.restart).toHaveBeenCalledOnce()
  })

  it('allows replacement after expiry and confirms disconnect explicitly', async () => {
    await act(async () => root.render(createElement(ArotUpdates)))
    act(() => emit({ ...initial, configured: true, phase: 'error', error: '만료' }))
    expect(host.querySelector('[role=status]')?.textContent).toBe('만료')
    act(() => button('토큰 교체').click())
    expect(host.querySelector('input')?.value).toBe('')
    act(() => button('취소').click())
    act(() => button('연결 해제').click())
    expect(api.disconnect).not.toHaveBeenCalled()
    await act(async () => button('토큰 삭제 및 연결 해제').click())
    expect(api.disconnect).toHaveBeenCalledOnce()
  })

  it('explains how to move the app off a mounted disk image before setup', async () => {
    api.get = async () => ({ ...initial, mounted: true })
    await act(async () => root.render(createElement(ArotUpdates)))
    expect(host.textContent).toContain('응용 프로그램')
    expect(host.querySelector('input')).toBeNull()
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
    act(() => emit({ ...initial, configured: true, phase: 'ready' }))
    await act(async () => resolve(initial))
    button('업데이트 준비 완료').click()
    expect(onClick).toHaveBeenCalledOnce()
  })
})
