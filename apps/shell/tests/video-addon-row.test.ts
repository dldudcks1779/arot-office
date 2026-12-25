/**
 * @vitest-environment jsdom
 */
// Settings → Editors and AI: the video editor is added and deleted here (decision 0254).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import release from '../../video/release.json'
import type { VideoAddonApi, VideoAddonState } from '../../video/src/shared/addon'
import { VideoAddonRow } from '../src/renderer/src/editor-settings/VideoAddonRow'
import { LocaleProvider } from '../src/renderer/src/locale'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let tell: (state: VideoAddonState) => void = () => {}
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function show(state: VideoAddonState): Promise<VideoAddonApi> {
  const api: VideoAddonApi = {
    get: async () => state,
    add: vi.fn(async (): Promise<VideoAddonState> => ({ kind: 'getting', done: 0 })),
    addFile: vi.fn(async () => state),
    cancel: vi.fn(async () => {}),
    remove: vi.fn(async (): Promise<VideoAddonState> => ({ kind: 'none', megabytes: 66 })),
    onChange: (handler) => {
      tell = handler
      return () => {}
    },
  }
  await act(async () => {
    root.render(createElement(LocaleProvider, null, createElement(VideoAddonRow, { api })))
  })
  return api
}
const buttons = () => [...host.querySelectorAll('button')]
const press = (at: number) => act(async () => buttons()[at]!.click())
const row = () => host.querySelector('[data-testid="video-addon"]')

describe('the video editor in Settings', () => {
  it('does not show where the app offers none', async () => {
    await show({ kind: 'unavailable' })
    expect(row()).toBeNull()
  })

  it('says how much is fetched, and how far it is, with a way to stop', async () => {
    const api = await show({ kind: 'none', megabytes: 66 })
    expect(host.textContent).toContain('66')
    await press(1)
    expect(api.add).toHaveBeenCalledOnce()
    act(() => tell({ kind: 'getting', done: 0.426 }))
    expect(host.textContent).toContain('42')
    expect(host.querySelector('progress')!.value).toBeCloseTo(0.426)
    await press(0)
    expect(api.cancel).toHaveBeenCalledOnce()
  })

  it('asks before it is deleted', async () => {
    const api = await show({ kind: 'ready', megabytes: 223 })
    await press(0)
    expect(api.remove).not.toHaveBeenCalled()
    expect(buttons()).toHaveLength(2)
    await press(1)
    expect(api.remove).toHaveBeenCalledOnce()
    expect(row()!.getAttribute('data-state')).toBe('none')
  })

  it('says why it could not', async () => {
    await show({ kind: 'none', megabytes: 66, failed: 'file' })
    expect(host.querySelector('[role="status"]')!.textContent).not.toBe('')
  })
})

describe('the installer', () => {
  it('has the page and server of the video editor only once it is released, and never its kit', () => {
    const config = readFileSync(join(__dirname, '../electron-builder.cjs'), 'utf8')
    expect(config).toContain("'../video/release.json'")
    expect(config).not.toMatch(/video\/out\/(kit|pack)|video\/out'/)
    expect(config).toMatch(/\.\.\.\(VIDEO_EDITOR_RELEASED\s*\?/)
    expect(typeof release.released).toBe('boolean')
  })
})
