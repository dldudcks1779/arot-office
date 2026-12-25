import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMobileClient,
  type MobileAppPrefs,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { EditorHost, EditorKind } from '../src/renderer/editors/editorKind'
import { MobileApp } from '../src/renderer/App'
import { pressNewDocument } from './helpers/homeEntry'

// The recovery card of a document that was saved, or undone back to its file, goes away. The copy
// of a document that is in no file stays: that one matters more.

const doc = vi.hoisted(() => ({
  host: null as EditorHost | null,
  saves: true,
  lost: false,
}))

vi.mock('../src/renderer/editors/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/editors/registry')>()
  const wrap = (kind: EditorKind): EditorKind => ({
    ...kind,
    async open(request) {
      const opened = await kind.open(request)
      return {
        ...opened,
        start(host) {
          doc.host = host
          return {
            ...opened.start(host),
            lost: () => doc.lost,
            writeRecovery: async () => {},
            save: async () => {
              if (doc.saves) host.markDirty(false)
              return doc.saves
            },
          }
        },
      }
    },
  })
  return {
    ...actual,
    findEditorKind: (format: Parameters<typeof actual.findEditorKind>[0]) => {
      const kind = actual.findEditorKind(format)
      return kind ? wrap(kind) : null
    },
  }
})

const CRASHED = 'crashed-key'
let copies: Set<string>
const mounts: Array<{ div: HTMLElement; root: Root }> = []
const settle = () => new Promise((r) => setTimeout(r, 30))

function makeClient() {
  let prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: true,
  }
  let untitled = 0
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      switch (command) {
        case 'mobile_get_app_prefs':
          return prefs as T
        case 'mobile_set_app_prefs':
          prefs = { ...prefs, ...(args as Partial<MobileAppPrefs>) }
          return prefs as T
        case 'mobile_get_ai_settings':
        case 'mobile_set_ai_settings':
          return {
            selectedProvider: 'auto',
            modelByProvider: {},
            configuredProviders: {},
            chatgptVisible: false,
            subscriptionNoticeVersion: 0,
          } as T
        case 'mobile_chatgpt_status':
          return { state: 'hidden' } as T
        case 'mobile_list_recent_docs':
        case 'mobile_hwp_backup_list':
          return [] as T
        case 'mobile_recovery_list':
          return [...copies].map((docKey) => ({
            docKey,
            format: 'md',
            title: 'note.md',
            updatedAt: 1,
            sizeBytes: 4,
          })) as T
        case 'mobile_recovery_read':
          return Buffer.from('text').toString('base64') as T
        case 'mobile_recovery_discard':
          copies.delete(String(args?.docKey))
          return { ok: true } as T
        case 'mobile_consume_pending_open_intent':
          return null as T
        case 'mobile_create_untitled_session':
          untitled += 1
          return {
            sessionId: `untitled-${untitled}`,
            docKey: `new-key-${untitled}`,
            name: 'Untitled.md',
            ext: 'md',
            format: 'md',
            writable: false,
            ephemeral: false,
          } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  return createMobileClient(transport)
}

async function renderApp(): Promise<HTMLElement> {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  await act(async () => {
    root.render(<MobileApp client={makeClient()} />)
    await settle()
  })
  return div
}

async function click(el: Element | null | undefined) {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
    await settle()
  })
}

const card = (div: HTMLElement) => div.querySelector('[data-testid="home-recovery-banner"]')
const restore = (div: HTMLElement) => click(card(div)?.querySelector('button'))
const back = (div: HTMLElement) => click(div.querySelector('[data-testid="editor-back-btn"]'))
const answer = (div: HTMLElement, index: number) =>
  click(div.querySelectorAll('[data-testid="unsaved-switch-modal"] button')[index])
const mark = (dirty: boolean) =>
  act(async () => {
    doc.host?.markDirty(dirty)
    await settle()
  })

beforeEach(() => {
  copies = new Set([CRASHED])
  Object.assign(doc, { host: null, saves: true, lost: false })
})

afterEach(async () => {
  await act(async () => {
    for (const { div, root } of mounts.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
})

describe('the recovery card', () => {
  it('goes away once the restored document is in a file', async () => {
    const div = await renderApp()
    await restore(div)
    expect(copies.has(CRASHED)).toBe(true)
    await back(div)
    await answer(div, 0)
    expect(copies.size).toBe(0)
    expect(div.querySelector('[data-testid="mobile-home-screen"]')).not.toBeNull()
    expect(card(div)).toBeNull()
  })

  it('stays when the save fails, and when the restored document is left without saving', async () => {
    doc.saves = false
    const div = await renderApp()
    await restore(div)
    await back(div)
    await answer(div, 0)
    expect(copies.has(CRASHED)).toBe(true)
    await back(div)
    await answer(div, 1)
    expect(card(div)).not.toBeNull()
    expect(copies.has(CRASHED)).toBe(true)
  })

  it('stays when a restored document only undoes its changes', async () => {
    const div = await renderApp()
    await restore(div)
    await mark(false)
    expect(copies.has(CRASHED)).toBe(true)
  })

  it('does not follow the save of another document opened later', async () => {
    const div = await renderApp()
    await restore(div)
    await back(div)
    await answer(div, 1)
    await pressNewDocument(div, 'md', click)
    await mark(true)
    await back(div)
    await answer(div, 0)
    expect(copies.has(CRASHED)).toBe(true)
  })

  it('goes away when the changes are undone, but not for a document that was lost', async () => {
    const div = await renderApp()
    await pressNewDocument(div, 'md', click)
    await mark(true)
    copies.add('new-key-1')
    await mark(false)
    expect([...copies]).toEqual([CRASHED])

    await mark(true)
    copies.add('new-key-1')
    doc.lost = true
    await mark(false)
    expect(copies.has('new-key-1')).toBe(true)
  })
})
