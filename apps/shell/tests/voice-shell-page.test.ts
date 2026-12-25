/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorChoiceList } from '../src/renderer/src/editor-choice/EditorChoiceList'
import { LocaleProvider } from '../src/renderer/src/locale'
import { SpeechModelsField } from '../src/renderer/src/SettingsSpeechModels'
import { TabBar } from '../src/renderer/src/TabBar'
import { formatLength, UnsavedRecordings } from '../src/renderer/src/UnsavedRecordings'
import { EDITOR_ITEM_IDS } from '../src/shared/editor-choice'
import type { TabsApi, TabSummary } from '../src/shared/tabs-api'
import type { UnsavedRecordingEntry, VoiceShellApi } from '../src/shared/voice-api'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let api: { [K in keyof VoiceShellApi]: ReturnType<typeof vi.fn> }
let listChanged: () => void

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  api = {
    recording: vi.fn(async () => null),
    onRecording: vi.fn(() => () => {}),
    showRecording: vi.fn(),
    unsaved: vi.fn(async () => []),
    onUnsavedChanged: vi.fn((handler: () => void) => {
      listChanged = handler
      return () => {}
    }),
    openUnsaved: vi.fn(),
    deleteUnsaved: vi.fn(async () => {}),
    modelsSize: vi.fn(async () => 500 * 1024 * 1024),
    removeModels: vi.fn(async () => {}),
  }
  window.aiOfficeVoice = api as unknown as VoiceShellApi
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.aiOfficeVoice
  history.replaceState(null, '', '/')
})

const render = (element: ReactElement) =>
  act(async () => root.render(createElement(LocaleProvider, { initial: 'ko' }, element)))
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((one) => one.textContent === name)
const click = (name: string) => act(async () => button(name)!.click())

describe('recordings that are in no file', () => {
  const entry: UnsavedRecordingEntry = {
    session: 'abc',
    createdAt: new Date(2026, 11, 20, 14, 30).toISOString(),
    durationMs: 3_845_000,
    bytes: 11 * 1024 * 1024,
    addedTo: null,
    unread: false,
    ended: null,
    name: null,
  }

  it('are not mentioned when there are none', async () => {
    await render(createElement(UnsavedRecordings))
    expect(host.textContent).toBe('')
  })

  it('are listed with length, date and size, to open or delete', async () => {
    api.unsaved.mockResolvedValue([entry])
    await render(createElement(UnsavedRecordings))
    expect(host.textContent).toContain('저장하지 않은 녹음')
    expect(host.textContent).toContain('1:04:05')
    expect(host.textContent).toContain('11 MB')
    expect(host.textContent).toContain('2026')
    await click('열기')
    expect(api.openUnsaved).toHaveBeenCalledWith('abc')
    await click('지우기')
    expect(api.deleteUnsaved).toHaveBeenCalledWith('abc')
    api.unsaved.mockResolvedValue([])
    await act(async () => listChanged())
    expect(host.textContent).toBe('')
  })

  it('cannot be deleted while they are being looked into', async () => {
    api.unsaved.mockResolvedValue([{ ...entry, durationMs: null, addedTo: '회의.voicenote' }])
    await render(createElement(UnsavedRecordings))
    expect(host.textContent).toContain('확인하는 중')
    expect(host.textContent).toContain('회의.voicenote에 이어서 녹음')
    expect(button('지우기')).toBeUndefined()
  })

  it('say when some of their sound could not be read, and have the name of a file they were made of', async () => {
    api.unsaved.mockResolvedValue([{ ...entry, unread: true, name: '면담' }])
    await render(createElement(UnsavedRecordings))
    expect(host.textContent).toContain('읽지 못한 소리 있음')
    expect(host.textContent).toContain('면담')
  })

  it('say why they ended when nobody ended them', async () => {
    const ends = ['disk', 'app-absent', 'system', 'broken', null] as const
    api.unsaved.mockResolvedValue(ends.map((ended, i) => ({ ...entry, session: `${i}`, ended })))
    await render(createElement(UnsavedRecordings))
    const said = [...host.querySelectorAll('li')].map((li) => li.textContent!)
    expect(said[0]).toContain('저장 공간이 다 차서 녹음을 마쳤습니다')
    expect(said[1]).toContain('앱이 꺼져 있어 녹음을 마쳤습니다')
    expect(said[2]).toContain('PC가 꺼지거나 로그아웃해 녹음을 마쳤습니다')
    expect(said[3]).toContain('녹음이 끊겼습니다')
    expect(said[4]).not.toMatch(/마쳤습니다|끊겼습니다/)
  })

  it('have a length that reads like a clock', () => {
    expect([0, 65_000, 600_999].map(formatLength)).toEqual(['0:00', '1:05', '10:00'])
  })
})

describe('the sign of a recording in the strip', () => {
  const tab: TabSummary = { id: 't1', kind: 'voice', title: '녹음', closable: true, active: true }
  const strip = async (tabs: TabSummary[]) => {
    Element.prototype.scrollIntoView = () => {}
    window.aiOfficeTabs = {
      list: async () => tabs,
      onChanged: () => () => {},
      onSplitHint: () => () => {},
    } as unknown as TabsApi
    await render(createElement(TabBar, { split: null }))
  }

  it('is on its tab', async () => {
    api.recording.mockResolvedValue({ paused: false })
    await strip([{ ...tab, recording: true }])
    expect(host.querySelector('.tab-item .tab-recording')?.textContent).toBe('녹음 중')
    expect(host.querySelector('.tab-recording-btn')).toBeNull()
  })

  it('is a button when no tab of this window has it', async () => {
    api.recording.mockResolvedValue({ paused: true })
    await strip([tab])
    expect(host.querySelector('.tab-item .tab-recording')).toBeNull()
    await click('녹음 멈춤')
    expect(api.showRecording).toHaveBeenCalled()
  })

  it('is not there without one', async () => {
    await strip([tab])
    expect(host.querySelector('.tab-recording-btn')).toBeNull()
  })

  it('is not even asked about in an app that does not offer voice notes', async () => {
    history.replaceState(null, '', '/?voice=off')
    await strip([tab])
    expect(api.recording).not.toHaveBeenCalled()
    expect(api.onRecording).not.toHaveBeenCalled()
  })
})

describe('the models in the settings', () => {
  it('say what they take, and go only after a question', async () => {
    await render(createElement(SpeechModelsField))
    expect(host.textContent).toContain('500 MB')
    await click('모델 지우기')
    expect(api.removeModels).not.toHaveBeenCalled()
    api.modelsSize.mockResolvedValue(0)
    await act(async () =>
      [...host.querySelectorAll('[role="alertdialog"] button')]
        .at(-1)!
        .dispatchEvent(new MouseEvent('click', { bubbles: true })),
    )
    expect(api.removeModels).toHaveBeenCalled()
    expect((button('모델 지우기') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the choice of editors', () => {
  const props = { aiFeatures: true, onOffChange: vi.fn(), onAiFeaturesChange: vi.fn() }
  const items = () =>
    [...host.querySelectorAll('[data-item]')].map((row) => row.getAttribute('data-item'))

  it('leaves voice notes out of an app that does not offer them, and never all the rest off', async () => {
    await render(createElement(EditorChoiceList, { ...props, off: [] }))
    expect(items()).toContain('voice')
    history.replaceState(null, '', '/?voice=off&images=off')
    const off = EDITOR_ITEM_IDS.filter((id) => !['docs', 'voice', 'image'].includes(id))
    await render(createElement(EditorChoiceList, { ...props, off }))
    expect(items()).not.toContain('voice')
    expect(host.querySelector<HTMLButtonElement>('[data-item="docs"] button')!.disabled).toBe(true)
  })
})
