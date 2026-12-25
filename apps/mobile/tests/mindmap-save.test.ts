import '../../mindmap/tests/setup'
import { describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { createXmindDocument, openXmind } from '@genoffice/xmind-engine'
import {
  createMobileClient,
  isMobileCommandError,
  MobileCommandError,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { DocumentSession as PcDocumentSession } from '../../mindmap/src/renderer/document/session'
import { MapController } from '../../mindmap/src/renderer/map/controller'
import { MindmapDocumentController } from '../src/renderer/editors/mindmap/document'
import { mindmapEditorKind } from '../src/renderer/editors/mindmap/kind'
import { base64ToBytes, bytesToBase64 } from '../src/renderer/editors/mindmap/bytes'
import { buildMapStrings } from '../src/renderer/editors/mindmap/strings'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { translateMobile } from '../src/renderer/i18n'

async function makeRichXmindBytes(): Promise<Uint8Array> {
  const doc = await createXmindDocument({ sheetTitle: 'Sheet 1', rootTitle: 'Central' })
  const root = doc.sheets[0]!.rootTopic
  root.children = {
    attached: [
      { id: 'topic-a', title: 'Alpha' },
      { id: 'topic-b', title: 'Beta', customUnknownProp: 'preserve-me' },
    ],
    detached: [{ id: 'float-1', title: 'Floating Note' }],
    callout: [{ id: 'callout-1', title: 'Callout' }],
  }
  doc.markChanged()
  return doc.save()
}

function makeSession(overrides: Partial<MobileDocSession> = {}): MobileDocSession {
  return {
    sessionId: 'sess-1',
    docKey: 'doc-xmind-1',
    name: 'plan.xmind',
    ext: 'xmind',
    format: 'xmind',
    writable: true,
    ephemeral: false,
    uriHint: 'content://docs/plan.xmind',
    ...overrides,
  }
}

function makeMockClient(
  initialBytes: Uint8Array,
  options: {
    saveGate?: () => Promise<void>
    saveError?: Error
    saveAsError?: Error
    shareError?: Error
  } = {},
) {
  let savedBytes: Uint8Array | null = null
  let savedAsBytes: Uint8Array | null = null
  const recoveryWrites: Uint8Array[] = []
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      switch (command) {
        case 'mobile_read_file_bytes':
          return { bytesBase64: bytesToBase64(initialBytes) } as T
        case 'mobile_save_file_bytes':
          if (options.saveGate) await options.saveGate()
          if (options.saveError) throw options.saveError
          savedBytes = base64ToBytes(String(args?.bytesBase64 ?? ''))
          return { ok: true } as T
        case 'mobile_save_as_file_bytes':
          if (options.saveAsError) throw options.saveAsError
          savedAsBytes = base64ToBytes(String(args?.bytesBase64 ?? ''))
          return makeSession({
            sessionId: 'sess-2',
            name: String(args?.suggestedName ?? 'plan.xmind'),
            writable: true,
          }) as T
        case 'mobile_share_file':
          if (options.shareError) throw options.shareError
          return { ok: true } as T
        case 'mobile_recovery_write':
          recoveryWrites.push(base64ToBytes(String(args?.bytesBase64 ?? '')))
          return { ok: true } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  return {
    client: createMobileClient(transport),
    getSavedBytes: () => savedBytes,
    getSavedAsBytes: () => savedAsBytes,
    recoveryWrites,
  }
}

function makeHost(client: ReturnType<typeof createMobileClient>): EditorHost & {
  dirtyCalls: boolean[]
  contentChangedCount: number
} {
  const dirtyCalls: boolean[] = []
  let contentChangedCount = 0
  return {
    client,
    dirtyCalls,
    get contentChangedCount() {
      return contentChangedCount
    },
    markDirty: (d) => dirtyCalls.push(d),
    updateSession: vi.fn(),
    setNotice: vi.fn(),
    showToast: vi.fn(),
    contentChanged: () => {
      contentChangedCount += 1
    },
    refreshHome: vi.fn(async () => {}),
    openSession: vi.fn(async () => {}),
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
}

describe('V1 mindmap open, byte-identical save, recovery, and open-refusal contracts', () => {
  it('registers mindmap editor kind with read-only AI and .xmind format', () => {
    expect(mindmapEditorKind.id).toBe('mindmap')
    expect(mindmapEditorKind.formats).toEqual(['xmind'])
    expect(mindmapEditorKind.openExtensions).toEqual(['xmind'])
    expect(mindmapEditorKind.createFormats).toEqual(['xmind'])
    expect(mindmapEditorKind.editable).toBe(true)
    expect(mindmapEditorKind.hasAi).toBe(true)
    expect(mindmapEditorKind.aiEditing).toBe('readOnly')
    expect(mindmapEditorKind.recoveryFormat('xmind')).toBe('xmind')
  })

  it('saves untouched .xmind files with exact original bytes (byte-for-byte identical)', async () => {
    const original = await makeRichXmindBytes()
    const { client, getSavedBytes } = makeMockClient(original)
    const session = makeSession()
    const opened = await mindmapEditorKind.open({
      session,
      client,
      isUntitled: false,
      lang: 'ko',
    })
    const host = makeHost(client)
    const doc = opened.start(host)

    await doc.save!(
      {
        session,
        dirty: false,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      },
      false,
    )
    const saved = getSavedBytes()
    expect(saved).not.toBeNull()
    expect(Buffer.compare(Buffer.from(saved!), Buffer.from(original))).toBe(0)
    doc.dispose?.()
  })

  it('produces identical saved bytes to PC DocumentSession after edits and preserves unknown/hidden elements', async () => {
    const original = await makeRichXmindBytes()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T00:00:00Z'))
    try {
      const mobileOpen = await openXmind(original)
      const pcOpen = await openXmind(original)
      expect(mobileOpen.status).toBe('ok')
      expect(pcOpen.status).toBe('ok')
      if (mobileOpen.status !== 'ok' || pcOpen.status !== 'ok') return

      const { client, getSavedBytes } = makeMockClient(original)
      const session = makeSession()
      const host = makeHost(client)
      const mobileSession = new PcDocumentSession(mobileOpen.document, original)
      const mobileDoc = new MindmapDocumentController(host, {
        session: mobileSession,
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })

      const pcSession = new PcDocumentSession(pcOpen.document, original)

      // Apply the exact same edits on both mobile and PC sessions.
      const applySameEdits = (target: PcDocumentSession) => {
        const key = target.tabs()[0]!.key
        target.renameSheet(key, 'Edited Roadmap')
        const view = target.view(key)
        view.root.children[0]!.title = 'Alpha Updated'
        view.root.children[0]!.note = 'Shared note text'
        view.root.children[0]!.labels = ['priority', 'v2']
        const applied = target.apply(key, view, { step: true })
        expect(applied.ok).toBe(true)
      }

      applySameEdits(mobileSession)
      applySameEdits(pcSession)

      const pcBytes = await pcSession.produceBytes()
      const ok = await mobileDoc.save(
        {
          session,
          dirty: true,
          isUntitled: false,
          encrypted: false,
          distribution: false,
          trackingDropped: false,
        },
        false,
      )
      expect(ok).toBe(true)
      const saved = getSavedBytes()!
      expect(saved).not.toBeNull()
      // Must differ from the untouched original bytes, and match PC edited bytes bit-for-bit.
      expect(Buffer.compare(Buffer.from(saved), Buffer.from(original))).not.toBe(0)
      expect(Buffer.compare(Buffer.from(saved), Buffer.from(pcBytes))).toBe(0)

      // Re-opening saved bytes preserves floating topic, callout, custom unknown property, and edits.
      const reopened = await openXmind(saved)
      expect(reopened.status).toBe('ok')
      if (reopened.status === 'ok') {
        expect(reopened.document.sheets[0]!.title).toBe('Edited Roadmap')
        const root = reopened.document.sheets[0]!.rootTopic
        expect(root.children?.attached?.[0]?.title).toBe('Alpha Updated')
        expect(root.children?.detached?.[0]?.title).toBe('Floating Note')
        expect(root.children?.callout?.[0]?.title).toBe('Callout')
        expect((root.children?.attached?.[1] as Record<string, unknown>)?.customUnknownProp).toBe(
          'preserve-me',
        )
      }
      mobileDoc.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses legacy, encrypted, unreadable, and corrupt files without modifying anything', async () => {
    const legacyZip = new JSZip()
    legacyZip.file('content.xml', '<xmap-content/>')
    const legacyBytes = await legacyZip.generateAsync({ type: 'uint8array' })

    const encZip = new JSZip()
    encZip.file(
      'manifest.json',
      JSON.stringify({ 'file-entries': { 'content.json': { 'encryption-data': {} } } }),
    )
    encZip.file('content.json', 'encrypted')
    const encBytes = await encZip.generateAsync({ type: 'uint8array' })

    const unreadableBytes = new TextEncoder().encode('not-a-zip-at-all')

    for (const [bytes, expectedCode] of [
      [legacyBytes, 'CORRUPT_CONTAINER'],
      [encBytes, 'PASSWORD_PROTECTED'],
      [unreadableBytes, 'CORRUPT_CONTAINER'],
    ] as const) {
      const { client } = makeMockClient(bytes)
      let thrown: unknown = null
      try {
        await mindmapEditorKind.open({
          session: makeSession(),
          client,
          isUntitled: false,
          lang: 'ko',
        })
      } catch (err) {
        thrown = err
      }
      expect(isMobileCommandError(thrown)).toBe(true)
      if (isMobileCommandError(thrown)) {
        expect(thrown.code).toBe(expectedCode)
        expect(thrown.detail?.length).toBeGreaterThan(0)
      }
    }
  })

  it('writes valid recovery copies without mutating the untouched baseline', async () => {
    const original = await makeRichXmindBytes()
    const { client, getSavedBytes, recoveryWrites } = makeMockClient(original)
    const session = makeSession()
    const opened = await mindmapEditorKind.open({
      session,
      client,
      isUntitled: false,
      lang: 'ko',
    })
    const host = makeHost(client)
    const doc = opened.start(host)

    await doc.writeRecovery!({
      session,
      dirty: false,
      isUntitled: false,
      encrypted: false,
      distribution: false,
      trackingDropped: false,
    })
    expect(recoveryWrites).toHaveLength(1)
    expect(Buffer.compare(Buffer.from(recoveryWrites[0]!), Buffer.from(original))).toBe(0)

    // Saving afterward still returns original bytes identically.
    await doc.save!(
      {
        session,
        dirty: false,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      },
      false,
    )
    expect(Buffer.compare(Buffer.from(getSavedBytes()!), Buffer.from(original))).toBe(0)
    doc.dispose?.()
  })

  it('creates an untitled map in the requested UI language', async () => {
    const { client, getSavedAsBytes } = makeMockClient(new Uint8Array(0))
    const session = makeSession({
      name: 'Untitled.xmind',
      writable: false,
      uriHint: undefined,
    })
    const opened = await mindmapEditorKind.open({
      session,
      client,
      isUntitled: true,
      lang: 'ko',
    })
    const host = makeHost(client)
    const doc = opened.start(host)

    await doc.save!(
      {
        session,
        dirty: false,
        isUntitled: true,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      },
      false,
    )
    const saved = getSavedAsBytes()
    expect(saved).not.toBeNull()
    const check = await openXmind(saved!)
    expect(check.status).toBe('ok')
    if (check.status === 'ok') {
      expect(check.document.sheets[0]!.title).toBe('시트 1')
      expect(check.document.sheets[0]!.rootTopic.title).toBe('중심 주제')
    }
    doc.dispose?.()
  })

  it('restores exact original bytes after editing and undoing back to baseline', async () => {
    const original = await makeRichXmindBytes()
    const opened = await openXmind(original)
    expect(opened.status).toBe('ok')
    if (opened.status !== 'ok') return

    const { client, getSavedBytes } = makeMockClient(original)
    const session = makeSession()
    const host = makeHost(client)
    const pcSession = new PcDocumentSession(opened.document, original)
    const controller = new MindmapDocumentController(host, {
      session: pcSession,
      notices: { preserved: 0, unknownTheme: false },
      mobileSession: session,
      recovered: false,
    })

    // Mutate sheet title and revert to original value; untouched baseline bytes must be preserved.
    const key = pcSession.tabs()[0]!.key
    const originalTitle = pcSession.tabs()[0]!.title
    pcSession.renameSheet(key, 'Temporary Rename')
    expect(pcSession.dirty).toBe(true)
    pcSession.renameSheet(key, originalTitle)
    expect(pcSession.dirty).toBe(false)

    await controller.save(
      {
        session,
        dirty: false,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      },
      false,
    )
    const saved = getSavedBytes()
    expect(saved).not.toBeNull()
    expect(Buffer.compare(Buffer.from(saved!), Buffer.from(original))).toBe(0)
    controller.dispose()
  })

  it('keeps dirty flag set if a new edit arrives while an async save is in flight', async () => {
    const original = await makeRichXmindBytes()
    const opened = await openXmind(original)
    expect(opened.status).toBe('ok')
    if (opened.status !== 'ok') return

    let releaseSave!: () => void
    const saveStarted = new Promise<void>((resolve) => {
      releaseSave = resolve
    })
    let notifyEntered!: () => void
    const enteredSave = new Promise<void>((resolve) => {
      notifyEntered = resolve
    })

    const { client } = makeMockClient(original, {
      saveGate: async () => {
        notifyEntered()
        await saveStarted
      },
    })
    const session = makeSession()
    const host = makeHost(client)
    const pcSession = new PcDocumentSession(opened.document, original)
    const controller = new MindmapDocumentController(host, {
      session: pcSession,
      notices: { preserved: 0, unknownTheme: false },
      mobileSession: session,
      recovered: false,
    })

    const key = pcSession.tabs()[0]!.key
    pcSession.renameSheet(key, 'Edit 1')
    host.dirtyCalls.length = 0

    const savePromise = controller.save(
      {
        session,
        dirty: true,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      },
      false,
    )
    await enteredSave
    // Concurrent edit while write is in flight.
    pcSession.renameSheet(key, 'Edit 2')
    releaseSave()
    await savePromise

    // Dirty must NOT be cleared to false after save finishes because a newer edit happened.
    expect(host.dirtyCalls[host.dirtyCalls.length - 1]).toBe(true)
    controller.dispose()
  })

  it('handles Save As cancel, write failure, READ_ONLY_URI fallback, saved toast, and composing block without rejecting', async () => {
    const original = await makeRichXmindBytes()
    const docState = (session: MobileDocSession) => {
      return {
        session,
        dirty: true,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      }
    }

    // 1. Save As USER_CANCELLED: returns false silently without rejecting or error toast.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original, {
        saveAsError: new MobileCommandError({
          code: 'USER_CANCELLED',
          messageKey: 'cancelled',
        }),
      })
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), true)).resolves.toBe(false)
      expect(host.showToast).not.toHaveBeenCalled()
      doc.dispose()
    }

    // 2. Direct write failure: notifies user with error toast and falls back to Save As.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client, getSavedAsBytes } = makeMockClient(original, {
        saveError: new Error('disk full'),
      })
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(true)
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'saveStateFailed'),
          tone: 'error',
        }),
      )
      expect(getSavedAsBytes()).not.toBeNull()
      doc.dispose()
    }

    // 2b. Direct write failure when Save As also fails: returns false without rejecting and notifies.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original, {
        saveError: new Error('disk full'),
        saveAsError: new Error('picker failed'),
      })
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(false)
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'saveStateFailed'),
          tone: 'error',
        }),
      )
      doc.dispose()
    }

    // 3. READ_ONLY_URI on direct save: sets notice and falls back to Save As, showing saved toast.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client, getSavedAsBytes } = makeMockClient(original, {
        saveError: new MobileCommandError({
          code: 'READ_ONLY_URI',
          messageKey: 'readonly',
        }),
      })
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(true)
      expect(host.setNotice).toHaveBeenCalledWith(translateMobile('ko', 'readonlyShareNotice'))
      expect(getSavedAsBytes()).not.toBeNull()
      expect(host.showToast).toHaveBeenCalledWith(translateMobile('ko', 'savedNotice'))
      doc.dispose()
    }

    // 4. Composing (settleForWrite false): returns false and informs user to finish typing first.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original)
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      vi.spyOn(doc, 'settleForWrite').mockResolvedValue(false)
      await expect(doc.save(docState(session), false)).resolves.toBe(false)
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'mindmapFinishInputFirst'),
          tone: 'error',
        }),
      )
      doc.dispose()
    }
  })

  it('handles shareOriginal cancel silently and shows error toast on failure without rejecting', async () => {
    const original = await makeRichXmindBytes()
    // Cancelled share: silent, resolves cleanly.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original, {
        shareError: new MobileCommandError({ code: 'USER_CANCELLED', messageKey: 'cancelled' }),
      })
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: makeSession(),
        recovered: false,
      })
      await expect(doc.shareOriginal()).resolves.toBeUndefined()
      expect(host.showToast).not.toHaveBeenCalled()
      doc.dispose()
    }
    // Real failure: error toast, resolves cleanly.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original, {
        shareError: new Error('share provider crashed'),
      })
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: makeSession(),
        recovered: false,
      })
      await expect(doc.shareOriginal()).resolves.toBeUndefined()
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'mindmapExportFailed'),
          tone: 'error',
        }),
      )
      doc.dispose()
    }
    // Composing (settleForWrite false): stops sharing without invoking native share and informs user.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original)
      const shareSpy = vi.spyOn(client, 'shareFile')
      const invokeSpy = vi.spyOn(client.transport, 'invoke')
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: makeSession(),
        recovered: false,
      })
      vi.spyOn(doc, 'settleForWrite').mockResolvedValue(false)
      await expect(doc.shareOriginal()).resolves.toBeUndefined()
      expect(shareSpy).not.toHaveBeenCalled()
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'mindmapFinishInputFirst'),
          tone: 'error',
        }),
      )
      await expect(doc.exportArtifact('md', 'share')).resolves.toBeUndefined()
      expect(invokeSpy).not.toHaveBeenCalled()
      doc.dispose()
    }
  })

  it('keeps the title input box open on timer recovery copies while including the draft text, and commits on visibility hidden', async () => {
    const original = await makeRichXmindBytes()
    const opened = await openXmind(original)
    if (opened.status !== 'ok') throw new Error('open failed')
    const { client, recoveryWrites } = makeMockClient(original)
    const session = makeSession()
    const host = makeHost(client)
    const pcSession = new PcDocumentSession(opened.document, original)
    const doc = new MindmapDocumentController(host, {
      session: pcSession,
      notices: { preserved: 0, unknownTheme: false },
      mobileSession: session,
      recovered: false,
    })

    const el = document.createElement('div')
    document.body.appendChild(el)
    const key = pcSession.tabs()[0]!.key
    const mapCtrl = new MapController({
      el,
      session: pcSession,
      sheetKey: key,
      strings: buildMapStrings((k, p) => translateMobile('ko', k, p)),
      host: {
        confirmDelete: async () => true,
        openLink: () => {},
        onRequest: () => {},
        onStateChange: () => {},
      },
      editable: true,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    doc.registerController(key, mapCtrl)

    const setVisibility = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => state,
      })
    }

    try {
      setVisibility('visible')
      const topicEl = mapCtrl.mind.findEle('topic-a')
      mapCtrl.mind.selectNode(topicEl)
      mapCtrl.beginEdit()
      const inputBox = mapCtrl.mind.nodes.querySelector<HTMLElement>('#input-box')!
      expect(inputBox).not.toBeNull()
      inputBox.textContent = 'Draft In Progress'

      // 1. While composing: skip without committing or closing the input box.
      mapCtrl.mind.container.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      expect(mapCtrl.composing).toBe(true)
      await doc.writeRecovery({
        session,
        dirty: true,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      })
      expect(recoveryWrites).toHaveLength(0)
      expect(mapCtrl.editingText).toBe(true)
      expect(mapCtrl.mind.nodes.querySelector('#input-box')).toBe(inputBox)

      // 2. Timer recovery while visible (not composing): MUST NOT close #input-box or mutate live
      //    session, and MUST include the draft text in the written recovery copy.
      mapCtrl.mind.container.dispatchEvent(new Event('compositionend', { bubbles: true }))
      expect(mapCtrl.composing).toBe(false)
      expect(mapCtrl.editingText).toBe(true)
      await doc.writeRecovery({
        session,
        dirty: true,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      })
      expect(mapCtrl.editingText).toBe(true)
      expect(mapCtrl.mind.nodes.querySelector('#input-box')).toBe(inputBox)
      // Live document session remains untouched until explicit commit/blur.
      expect(pcSession.document.sheets[0]!.rootTopic.children?.attached?.[0]?.title).toBe('Alpha')
      expect(recoveryWrites).toHaveLength(1)
      const draftCheck = await openXmind(recoveryWrites[0]!)
      expect(draftCheck.status).toBe('ok')
      if (draftCheck.status === 'ok') {
        expect(draftCheck.document.sheets[0]!.rootTopic.children?.attached?.[0]?.title).toBe(
          'Draft In Progress',
        )
      }

      // 3. Backgrounding (visibilityState === 'hidden'): commits the open edit and writes recovery copy.
      inputBox.textContent = 'Committed On Hide'
      setVisibility('hidden')
      await doc.writeRecovery({
        session,
        dirty: true,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      })
      expect(mapCtrl.editingText).toBe(false)
      expect(pcSession.document.sheets[0]!.rootTopic.children?.attached?.[0]?.title).toBe(
        'Committed On Hide',
      )
      expect(recoveryWrites).toHaveLength(2)
      const hiddenCheck = await openXmind(recoveryWrites[1]!)
      expect(hiddenCheck.status).toBe('ok')
      if (hiddenCheck.status === 'ok') {
        expect(hiddenCheck.document.sheets[0]!.rootTopic.children?.attached?.[0]?.title).toBe(
          'Committed On Hide',
        )
      }
    } finally {
      setVisibility('visible')
      doc.dispose()
      el.remove()
    }
  })

  it('keeps view-mode folding completely immutable (not dirty and original bytes preserved)', async () => {
    const doc0 = await createXmindDocument({ sheetTitle: 'Sheet 1', rootTitle: 'Central' })
    doc0.sheets[0]!.rootTopic.children = {
      attached: [
        {
          id: 'branch-1',
          title: 'Branch 1',
          children: { attached: [{ id: 'leaf-1', title: 'Leaf 1' }] },
        },
      ],
    }
    doc0.markChanged()
    const original = await doc0.save()
    const opened = await openXmind(original)
    if (opened.status !== 'ok') throw new Error('open failed')

    const { client, getSavedBytes } = makeMockClient(original)
    const session = makeSession()
    const host = makeHost(client)
    const pcSession = new PcDocumentSession(opened.document, original)
    const doc = new MindmapDocumentController(host, {
      session: pcSession,
      notices: { preserved: 0, unknownTheme: false },
      mobileSession: session,
      recovered: false,
    })

    const el = document.createElement('div')
    document.body.appendChild(el)
    const key = pcSession.tabs()[0]!.key
    const mapCtrl = new MapController({
      el,
      session: pcSession,
      sheetKey: key,
      strings: buildMapStrings((k, p) => translateMobile('ko', k, p)),
      host: {
        confirmDelete: async () => true,
        openLink: () => {},
        onRequest: () => {},
        onStateChange: () => {},
      },
      editable: false,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    doc.registerController(key, mapCtrl)

    try {
      const branchEl = mapCtrl.mind.findEle('branch-1')
      mapCtrl.mind.expandNode(branchEl, false)
      mapCtrl.setAllFolded(true)
      await new Promise((r) => setTimeout(r, 360))
      expect(pcSession.dirty).toBe(false)
      expect(host.dirtyCalls).toEqual([])

      await doc.save(
        {
          session,
          dirty: false,
          isUntitled: false,
          encrypted: false,
          distribution: false,
          trackingDropped: false,
        },
        false,
      )
      expect(Buffer.compare(Buffer.from(getSavedBytes()!), Buffer.from(original))).toBe(0)
    } finally {
      doc.dispose()
      el.remove()
    }
  })

  it('settles and saves even when IME composition state is stuck/desynced without hanging', async () => {
    const original = await makeRichXmindBytes()
    const opened = await openXmind(original)
    if (opened.status !== 'ok') throw new Error('open failed')
    const { client, getSavedBytes } = makeMockClient(original)
    const session = makeSession()
    const host = makeHost(client)
    const pcSession = new PcDocumentSession(opened.document, original)
    const doc = new MindmapDocumentController(host, {
      session: pcSession,
      notices: { preserved: 0, unknownTheme: false },
      mobileSession: session,
      recovered: false,
      settleComposeMs: 30,
    })

    const el = document.createElement('div')
    document.body.appendChild(el)
    const key = pcSession.tabs()[0]!.key
    const mapCtrl = new MapController({
      el,
      session: pcSession,
      sheetKey: key,
      strings: buildMapStrings((k, p) => translateMobile('ko', k, p)),
      host: {
        confirmDelete: async () => true,
        openLink: () => {},
        onRequest: () => {},
        onStateChange: () => {},
      },
      editable: true,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    doc.registerController(key, mapCtrl)

    try {
      const topicEl = mapCtrl.mind.findEle('topic-a')
      mapCtrl.mind.selectNode(topicEl)
      mapCtrl.beginEdit()
      const inputBox = mapCtrl.mind.nodes.querySelector<HTMLElement>('#input-box')!
      expect(inputBox).not.toBeNull()
      inputBox.focus()
      inputBox.textContent = '감사'
      // Simulate desynced IME: compositionstart fired, compositionend never arrives.
      mapCtrl.mind.container.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      expect(mapCtrl.composing).toBe(true)

      const ok = await doc.save(
        {
          session,
          dirty: true,
          isUntitled: false,
          encrypted: false,
          distribution: false,
          trackingDropped: false,
        },
        false,
      )
      expect(ok).toBe(true)
      expect(mapCtrl.editingText).toBe(false)
      expect(mapCtrl.composing).toBe(false)
      const saved = getSavedBytes()
      expect(saved).not.toBeNull()
      const reopened = await openXmind(saved!)
      expect(reopened.status).toBe('ok')
      if (reopened.status === 'ok') {
        expect(reopened.document.sheets[0]!.rootTopic.children?.attached?.[0]?.title).toBe('감사')
      }
    } finally {
      doc.dispose()
      el.remove()
    }
  })

  it('waits for compositionend when live composition events arrive past settleComposeMs instead of cutting off syllables', async () => {
    const original = await makeRichXmindBytes()
    const opened = await openXmind(original)
    if (opened.status !== 'ok') throw new Error('open failed')
    const { client, getSavedBytes } = makeMockClient(original)
    const session = makeSession()
    const host = makeHost(client)
    const pcSession = new PcDocumentSession(opened.document, original)
    const doc = new MindmapDocumentController(host, {
      session: pcSession,
      notices: { preserved: 0, unknownTheme: false },
      mobileSession: session,
      recovered: false,
      settleComposeMs: 30,
    })

    const el = document.createElement('div')
    document.body.appendChild(el)
    const key = pcSession.tabs()[0]!.key
    const mapCtrl = new MapController({
      el,
      session: pcSession,
      sheetKey: key,
      strings: buildMapStrings((k, p) => translateMobile('ko', k, p)),
      host: {
        confirmDelete: async () => true,
        openLink: () => {},
        onRequest: () => {},
        onStateChange: () => {},
      },
      editable: true,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    doc.registerController(key, mapCtrl)

    try {
      const topicEl = mapCtrl.mind.findEle('topic-a')
      mapCtrl.mind.selectNode(topicEl)
      mapCtrl.beginEdit()
      const inputBox = mapCtrl.mind.nodes.querySelector<HTMLElement>('#input-box')!
      expect(inputBox).not.toBeNull()
      inputBox.focus()
      inputBox.textContent = 'ㄱ'
      inputBox.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      expect(mapCtrl.composing).toBe(true)

      let settled = false
      const savePromise = doc
        .save(
          {
            session,
            dirty: true,
            isUntitled: false,
            encrypted: false,
            distribution: false,
            trackingDropped: false,
          },
          false,
        )
        .then((ok) => {
          settled = true
          return ok
        })

      // Live compositionupdate arrives before the 30ms desync probe expires.
      await new Promise((r) => setTimeout(r, 15))
      inputBox.textContent = '가'
      inputBox.dispatchEvent(new Event('compositionupdate', { bubbles: true }))

      // Past settleComposeMs (30ms): live composition must still be open and NOT cut off.
      await new Promise((r) => setTimeout(r, 45))
      expect(settled).toBe(false)
      expect(mapCtrl.editingText).toBe(true)
      expect(mapCtrl.mind.nodes.querySelector('#input-box')).toBe(inputBox)

      inputBox.textContent = '감사'
      inputBox.dispatchEvent(new Event('compositionend', { bubbles: true }))

      await expect(savePromise).resolves.toBe(true)
      expect(mapCtrl.editingText).toBe(false)
      expect(mapCtrl.composing).toBe(false)
      const saved = getSavedBytes()
      expect(saved).not.toBeNull()
      const reopened = await openXmind(saved!)
      expect(reopened.status).toBe('ok')
      if (reopened.status === 'ok') {
        expect(reopened.document.sheets[0]!.rootTopic.children?.attached?.[0]?.title).toBe('감사')
      }
    } finally {
      doc.dispose()
      el.remove()
    }
  })

  it('notifies and falls back to Save As on rejected/permission writes, does not time out Save As picker, and keeps refreshHome non-blocking', async () => {
    const original = await makeRichXmindBytes()
    const docState = (session: MobileDocSession) => {
      return {
        session,
        dirty: true,
        isUntitled: false,
        encrypted: false,
        distribution: false,
        trackingDropped: false,
      }
    }

    // 1. Rejected direct saveFileBytes notifies user with error toast and falls back to Save As.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client, getSavedAsBytes } = makeMockClient(original, {
        saveError: new MobileCommandError({
          code: 'INTERNAL_ERROR',
          messageKey: 'saveStateFailed',
        }),
      })
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(true)
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'saveStateFailed'),
          tone: 'error',
        }),
      )
      expect(getSavedAsBytes()).not.toBeNull()
      doc.dispose()
    }

    // 2. PERMISSION_DENIED on direct write sets readonly notice and falls back to Save As.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client, getSavedAsBytes } = makeMockClient(original, {
        saveError: new MobileCommandError({
          code: 'PERMISSION_DENIED',
          messageKey: 'permissionDenied',
        }),
      })
      const session = makeSession()
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(true)
      expect(host.setNotice).toHaveBeenCalledWith(translateMobile('ko', 'readonlyShareNotice'))
      expect(getSavedAsBytes()).not.toBeNull()
      doc.dispose()
    }

    // 3. Rejected Save As on read-only/ephemeral session sets notice, shows error toast, and resolves false.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const session = makeSession({ writable: false, ephemeral: true })
      const { client } = makeMockClient(original, {
        saveAsError: new MobileCommandError({
          code: 'INTERNAL_ERROR',
          messageKey: 'saveStateFailed',
        }),
      })
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(false)
      expect(host.setNotice).toHaveBeenCalledWith(translateMobile('ko', 'readonlyShareNotice'))
      expect(host.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: translateMobile('ko', 'saveStateFailed'),
          tone: 'error',
        }),
      )
      doc.dispose()
    }

    // 4. Slow Save As system picker waits until the user completes selection without timing out.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const session = makeSession({ writable: false, ephemeral: true })
      let resolvePicker!: () => void
      const pickerGate = new Promise<void>((resolve) => {
        resolvePicker = resolve
      })
      let savedAsBytes: Uint8Array | null = null
      const transport: MobileTransport = {
        async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
          if (command === 'mobile_save_as_file_bytes') {
            await pickerGate
            savedAsBytes = base64ToBytes(String(args?.bytesBase64 ?? ''))
            return makeSession({
              sessionId: 'sess-slow-picker',
              name: String(args?.suggestedName ?? 'plan.xmind'),
              writable: true,
            }) as T
          }
          return { ok: true } as T
        },
        async listen() {
          return () => {}
        },
      }
      const client = createMobileClient(transport)
      const host = makeHost(client)
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      const savePromise = doc.save(docState(session), false)
      await new Promise((r) => setTimeout(r, 80))
      resolvePicker()
      await expect(savePromise).resolves.toBe(true)
      expect(savedAsBytes).not.toBeNull()
      expect(host.showToast).toHaveBeenCalledWith(translateMobile('ko', 'savedNotice'))
      doc.dispose()
    }

    // 5. Hung refreshHome does not keep save() / Saving… pending indefinitely.
    {
      const opened = await openXmind(original)
      if (opened.status !== 'ok') throw new Error('open failed')
      const { client } = makeMockClient(original)
      const session = makeSession()
      const host = makeHost(client)
      host.refreshHome = vi.fn(() => new Promise<void>(() => {}))
      const doc = new MindmapDocumentController(host, {
        session: new PcDocumentSession(opened.document, original),
        notices: { preserved: 0, unknownTheme: false },
        mobileSession: session,
        recovered: false,
      })
      await expect(doc.save(docState(session), false)).resolves.toBe(true)
      expect(host.refreshHome).toHaveBeenCalledTimes(1)
      doc.dispose()
    }
  })
})
