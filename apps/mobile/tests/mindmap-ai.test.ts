import '../../mindmap/tests/setup'
import { describe, expect, it, vi } from 'vitest'
import { createXmindDocument, openXmind, sheetToOutline } from '@genoffice/xmind-engine'
import type { AgentSkill, AgentToolCall } from '@genoffice/agent-core'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'
import { DocumentSession } from '../../mindmap/src/renderer/document/session'
import { MindmapDocumentController } from '../src/renderer/editors/mindmap/document'
import { mindmapEditorKind } from '../src/renderer/editors/mindmap/kind'
import type { EditorAiContext, EditorHost } from '../src/renderer/editors/editorKind'
import { translateMobile } from '../src/renderer/i18n'
// Loaded up front so the lazy import inside createAiRun does not pay the transform cost in a test.
import '../src/renderer/ai/readOnlyDocSkill'
import '../src/renderer/editors/mindmap/mindmapAiReader'

// Read-only AI over a mind map: what it reads (outline of the live session) and
// that it has no tool that changes the map. No provider is called.

async function makeBytes(): Promise<Uint8Array> {
  const doc = await createXmindDocument({ sheetTitle: 'Roadmap', rootTitle: 'Central' })
  doc.sheets[0]!.rootTopic.children = {
    attached: [
      {
        id: 'topic-a',
        title: 'Alpha',
        labels: ['urgent'],
        notes: { plain: { content: 'Alpha note line' } },
      },
      { id: 'topic-b', title: 'Beta' },
    ],
  }
  doc.markChanged()
  return doc.save()
}

function makeHost(): EditorHost {
  const transport: MobileTransport = {
    async invoke<T>(): Promise<T> {
      return { ok: true } as T
    },
    async listen() {
      return () => {}
    },
  }
  return {
    client: createMobileClient(transport),
    markDirty: vi.fn(),
    updateSession: vi.fn(),
    setNotice: vi.fn(),
    showToast: vi.fn(),
    contentChanged: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSession: vi.fn(async () => {}),
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
}

const aiCtx: EditorAiContext = {
  getMode: () => 'view',
  getCapabilities: () => ({
    writable: true,
    encrypted: false,
    distribution: false,
    isUntitled: false,
  }),
  switchToEdit: vi.fn(),
  setUndo: vi.fn(),
  getLang: () => 'en',
}

async function setup() {
  const bytes = await makeBytes()
  const opened = await openXmind(bytes)
  if (opened.status !== 'ok') throw new Error('open failed')
  const session = new DocumentSession(opened.document, bytes)
  const second = session.addSheet({ title: 'Budget', rootTitle: 'Money' })
  const controller = new MindmapDocumentController(makeHost(), {
    session,
    notices: { preserved: 0, unknownTheme: false },
    mobileSession: {
      sessionId: 's1',
      docKey: 'k1',
      name: 'plan.xmind',
      ext: 'xmind',
      format: 'xmind',
      writable: true,
      ephemeral: false,
      uriHint: 'content://plan.xmind',
    },
    recovered: false,
  })
  const editorDoc = controller.toEditorDocument((() => null) as never)
  return { session, controller, editorDoc, secondKey: second.key }
}

let callId = 0
async function run(skill: AgentSkill, name: string, input: Record<string, unknown> = {}) {
  const call: AgentToolCall = { id: `c${++callId}`, name, input }
  return await skill.executeTool(call)
}

async function contextText(skill: AgentSkill): Promise<string> {
  const built = await skill.buildContext?.()
  return JSON.stringify(built ?? '')
}

describe('mind map read-only AI', { timeout: 30_000 }, () => {
  it('declares read-only AI on the kind and the document', async () => {
    expect(mindmapEditorKind.hasAi).toBe(true)
    expect(mindmapEditorKind.aiEditing).toBe('readOnly')
    const { editorDoc, controller } = await setup()
    expect(editorDoc.aiAvailable).toBe(true)
    expect(typeof editorDoc.createAiRun).toBe('function')
    controller.dispose()
  })

  it('offers no tool that edits the map or makes pictures', async () => {
    const { editorDoc, controller } = await setup()
    const { skill } = await editorDoc.createAiRun!(aiCtx)
    const names = skill.tools.map((tool) => tool.name)
    expect(names).toContain('list_units')
    expect(names).toContain('read_unit')
    for (const name of names) {
      expect(name).not.toMatch(/edit|apply|write|insert|delete|replace|generate_image|image/i)
    }
    expect(
      names.every((n) => ['list_units', 'read_unit', 'web_search', 'read_url'].includes(n)),
    ).toBe(true)
    controller.dispose()
  })

  it('sends the current sheet outline with labels and notes, including unsaved edits', async () => {
    const { session, editorDoc, controller } = await setup()
    const firstKey = session.tabs()[0]!.key
    const view = session.view(firstKey)
    view.root.children[1]!.title = 'Beta edited'
    expect(session.apply(firstKey, view, { step: true }).ok).toBe(true)
    expect(session.dirty).toBe(true)

    const { skill } = await editorDoc.createAiRun!(aiCtx)
    const context = await contextText(skill)
    expect(context).toContain('# Roadmap')
    expect(context).toContain('- Central')
    expect(context).toContain('  - Alpha [urgent]')
    expect(context).toContain('    > Alpha note line')
    expect(context).toContain('Beta edited')
    expect(context).not.toContain('Money')
    controller.dispose()
  })

  it('follows the sheet on screen and reads other sheets by unit', async () => {
    const { session, editorDoc, controller, secondKey } = await setup()
    const { skill } = await editorDoc.createAiRun!(aiCtx)

    const listed = await run(skill, 'list_units')
    expect(listed.output).toContain('1. Roadmap')
    expect(listed.output).toContain('2. Budget')

    const second = await run(skill, 'read_unit', { index: 2 })
    expect(second.output).toContain(sheetToOutline(session.sheet(secondKey)).trimEnd())
    expect(second.output).toContain('- Money')
    expect(second.mutated).toBeFalsy()

    controller.setActiveSheet(secondKey)
    const context = await contextText(skill)
    expect(context).toContain('# Budget')
    expect(context).not.toContain('Alpha')
    controller.dispose()
  })
})
