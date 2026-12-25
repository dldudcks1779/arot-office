import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  INPUT_ACCESS_COMMAND,
  INPUT_ACCESS_EVENT,
  UNKNOWN_INPUT_ACCESS,
  type InputAccess,
} from '@genoffice/mobile-bridge/input-access'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { useInputAccess } from '../src/renderer/shell/useInputAccess'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface PendingRead {
  resolve(value: unknown): void
  reject(err: unknown): void
}

/** A client whose every read stays pending until the test answers it. */
function manualClient() {
  const reads: PendingRead[] = []
  const invoke = vi.fn(
    (_command: string, _args?: Record<string, unknown>) =>
      new Promise<unknown>((resolve, reject) => reads.push({ resolve, reject })),
  )
  return { client: { transport: { invoke } } as unknown as MobileClient, invoke, reads }
}

const cleanups: Array<() => void> = []

function renderHook(first: MobileClient) {
  const seen: InputAccess[] = []
  function Probe({ client }: { client: MobileClient }) {
    seen.push(useInputAccess(client))
    return null
  }
  const root = createRoot(document.createElement('div'))
  const render = (client: MobileClient) => act(() => root.render(<Probe client={client} />))
  let mounted = true
  const unmount = () => {
    if (mounted) act(() => root.unmount())
    mounted = false
  }
  render(first)
  cleanups.push(unmount)
  return { seen, render, unmount, value: () => seen[seen.length - 1] }
}

async function settle(finish: () => void): Promise<void> {
  await act(async () => {
    finish()
    await new Promise((done) => setTimeout(done, 0))
  })
}

const answer = (read: PendingRead, value: unknown) => settle(() => read.resolve(value))

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

function fireNativeChange(): void {
  act(() => {
    window.dispatchEvent(new CustomEvent(INPUT_ACCESS_EVENT))
  })
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  delete (document as { visibilityState?: unknown }).visibilityState
})

describe('useInputAccess', () => {
  it('starts unknown and reads once on mount', async () => {
    const { client, invoke, reads } = manualClient()
    const hook = renderHook(client)
    expect(hook.value()).toEqual(UNKNOWN_INPUT_ACCESS)
    expect(invoke.mock.calls).toEqual([[INPUT_ACCESS_COMMAND, undefined]])
    await answer(reads[0], { screenReader: true, hardwareKeyboard: null })
    expect(hook.value()).toEqual({ screenReader: true, hardwareKeyboard: null })
  })

  it('reads again on the native window event', async () => {
    const { client, reads } = manualClient()
    const hook = renderHook(client)
    await answer(reads[0], { screenReader: false, hardwareKeyboard: false })
    fireNativeChange()
    expect(reads).toHaveLength(2)
    await answer(reads[1], { screenReader: false, hardwareKeyboard: true })
    expect(hook.value()).toEqual({ screenReader: false, hardwareKeyboard: true })
  })

  it('reads again when the app comes back to the front, not when it leaves', () => {
    const { client, reads } = manualClient()
    renderHook(client)
    setVisibility('hidden')
    expect(reads).toHaveLength(1)
    setVisibility('visible')
    expect(reads).toHaveLength(2)
  })

  it('ignores an answer that a newer read overtook', async () => {
    const { client, reads } = manualClient()
    const hook = renderHook(client)
    fireNativeChange()
    await answer(reads[1], { screenReader: true, hardwareKeyboard: true })
    await answer(reads[0], { screenReader: false, hardwareKeyboard: false })
    expect(hook.value()).toEqual({ screenReader: true, hardwareKeyboard: true })
  })

  it('keeps the same object when the values are the same', async () => {
    const { client, reads } = manualClient()
    const hook = renderHook(client)
    await answer(reads[0], { screenReader: false, hardwareKeyboard: true })
    const value = hook.value()
    fireNativeChange()
    await answer(reads[1], { screenReader: false, hardwareKeyboard: true })
    expect(hook.value()).toBe(value)
  })

  it('goes back to unknown when a read fails', async () => {
    const { client, reads } = manualClient()
    const hook = renderHook(client)
    await answer(reads[0], { screenReader: true, hardwareKeyboard: true })
    fireNativeChange()
    await settle(() => reads[1].reject(new Error('gone')))
    expect(hook.value()).toEqual(UNKNOWN_INPUT_ACCESS)
  })

  it('ignores the previous client after the client changes', async () => {
    const first = manualClient()
    const second = manualClient()
    const hook = renderHook(first.client)
    hook.render(second.client)
    await answer(second.reads[0], { screenReader: true, hardwareKeyboard: false })
    await answer(first.reads[0], { screenReader: false, hardwareKeyboard: true })
    expect(hook.value()).toEqual({ screenReader: true, hardwareKeyboard: false })
    fireNativeChange()
    expect(first.reads).toHaveLength(1)
    expect(second.reads).toHaveLength(2)
  })

  it('stops listening and drops late answers on unmount', async () => {
    const { client, reads } = manualClient()
    const hook = renderHook(client)
    const renders = hook.seen.length
    hook.unmount()
    await answer(reads[0], { screenReader: true, hardwareKeyboard: true })
    fireNativeChange()
    setVisibility('visible')
    expect(reads).toHaveLength(1)
    expect(hook.seen).toHaveLength(renders)
  })

  it('renders unknown on the server without reading', () => {
    const { client, invoke } = manualClient()
    function Probe() {
      return <i>{String(useInputAccess(client).screenReader)}</i>
    }
    expect(renderToString(<Probe />)).toBe('<i>null</i>')
    expect(invoke).not.toHaveBeenCalled()
  })
})

// The Kotlin and Swift sides cannot run here; these pin what they share with the web side.
describe('native input access sources', () => {
  const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const PLUGIN = join(APP, 'src-tauri/plugins/tauri-plugin-ieum-mobile')
  const KOTLIN = join(PLUGIN, 'android/src/main/java/com/ieumoffice/mobile/plugin')
  const SWIFT = join(PLUGIN, 'ios/Sources')
  const read = (path: string) => readFileSync(path, 'utf8')

  it.each([
    ['Android', join(KOTLIN, 'InputAccessMonitor.kt')],
    ['iOS', join(SWIFT, 'InputAccessMonitor.swift')],
  ])('%s announces a change with the same window event, without data', (_os, path) => {
    const source = read(path)
    expect(source).toContain(`"window.dispatchEvent(new CustomEvent('${INPUT_ACCESS_EVENT}'));"`)
    // Plugin listeners would need a capability, and nothing here is stored.
    expect(source).not.toMatch(/trigger\(|triggerObject|SharedPreferences|UserDefaults/)
  })

  it.each([
    ['Android', join(KOTLIN, 'IeumFilePlugin.kt'), 'fun inputAccess(invoke: Invoke)'],
    ['iOS', join(SWIFT, 'IeumFilePlugin.swift'), '@objc public func inputAccess(_ invoke: Invoke)'],
  ])('%s exposes the command the Rust side calls', (_os, path, declaration) => {
    expect(read(path)).toContain(declaration)
    expect(read(join(PLUGIN, 'src/lib.rs'))).toContain('"inputAccess"')
  })

  it('App lends its client to the editor screen', () => {
    expect(read(join(APP, 'src/renderer/App.tsx'))).toMatch(/frame=\{\{\s*client,/)
  })

  it('asks for no permission, usage description, or capability', () => {
    const declared = [
      join(PLUGIN, 'android/src/main/AndroidManifest.xml'),
      join(APP, 'native-config/android/intent-filters-fragment.xml'),
      join(APP, 'native-config/android/provider-fragment.xml'),
      join(APP, 'native-config/ios/Info-fragment.plist'),
      join(APP, 'native-config/ios/Entitlements.plist'),
    ].map(read)
    for (const text of declared) {
      expect(text).not.toMatch(/ACCESSIBILITY|BLUETOOTH|QUERY_ALL_PACKAGES/)
      expect(text).not.toMatch(/NSBluetooth|NSInputMonitoring|NSAccessibility|GCSupports/)
    }
    const capability = JSON.parse(read(join(APP, 'src-tauri/capabilities/default.json'))) as {
      permissions: string[]
    }
    expect(capability.permissions).toEqual(['core:default'])
  })
})
