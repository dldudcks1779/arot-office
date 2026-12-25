/** @vitest-environment jsdom */
// generate_image follows the connection: the check of the subscription programs ends
// after the panel opened, and the window keeps its focus all along. The model is a
// fake transport and the main process a stub; no provider is ever reached.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { AgentStreamCallbacks, AgentStreamRequest } from '@genoffice/agent-core'
import { defaultAiSettings, type AiSubscriptionState } from '@genoffice/ai-provider'
import type { SubscriptionStatusMap } from '@genoffice/ai-provider/browser'
import { AiPanel } from '../src/renderer/ai/AiPanel'
import type { AgentBridge } from '../src/renderer/ai/agent-bridge'
import { fakeProjectFolder } from './fake-project-folder'

const model = vi.hoisted(() => ({ tools: [] as string[][] }))

vi.mock('../src/renderer/ai/transport', () => ({
  createElectronTransport: () => ({
    stream: (request: AgentStreamRequest, callbacks: AgentStreamCallbacks) => {
      model.tools.push(request.tools.map((tool) => tool.name))
      setTimeout(() => {
        callbacks.onDelta('Done.')
        callbacks.onDone()
      }, 0)
      return { cancel: () => undefined }
    },
  }),
}))

const statusMap = (state: AiSubscriptionState): SubscriptionStatusMap => ({
  'claude-code': { provider: 'claude-code', state, meteredAccepted: false },
  codex: { provider: 'codex', state, meteredAccepted: false },
})

/** an editor that is not there: every call fails, the panel swallows it */
const NO_EDITOR = new Proxy({} as AgentBridge, {
  get: () => () => Promise.reject(new Error('no editor in this test')),
})

let container: HTMLElement
let root: Root
let statuses: SubscriptionStatusMap
let listeners: Set<(statuses: SubscriptionStatusMap) => void>

async function settle(turns = 20): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Element.prototype.scrollTo = () => undefined
  model.tools.length = 0
  statuses = statusMap('checking')
  listeners = new Set()
  Object.assign(window, {
    hwpApi: {
      getAiSettings: async () => ({ ...defaultAiSettings(), subscriptionNoticeSeen: true }),
      setAiSettings: async () => undefined,
      onAiSettingsChanged: () => () => undefined,
      setAiPanelPrefs: async () => ({}),
      aiToolCapabilities: async () => {
        const available = statuses.codex?.state === 'ready'
        return { imageGeneration: { available }, imageAnalysis: { available } }
      },
      aiSubscription: {
        statuses: async () => statuses,
        recheck: async () => statuses,
        onChanged: (listener: (next: SubscriptionStatusMap) => void) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      },
    },
    projectApi: {
      resolveChat: async () => ({ projectId: 'doc-store', chatId: 'doc-chat' }),
      loadChat: async () => [],
      appendChat: async () => undefined,
      rebindChat: async () => null,
    },
    projectFolderApi: fakeProjectFolder(null).api,
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      createElement(AiPanel, { bridge: NO_EDITOR, filePath: null, onCollapse: () => undefined }),
    )
  })
  await settle()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  for (const key of ['hwpApi', 'projectApi', 'projectFolderApi']) {
    delete (window as unknown as Record<string, unknown>)[key]
  }
  vi.unstubAllGlobals()
})

async function connect(): Promise<void> {
  statuses = statusMap('ready')
  await act(async () => listeners.forEach((listener) => listener(statuses)))
  await settle()
}

async function sendMessage(text: string): Promise<void> {
  const input = container.querySelector<HTMLTextAreaElement>('.ai-input-box textarea')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    setter?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => container.querySelector<HTMLButtonElement>('.ai-send-btn')!.click())
  await settle()
}

describe('hwp AI panel: generate_image follows the connection', () => {
  it('is offered when the check ends after the panel opened, with no focus change', async () => {
    await connect()
    await sendMessage('draw a cat')
    expect(model.tools[0]).toContain('generate_image')
    expect(model.tools[0]).toContain('analyze_picture')
  })

  it('is offered to a request that was held for the check', async () => {
    await sendMessage('draw a cat')
    expect(model.tools).toHaveLength(0)
    await connect()
    expect(model.tools).toHaveLength(1)
    expect(model.tools[0]).toContain('generate_image')
  })
})
