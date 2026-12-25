/** The whole app with a phone in memory, and the hands of a person. Voice notes are switched on by the test. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { expect, vi } from 'vitest'
import { bytesSource, openNote, type OpenedNote } from '@genoffice/voice-note'
import { createMobileClient } from '@genoffice/mobile-bridge/transport'
import { MobileApp } from '../../src/renderer/App'
import { resetVoiceService } from '../../src/renderer/editors/voice/host/service'
import { pressNewDocument } from './homeEntry'
import { soundAndMarks } from './soundAndMarks'
import { VoicePhone } from './voicePhone'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// The first screen of a machine that is busy with other tests takes its time.
vi.setConfig({ testTimeout: 60_000 })

/** The phone of the test that runs. */
export let phone: VoicePhone
const mounts: { div: HTMLElement; root: Root }[] = []
export const settle = (ms = 60) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

export async function until(what: () => unknown, ms = 20_000): Promise<void> {
  for (const end = Date.now() + ms; ;) {
    try {
      if (what()) return
    } catch (error) {
      if (Date.now() > end) throw error
    }
    if (Date.now() > end) throw new Error(`it did not come: ${what}\n${text().slice(0, 600)}`)
    await settle(20)
  }
}

export const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
export const text = () => document.body.textContent ?? ''
export const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')]
export const named = (name: string) => buttons().find((button) => button.textContent === name)
export const command = (name: string) => phone.calls.filter(({ command }) => command === name)

export async function press(target: string | Element | null | undefined): Promise<void> {
  const element = typeof target === 'string' ? (byId(target) ?? named(target)) : target
  expect(element, String(target)).toBeTruthy()
  await act(async () => {
    ;(element as HTMLElement).click()
  })
  await settle(20)
}

/** Writes in the last line of the notes of a recording, and presses Enter. */
export async function noteDown(value: string, enter = true): Promise<void> {
  const line = [...document.querySelectorAll<HTMLTextAreaElement>('.vn-pad textarea')].at(-1)!
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    line.focus()
    set.call(line, value)
    line.dispatchEvent(new Event('input', { bubbles: true }))
  })
  if (!enter) return
  const init = { inputType: 'insertLineBreak', bubbles: true, cancelable: true }
  await act(async () => void line.dispatchEvent(new InputEvent('beforeinput', init)))
}

/** The app as it begins; a second call is the app begun anew on the same phone. */
export async function openApp(): Promise<HTMLElement> {
  closeApp()
  resetVoiceService()
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  await act(async () => {
    root.render(<MobileApp client={createMobileClient(phone.transport)} />)
  })
  await until(() => byId('mobile-home-screen'))
  return div
}
export function closeApp(): void {
  for (const { div, root } of mounts.splice(0)) {
    act(() => root.unmount())
    div.remove()
  }
}

export async function newNote(): Promise<void> {
  await pressNewDocument(document, 'voicenote', press)
  await until(() => byId('voice-start'))
}
export async function record(durationMs = 10_000): Promise<void> {
  await newNote()
  await press('voice-start')
  await until(() => byId('voice-finish'))
  await act(async () => phone.record(durationMs))
  await settle()
}
/** A recording that is finished and asked about. */
export async function recorded(durationMs?: number): Promise<void> {
  await record(durationMs)
  await press('voice-finish')
  await until(() => byId('voice-settle'))
}
export const fileOf = async (key = 'saved'): Promise<OpenedNote> =>
  openNote(bytesSource(phone.documents.get(key)!.bytes!))

export function beginAnew(): void {
  soundAndMarks()
  phone = new VoicePhone()
  localStorage.clear()
}
export function putAway(): void {
  closeApp()
  resetVoiceService()
  document.body.innerHTML = ''
}
