// The settings screen opened over an editor, in the whole app: nothing typed is lost, whatever is
// written meanwhile has it, and the editor does not get in the way of the settings.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'

const studio = vi.hoisted(() => ({ text: '', dirty: false, started: 0 }))
const flow = vi.hoisted(() => ({ text: '', opened: 0, change: () => {} }))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    studio.started += 1
    const frame = document.createElement('iframe')
    container.appendChild(frame)
    const bytes = async () => new TextEncoder().encode(studio.text)
    return {
      element: frame,
      chrome: { set: async () => {} },
      commands: {
        execute: async () => {},
        context: async () => ({ passwordProtected: false, isDirty: studio.dirty }),
      },
      plugins: { load: async () => {}, invoke: async () => null },
      loadFile: async (data: Uint8Array) => {
        studio.text = new TextDecoder().decode(data)
        studio.dirty = false
      },
      exportHwp: bytes,
      exportHwpx: bytes,
      exportHwpVerify: async () => ({ pageCountBefore: 1, pageCountAfter: 1, recovered: true }),
      notifySaved: async () => {
        const wasDirty = studio.dirty
        studio.dirty = false
        return { ok: true, wasDirty }
      },
      destroy: () => frame.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async (data: Uint8Array) => {
    flow.opened += 1
    flow.text = new TextDecoder().decode(data)
    const out = () => new TextEncoder().encode(flow.text)
    return { free: () => {}, exportHwp: out, exportHwpx: out }
  },
  releaseRhwpEngine: () => {},
}))
vi.mock('../src/renderer/editors/hwpFlow', async (original) => ({
  ...(await original<typeof import('../src/renderer/editors/hwpFlow')>()),
  buildFlowHtml: () => '<div class="flow-p">text</div>',
}))
vi.mock('../src/renderer/editors/flowEditing', () => ({
  createFlowEditor: ({ onChange }: { onChange: () => void }) => {
    flow.change = onChange
    return { setEditable: () => {}, dispose: () => {} }
  },
}))

import { MobileApp } from '../src/renderer/App'
import { resetIncomingForTest } from '../src/renderer/home/incoming'
import { rememberLayout } from '../src/renderer/shell/layoutMemory'
import { pressNewDocument } from './helpers/homeEntry'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let div: HTMLElement
const settle = () =>
  act(async () => {
    for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 0))
  })
const byId = (id: string) => div.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const press = async (id: string) => {
  expect(byId(id), id).not.toBeNull()
  await act(async () => byId(id)!.click())
  await settle()
}
const systemBack = async () => {
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  await settle()
}
const inSettings = () => byId('mobile-settings-screen') !== null
const shell = () => div.querySelector<HTMLElement>('.mobile-shell')
const mode = () => shell()?.getAttribute('data-mode') ?? null
/** Kept, but it can be neither seen, read out nor reached. */
const covered = () => {
  const layer = shell()?.closest<HTMLElement>('[data-covered="true"]')
  return Boolean(layer?.hasAttribute('inert') && layer.getAttribute('aria-hidden') === 'true')
}
const type = (text: string) => {
  studio.text = text
  studio.dirty = true
}

interface Options {
  format?: 'hwp' | 'hwpx'
  untitled?: boolean
  flow?: boolean
  ai?: boolean
}

async function start({ format = 'hwpx', untitled, flow: inFlow, ai }: Options = {}) {
  if (inFlow) rememberLayout(window.localStorage, 'key-session', 'flow')
  const device = {
    files: { session: 'DISK', other: 'OTHER' } as Record<string, string>,
    recovery: {} as Record<string, string>,
    incoming: null as unknown,
  }
  let prefs: Record<string, unknown> = {
    lang: 'en',
    theme: 'system',
    hwpDefaultFormat: format,
    aiEnabled: ai === true,
  }
  const session = (id: string, over = {}) => ({
    sessionId: id,
    docKey: `key-${id}`,
    name: `${id}.${format}`,
    ext: format,
    format,
    writable: true,
    ephemeral: false,
    uriHint: `content://${id}`,
    ...over,
  })
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      const answer = (value: unknown) => value as T
      const id = String(args.sessionId)
      const bytes = () => atob(args.bytesBase64 as string)
      switch (command) {
        case 'mobile_get_app_prefs':
          return answer(prefs)
        case 'mobile_set_app_prefs':
          prefs = { ...prefs, ...((args.patch as object | undefined) ?? args) }
          return answer(prefs)
        case 'mobile_get_ai_settings':
          return answer({ selectedProvider: 'auto', modelByProvider: {}, configuredProviders: {} })
        case 'mobile_chatgpt_status':
          return answer({ state: 'hidden' })
        case 'mobile_list_recent_docs':
          return answer([
            {
              id: 'r',
              docKey: 'key-session',
              name: `session.${format}`,
              format,
              openedAt: 1,
            },
          ])
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
        case 'mobile_hwp_new_tabs':
          return answer([])
        case 'mobile_home_take_incoming':
          return answer(null)
        case 'mobile_consume_pending_open_intent': {
          const incoming = device.incoming
          device.incoming = null
          return answer(incoming)
        }
        case 'mobile_open_recent_doc':
          return answer(session('session'))
        case 'mobile_create_untitled_session':
          return answer(session('session', { writable: false, uriHint: undefined }))
        case 'mobile_read_file_bytes':
          return answer({ bytesBase64: btoa(device.files[id]) })
        case 'mobile_recovery_write':
          device.recovery[String(args.docKey)] = bytes()
          return answer({ ok: true })
        case 'mobile_save_as_file_bytes':
          device.files.session = bytes()
          return answer(session('session'))
        case 'mobile_save_file_bytes':
          device.files[id] = bytes()
          return answer({})
        default:
          return answer({ ok: true })
      }
    },
    async listen() {
      return () => {}
    },
  }
  await act(async () => root.render(<MobileApp client={createMobileClient(transport)} />))
  await settle()
  if (untitled) {
    await pressNewDocument(document, 'hwp', async (el) => {
      expect(el).not.toBeNull()
      await act(async () => (el as HTMLElement).click())
      await settle()
    })
  } else {
    await press('home-file-row-open-recent:r')
    await press('editor-mode-toggle')
  }
  if (inFlow) {
    act(() => void div.querySelector('iframe')!.dispatchEvent(new Event('load')))
    await settle()
  }
  expect(mode()).toBe('edit')
  return {
    device,
    receive: async () => {
      device.incoming = session('other')
      act(() => void window.dispatchEvent(new Event('ieum:incoming-document')))
      await settle()
    },
  }
}

const openBackups = async () => {
  await press('editor-more-btn')
  await press('editor-backups-btn')
  expect(inSettings()).toBe(true)
}
const leaveSettings = async () => {
  const back = byId('mobile-settings-screen')!
    .closest('.mobile-page')!
    .querySelector<HTMLElement>('header button')
  await act(async () => back!.click())
  await settle()
  expect(inSettings()).toBe(false)
}
const chooseKorean = async () => {
  const select = byId('settings-lang-select') as HTMLSelectElement
  await act(async () => {
    select.value = 'ko'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
}
/** The app goes to the background. */
const background = async () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  try {
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
  } finally {
    delete (document as unknown as Record<string, unknown>).visibilityState
  }
}
const answerSave = async () => {
  const button = byId('unsaved-switch-modal')!.querySelector<HTMLElement>('button')
  await act(async () => button!.click())
  await settle()
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('BLANK'))
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  studio.started = 0
  studio.dirty = false
  flow.opened = 0
  div = document.createElement('div')
  document.body.appendChild(div)
  root = createRoot(div)
})
afterEach(async () => {
  await act(async () => root.unmount())
  div.remove()
  resetIncomingForTest()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

const documents: Array<[string, Options]> = [
  ['hwpx', {}],
  ['hwp', { format: 'hwp' }],
  ['a new document', { untitled: true }],
]

describe('settings over the page editor', () => {
  it.each(documents)('keeps what was typed (%s)', async (_name, options) => {
    const { device } = await start(options)
    type('TYPED')
    await openBackups()
    await background()
    expect(device.recovery['key-session']).toBe('TYPED')
    await leaveSettings()
    expect(mode()).toBe('edit')
    expect(studio.text).toBe('TYPED')
    expect(studio.started).toBe(1)
    await press('editor-mode-toggle')
    expect(device.files.session).toBe('TYPED')
    expect(mode()).toBe('view')
  })

  it.each(documents)('saves it for a document that arrives (%s)', async (_name, options) => {
    const app = await start(options)
    type('TYPED')
    await openBackups()
    await app.receive()
    await answerSave()
    expect(app.device.files.session).toBe('TYPED')
    expect(inSettings()).toBe(false)
    expect(byId('editor-header')!.textContent).toContain('other.')
  })

  it('keeps it when the language is changed', async () => {
    const { device } = await start()
    type('TYPED')
    await openBackups()
    await chooseKorean()
    await leaveSettings()
    expect(studio.started).toBe(1)
    await press('editor-mode-toggle')
    expect(device.files.session).toBe('TYPED')
  })

  it('keeps it when the device is turned meanwhile', async () => {
    const { device } = await start()
    type('TYPED')
    await openBackups()
    for (const width of [1024, 390]) {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
      act(() => {
        window.dispatchEvent(new Event('resize'))
        window.dispatchEvent(new Event('orientationchange'))
      })
      await settle()
    }
    await leaveSettings()
    expect(studio.started).toBe(1)
    await press('editor-mode-toggle')
    expect(device.files.session).toBe('TYPED')
  })

  it('keeps it when the settings are opened from the AI panel', async () => {
    const { device } = await start({ ai: true })
    type('TYPED')
    await press('phone-ai-open-btn')
    await act(async () => byId('ai-connect-settings')!.click())
    await settle()
    expect(inSettings()).toBe(true)
    await background()
    expect(device.recovery['key-session']).toBe('TYPED')
    await leaveSettings()
    expect(byId('editor-ai-sheet')).toBeNull()
    await press('editor-mode-toggle')
    expect(device.files.session).toBe('TYPED')
  })
})

describe('settings over the flow view', () => {
  it('keeps what was typed', async () => {
    const { device } = await start({ flow: true })
    flow.text = 'FLOW'
    act(() => flow.change())
    await openBackups()
    await background()
    expect(device.recovery['key-session']).toBe('FLOW')
    await leaveSettings()
    flow.text = 'FLOW MORE'
    act(() => flow.change())
    await press('editor-mode-toggle')
    expect(device.files.session).toBe('FLOW MORE')
  })

  it('does not build the text anew when the language is changed', async () => {
    await start({ flow: true })
    const frame = div.querySelector('iframe')!
    const before = frame.getAttribute('srcdoc')
    await openBackups()
    await chooseKorean()
    await leaveSettings()
    expect(frame.isConnected).toBe(true)
    expect(frame.getAttribute('srcdoc')).toBe(before)
  })
})

describe('the editor under the settings', () => {
  it('cannot be seen or reached, and comes back as it was', async () => {
    await start()
    expect(shell()!.closest('[data-covered="true"]')).toBeNull()
    const field = document.createElement('textarea')
    shell()!.appendChild(field)
    await press('editor-more-btn')
    field.focus()
    expect(document.activeElement).toBe(field)
    await press('editor-backups-btn')
    expect(covered()).toBe(true)
    expect(shell()!.contains(document.activeElement)).toBe(false)
    await leaveSettings()
    expect(covered()).toBe(false)
    expect(shell()!.closest('[inert],[aria-hidden]')).toBeNull()
  })

  it('leaves Back to the settings', async () => {
    await start()
    await openBackups()
    await systemBack()
    expect(inSettings()).toBe(false)
    expect(mode()).toBe('edit')
    await systemBack()
    expect(mode()).toBe('view')
  })

  it('is closed with its document', async () => {
    await start()
    await openBackups()
    await leaveSettings()
    await press('editor-back-btn')
    expect(shell()).toBeNull()
    expect(studio.started).toBe(1)
  })
})
