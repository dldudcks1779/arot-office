// Markdown and HTML documents typed in while their file is written: what came after the text of the
// save was taken stays unsaved, whichever way the save was asked for.
import { act, forwardRef, useImperativeHandle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'

const page = vi.hoisted(() => ({
  text: '',
  change: (_text: string) => {},
}))
vi.mock('../src/renderer/editors/MarkdownMobileEditor', () => ({
  MarkdownMobileEditor: forwardRef(function Fake(
    props: { value: string; onChange: (text: string) => void },
    ref,
  ) {
    page.text = props.value
    page.change = props.onChange
    useImperativeHandle(ref, () => ({ getMarkdown: () => page.text }))
    return null
  }),
}))
vi.mock('../src/renderer/editors/html/HtmlSourceView', () => ({
  HtmlSourceView: (props: { onChange: (text: string) => void }) => {
    page.change = props.onChange
    return null
  },
}))

import { MobileApp } from '../src/renderer/App'
import { resetIncomingForTest } from '../src/renderer/home/incoming'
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
const state = () => byId('editor-save-btn')?.getAttribute('data-state') ?? null
const asking = () => byId('unsaved-switch-modal')
const utf8 = (base64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))

const ONE = { md: '# ONE\n', html: '<p>ONE</p>\n' }
const TWO = { md: '# ONE TWO\n', html: '<p>ONE TWO</p>\n' }
type Format = keyof typeof ONE

async function start(format: Format, options: { writable?: boolean } = {}) {
  const device = {
    file: '',
    copies: new Map<string, string>(),
    /** Runs when a file is being written, before the app hears of it. */
    writing: null as (() => void) | null,
    fail: null as object | null,
    incoming: false,
  }
  const session = {
    sessionId: 's',
    docKey: 'key',
    name: `doc.${format}`,
    ext: format,
    format,
    writable: options.writable ?? true,
    ephemeral: false,
    uriHint: 'content://doc',
  }
  const write = (base64: string) => {
    const run = device.writing
    device.writing = null
    if (run) act(run)
    if (device.fail) throw device.fail
    device.file = utf8(base64)
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      const answer = (value: unknown) => value as T
      switch (command) {
        case 'mobile_get_app_prefs':
        case 'mobile_set_app_prefs':
          return answer({ lang: 'en', theme: 'system', hwpDefaultFormat: 'hwpx', aiEnabled: false })
        case 'mobile_get_ai_settings':
          return answer({ selectedProvider: 'auto', modelByProvider: {}, configuredProviders: {} })
        case 'mobile_chatgpt_status':
          return answer({ state: 'hidden' })
        case 'mobile_list_recent_docs':
          return answer([{ id: 'r', docKey: 'key', name: session.name, format, openedAt: 1 }])
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
          return answer([])
        case 'mobile_home_take_incoming':
          return answer(null)
        case 'mobile_consume_pending_open_intent': {
          const arrived = device.incoming
          device.incoming = false
          return answer(
            arrived ? { ...session, sessionId: 'other', name: `other.${format}` } : null,
          )
        }
        case 'mobile_open_recent_doc':
          return answer(session)
        case 'mobile_read_file_bytes':
          return answer({ bytesBase64: btoa(format === 'md' ? '# DISK\n' : '<p>DISK</p>\n') })
        case 'mobile_save_file_bytes':
          write(args.bytesBase64 as string)
          return answer({})
        case 'mobile_save_as_file_bytes':
          write(args.bytesBase64 as string)
          return answer({ ...session, sessionId: 'as', docKey: 'key-as', writable: true })
        case 'mobile_recovery_write':
          device.copies.set(args.docKey as string, utf8(args.bytesBase64 as string))
          return answer({ ok: true })
        case 'mobile_recovery_discard':
          device.copies.delete(args.docKey as string)
          return answer({ ok: true })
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
  await press('home-file-row-open-recent:r')
  await vi.waitFor(() => expect(byId('editor-header')).not.toBeNull(), 10_000)
  await settle()
  if (options.writable !== false) await press('editor-mode-toggle')
  await settle()
  return {
    device,
    type: async (text: string) => {
      await act(async () => {
        page.text = text
        page.change(text)
      })
      await settle()
    },
    /** Typed while the file is written. */
    typeWhileWriting: (text: string) => {
      device.writing = () => {
        page.text = text
        page.change(text)
      }
    },
    saveAs: async () => {
      await press('editor-more-btn')
      const item = [...document.querySelectorAll<HTMLElement>('button')].find((el) =>
        /^save as/i.test(el.textContent?.trim() ?? ''),
      )
      await act(async () => item!.click())
      await settle()
    },
    answer: async (which: 0 | 1) => {
      const button = asking()!.querySelectorAll<HTMLElement>('button')[which]
      await act(async () => button.click())
      await settle()
    },
  }
}
/** HTML documents are changed in their source. */
const toSource = async () => {
  const item = () =>
    [...document.querySelectorAll<HTMLElement>('button')].find((el) =>
      /source/i.test(`${el.textContent} ${el.getAttribute('aria-label')}`),
    )
  if (!item()) await press('editor-more-btn')
  await act(async () => item()?.click())
  await settle()
}

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  page.change = () => {}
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

describe.each(['md', 'html'] as const)('a .%s typed in while it is written', (format) => {
  const open = async (options: { writable?: boolean } = {}) => {
    const app = await start(format, options)
    if (format === 'html') await toSource()
    await app.type(ONE[format])
    expect(state()).toBe('dirty')
    return app
  }

  it('is unsaved after a save, and the next one has it', async () => {
    const app = await open()
    app.typeWhileWriting(TWO[format])
    await press('editor-save-btn')
    expect(app.device.file).toBe(ONE[format])
    expect(state()).toBe('dirty')
    await press('editor-save-btn')
    expect(app.device.file).toBe(TWO[format])
    expect(state()).toBe('saved')
  })

  it('is unsaved after Save As, and the next save has it', async () => {
    const app = await open()
    app.typeWhileWriting(TWO[format])
    await app.saveAs()
    expect(app.device.file).toBe(ONE[format])
    expect(state()).toBe('dirty')
    await press('editor-save-btn')
    expect(app.device.file).toBe(TWO[format])
    expect(state()).toBe('saved')
  })

  it('is unsaved after Done', async () => {
    const app = await open()
    app.typeWhileWriting(TWO[format])
    await press('editor-mode-toggle')
    expect(app.device.file).toBe(ONE[format])
    expect(state()).toBe('dirty')
    await press('editor-back-btn')
    expect(asking()).not.toBeNull()
    await app.answer(0)
    expect(app.device.file).toBe(TWO[format])
    expect(byId('editor-header')).toBeNull()
  })

  it.each(['back', 'another document'])(
    'is not left with the save on the way out (%s)',
    async (how) => {
      const app = await open()
      if (how === 'back') await press('editor-back-btn')
      else {
        app.device.incoming = true
        act(() => void window.dispatchEvent(new Event('ieum:incoming-document')))
        await settle()
      }
      expect(asking()).not.toBeNull()
      app.typeWhileWriting(TWO[format])
      await app.answer(0)
      expect(app.device.file).toBe(ONE[format])
      expect(byId('editor-header')!.textContent).toContain(`doc.${format}`)
      expect(state()).toBe('dirty')
    },
  )

  it.each([
    ['fails', new Error('no room')],
    ['is cancelled', { code: 'USER_CANCELLED', messageKey: 'x' }],
  ] as const)('is unsaved when the save %s', async (_how, error) => {
    const app = await open()
    app.device.fail = error
    app.typeWhileWriting(TWO[format])
    await app.saveAs()
    expect(state()).toBe('dirty')
    app.device.fail = null
    await press('editor-save-btn')
    expect(app.device.file).toBe(TWO[format])
    expect(state()).toBe('saved')
  })

  it('is saved when it was typed back to what was written', async () => {
    const app = await open()
    app.typeWhileWriting(ONE[format])
    await press('editor-save-btn')
    expect(state()).toBe('saved')
  })

  it('gets a recovery copy of what came late', async () => {
    const app = await open()
    app.typeWhileWriting(TWO[format])
    await press('editor-save-btn')
    expect(app.device.copies.size).toBe(0)
    await act(() => new Promise((r) => setTimeout(r, 2300)))
    expect(app.device.copies.get('key')).toBe(TWO[format])
  })

  it('is saved when nothing was typed meanwhile', async () => {
    const app = await open()
    await press('editor-save-btn')
    expect(app.device.file).toBe(ONE[format])
    expect(state()).toBe('saved')
    await app.saveAs()
    expect(state()).toBe('saved')
  })
})
