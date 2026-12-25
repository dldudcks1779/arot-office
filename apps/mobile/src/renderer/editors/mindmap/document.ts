/**
 * Lifecycle, state store, save, recovery, export, and print controller for one opened `.xmind`
 * document in mobile v2 track V1.
 *
 * Reuses PC's `DocumentSession` directly so untouched saves and undone edits write back the exact
 * original archive bytes, and recovery copies never mutate the baseline or dirty state.
 */
import {
  openXmind,
  reconcileSheet,
  sheetToView,
  type ViewSummary,
  type ViewTopic,
} from '@genoffice/xmind-engine'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import { isMobileCommandError, type MobileDocSession } from '@genoffice/mobile-bridge/transport'
import {
  MINDMAP_EXPORT_MIME,
  saveMindmapExport,
  shareMindmapExport,
} from '@genoffice/mobile-bridge/mindmap'
import { sharePdfBytes } from '@genoffice/mobile-bridge/print'
import type {
  MapController,
  TopicRequest,
} from '../../../../../mindmap/src/renderer/map/controller'
import type { DocumentSession } from '../../../../../mindmap/src/renderer/document/session'
import type { OpenNotices } from '../../../../../mindmap/src/renderer/document/open'
import type { EditorDocument, EditorHost, EditorPdfExportResult } from '../editorKind'
import { bytesToBase64 } from './bytes'
import {
  buildMarkdownOutlineBytes,
  buildPdfFromSnapshot,
  buildPngBytes,
  buildSaveThumbnail,
  buildSvgBytes,
  captureSheetSnapshot,
} from './exportMap'
import { exportBaseName } from './strings'

export interface DeleteConfirmRequest {
  readonly count: number
  readonly resolve: (confirmed: boolean) => void
}

export interface TopicSheetRequest {
  readonly kind: TopicRequest
  readonly topicId: string
  readonly readOnly: boolean
}

export interface MindmapUiState {
  readonly activeSheetKey: string
  readonly version: number
  readonly shareSheetOpen: boolean
  readonly deleteConfirm: DeleteConfirmRequest | null
  readonly topicRequest: TopicSheetRequest | null
  readonly exporting: boolean
}

export const MINDMAP_SETTLE_COMPOSE_WAIT_MS = 120

export interface MindmapDocumentOptions {
  readonly session: DocumentSession
  readonly notices: OpenNotices
  readonly mobileSession: MobileDocSession
  readonly recovered: boolean
  readonly settleComposeMs?: number
}

type DraftEdit =
  | { readonly kind: 'topic'; readonly id: string; readonly text: string }
  | { readonly kind: 'summary'; readonly id: string; readonly text: string }
  | { readonly kind: 'relationship'; readonly id: string; readonly text: string }
  | { readonly kind: 'boundary'; readonly id: string; readonly text: string }

/** Reads the in-progress text from an open `#input-box` without closing or mutating it. */
function readDraftEdit(controller: MapController): DraftEdit | null {
  const box = controller.mind.nodes.querySelector<HTMLElement>('#input-box')
  if (!box) return null
  const raw = box.innerText ?? box.textContent ?? ''
  if (box.dataset.type === 'boundary') {
    const id = controller.selectedBoundaryId
    if (!id) return null
    return { kind: 'boundary', id, text: raw.replace(/\s*[\r\n]+\s*/g, ' ').trim() }
  }
  const text = raw.trim()
  if (text === '') return null
  const sel = controller.selection()
  if (box.classList.contains('svg-label')) {
    if (sel.kind === 'summary') return { kind: 'summary', id: sel.id, text }
    if (sel.kind === 'relationship') return { kind: 'relationship', id: sel.id, text }
    return null
  }
  const topicId =
    controller.mind.currentNode?.nodeObj.id ?? (sel.kind === 'topics' ? sel.ids[0] : null)
  return topicId ? { kind: 'topic', id: topicId, text } : null
}

function findViewTopic(topic: ViewTopic, id: string): ViewTopic | null {
  if (topic.id === id) return topic
  for (const child of topic.children) {
    const hit = findViewTopic(child, id)
    if (hit) return hit
  }
  return null
}

function findViewSummary(topic: ViewTopic, id: string): ViewSummary | null {
  for (const summary of topic.summaries) {
    if (summary.topicId === id || summary.id === id) return summary
  }
  for (const child of topic.children) {
    const hit = findViewSummary(child, id)
    if (hit) return hit
  }
  return null
}

/**
 * Patches a recovery snapshot with an uncommitted edit-box draft in an isolated shadow document
 * so the live session, baseline bytes, and open input box stay untouched.
 */
async function applyDraftToRecoveryBytes(
  baseBytes: Uint8Array,
  sheetIndex: number,
  draft: DraftEdit,
): Promise<Uint8Array> {
  const shadow = await openXmind(baseBytes)
  if (shadow.status !== 'ok') return baseBytes
  const sheet = shadow.document.sheets[sheetIndex]
  if (!sheet) return baseBytes
  const view = sheetToView(sheet, sheetIndex)
  let changed = false
  if (draft.kind === 'topic') {
    const target = findViewTopic(view.root, draft.id)
    if (target && target.title !== draft.text) {
      target.title = draft.text
      target.titleRuns = null
      changed = true
    }
  } else if (draft.kind === 'summary') {
    const target = findViewSummary(view.root, draft.id)
    if (target && target.title !== draft.text) {
      target.title = draft.text
      changed = true
    }
  } else if (draft.kind === 'relationship') {
    const target = view.relationships.find((r) => r.id === draft.id)
    if (target && target.title !== draft.text) {
      target.title = draft.text
      changed = true
    }
  } else if (draft.kind === 'boundary') {
    const target = view.boundaries?.find((b) => b.id === draft.id)
    if (target && target.title !== draft.text) {
      target.title = draft.text
      changed = true
    }
  }
  if (!changed) return baseBytes
  const result = reconcileSheet(shadow.document, sheetIndex, view)
  if (!result.ok || !result.changed) return baseBytes
  return shadow.document.save()
}

export class MindmapDocumentController {
  readonly session: DocumentSession
  readonly notices: OpenNotices
  readonly host: EditorHost
  readonly recovered: boolean
  #mobileSession: MobileDocSession
  #controllers = new Map<string, MapController>()
  #composingControllers = new Set<MapController>()
  #deferredNotify = false
  #listeners = new Set<() => void>()
  #state: MindmapUiState
  #revision = 0
  #recoveryDropped = false
  #disposed = false
  #unsubscribeSession: () => void
  #inflightWrites = new Set<Promise<unknown>>()
  #settleAbort = new Set<() => void>()
  #settleComposeMs: number

  constructor(host: EditorHost, options: MindmapDocumentOptions) {
    this.host = host
    this.session = options.session
    this.notices = options.notices
    this.recovered = options.recovered
    this.#mobileSession = options.mobileSession
    this.#settleComposeMs = options.settleComposeMs ?? MINDMAP_SETTLE_COMPOSE_WAIT_MS
    const firstKey = this.session.tabs()[0]?.key ?? ''
    this.#state = {
      activeSheetKey: firstKey,
      version: 0,
      shareSheetOpen: false,
      deleteConfirm: null,
      topicRequest: null,
      exporting: false,
    }
    this.#unsubscribeSession = this.session.subscribe(() => {
      if (this.#disposed) return
      this.#revision += 1
      this.host.markDirty(this.session.dirty)
      if (this.session.dirty) this.host.contentChanged()
      if (this.isComposing()) {
        this.#deferredNotify = true
        return
      }
      this.#bump()
    })
  }

  get mobileSession(): MobileDocSession {
    return this.#mobileSession
  }

  getState = (): MindmapUiState => this.#state

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #setState(patch: Partial<MindmapUiState>): void {
    this.#state = { ...this.#state, ...patch }
    for (const listener of [...this.#listeners]) listener()
  }

  #bump(): void {
    this.#setState({ version: this.#state.version + 1 })
  }

  setComposing(controller: MapController, active: boolean): void {
    if (active) {
      this.#composingControllers.add(controller)
      return
    }
    this.#composingControllers.delete(controller)
    for (const c of [...this.#composingControllers]) {
      if (!c.editingText) this.#composingControllers.delete(c)
    }
    if (!this.#disposed && this.#deferredNotify && this.#composingControllers.size === 0) {
      this.#deferredNotify = false
      this.#bump()
    }
  }

  isComposing(controller: MapController | null = this.getActiveController()): boolean {
    for (const c of [...this.#composingControllers]) {
      if (!c.editingText) this.#composingControllers.delete(c)
    }
    if (!controller) return this.#composingControllers.size > 0
    if (!controller.editingText) {
      this.#composingControllers.delete(controller)
      return false
    }
    return this.#composingControllers.has(controller) || controller.composing
  }

  notifyMapState(): void {
    if (this.#disposed) return
    if (this.isComposing()) {
      this.#deferredNotify = true
      return
    }
    this.#bump()
  }

  setActiveSheet(key: string): void {
    if (this.#state.activeSheetKey === key) return
    this.getActiveController()?.commitEdit()
    this.#setState({ activeSheetKey: key, version: this.#state.version + 1 })
  }

  registerController(sheetKey: string, controller: MapController): void {
    this.#controllers.set(sheetKey, controller)
    this.#bump()
  }

  unregisterController(sheetKey: string, controller: MapController): void {
    this.#composingControllers.delete(controller)
    if (this.#controllers.get(sheetKey) === controller) {
      this.#controllers.delete(sheetKey)
    }
  }

  getController(sheetKey: string): MapController | null {
    return this.#controllers.get(sheetKey) ?? null
  }

  getActiveController(): MapController | null {
    return this.#controllers.get(this.#state.activeSheetKey) ?? null
  }

  getFirstController(): MapController | null {
    const firstKey = this.session.tabs()[0]?.key
    return firstKey ? (this.#controllers.get(firstKey) ?? null) : null
  }

  openShareSheet(): void {
    this.#setState({ shareSheetOpen: true })
  }

  closeShareSheet(): void {
    this.#setState({ shareSheetOpen: false })
  }

  requestTopicSheet(kind: TopicRequest, topicId: string, readOnly: boolean): void {
    this.#setState({ topicRequest: { kind, topicId, readOnly } })
  }

  closeTopicSheet(): void {
    this.#setState({ topicRequest: null })
  }

  confirmHiddenDelete(count: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.#setState({
        deleteConfirm: {
          count,
          resolve: (confirmed: boolean) => {
            this.#setState({ deleteConfirm: null })
            resolve(confirmed)
          },
        },
      })
    })
  }

  /**
   * Commits any open title edit before saving/exporting. When an IME composition is active, wait
   * for `compositionend` so live syllables are never cut off; only fall back after a short grace
   * period when no composition events arrive (desynced IME flag, e.g. a dropped `compositionend`).
   */
  async settleForWrite(): Promise<boolean> {
    const active = this.getActiveController()
    if (active?.editingText) {
      if (this.isComposing(active)) {
        const container = active.mind.container
        const box = active.mind.nodes.querySelector<HTMLElement>('#input-box')
        await new Promise<void>((resolve) => {
          let done = false
          let sawCompositionActivity = false
          let endTimer: ReturnType<typeof setTimeout> | null = null
          let desyncTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
            desyncTimer = null
            if (!sawCompositionActivity) finish()
          }, this.#settleComposeMs)

          const clearDesyncTimer = () => {
            if (desyncTimer !== null) {
              clearTimeout(desyncTimer)
              desyncTimer = null
            }
          }

          const finish = () => {
            if (done) return
            done = true
            clearDesyncTimer()
            if (endTimer !== null) {
              clearTimeout(endTimer)
              endTimer = null
            }
            container.removeEventListener('compositionend', onCompositionEnd, true)
            container.removeEventListener('compositionupdate', onCompositionActivity, true)
            container.removeEventListener('beforeinput', onInputActivity, true)
            container.removeEventListener('input', onInputActivity, true)
            box?.removeEventListener('blur', onBoxBlur)
            this.#settleAbort.delete(finish)
            resolve()
          }

          const onCompositionEnd = () => {
            clearDesyncTimer()
            // Allow compositionend bubble listeners and any trailing input event to settle.
            if (endTimer === null) {
              endTimer = setTimeout(finish, 0)
            }
          }

          const onCompositionActivity = () => {
            sawCompositionActivity = true
            clearDesyncTimer()
          }

          const onInputActivity = (event: Event) => {
            if ((event as InputEvent).isComposing) {
              sawCompositionActivity = true
              clearDesyncTimer()
            }
          }

          const onBoxBlur = () => {
            // If mind-elixir's blur handler already closed #input-box, do not wait forever.
            queueMicrotask(() => {
              if (!box?.isConnected || !active.editingText) finish()
            })
          }

          this.#settleAbort.add(finish)
          container.addEventListener('compositionend', onCompositionEnd, true)
          container.addEventListener('compositionupdate', onCompositionActivity, true)
          container.addEventListener('beforeinput', onInputActivity, true)
          container.addEventListener('input', onInputActivity, true)
          box?.addEventListener('blur', onBoxBlur)
        })
      }
      if (this.#disposed) return false
      this.setComposing(active, false)
      active.commitEdit()
      if (active.editingText) {
        const remaining = active.mind.nodes.querySelector<HTMLElement>('#input-box')
        if (remaining) {
          remaining.dispatchEvent(new FocusEvent('blur'))
        }
      }
    }
    for (const c of this.#controllers.values()) c.flush()
    return true
  }

  async #requireSettledForWrite(): Promise<boolean> {
    if (await this.settleForWrite()) return true
    if (this.#disposed) return false
    this.host.showToast({
      message: this.host.translate('mindmapFinishInputFirst'),
      tone: 'error',
    })
    return false
  }

  #trackWrite<T>(promise: Promise<T>): Promise<T> {
    this.#inflightWrites.add(promise)
    const cleanup = () => {
      this.#inflightWrites.delete(promise)
    }
    promise.then(cleanup, cleanup)
    return promise
  }

  async save(doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean> {
    if (this.#disposed) return false
    if (!(await this.#requireSettledForWrite())) return false

    const task = (async (): Promise<boolean> => {
      try {
        const revAtStart = this.#revision
        const thumbnail = this.session.document.changed
          ? await buildSaveThumbnail(this.session, this.getFirstController())
          : null
        const bytes = await this.session.produceBytes({ thumbnail })
        const bytesBase64 = bytesToBase64(bytes)

        const writeSaveAs = async (): Promise<boolean> => {
          try {
            const suggestedName = doc.session.name.toLowerCase().endsWith('.xmind')
              ? doc.session.name
              : `${exportBaseName(doc.session.name)}.xmind`
            const saved = await this.host.client.saveAsFileBytes({
              sessionId: doc.session.sessionId,
              suggestedName,
              format: 'xmind',
              bytesBase64,
            })
            this.#mobileSession = saved
            const stillClean = this.#revision === revAtStart
            if (stillClean) this.session.markWritten()
            this.host.updateSession({ session: saved, dirty: !stillClean, isUntitled: false })
            this.host.showToast(this.host.translate('savedNotice'))
            void this.host.refreshHome().catch(() => {})
            return true
          } catch (err) {
            if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return false
            this.host.showToast({
              message: this.host.translate('saveStateFailed'),
              tone: 'error',
            })
            return false
          }
        }

        if (forceSaveAs || doc.isUntitled || !doc.session.writable || doc.session.ephemeral) {
          if (!forceSaveAs && !doc.isUntitled && (!doc.session.writable || doc.session.ephemeral)) {
            this.host.setNotice(this.host.translate('readonlyShareNotice'))
          }
          return await writeSaveAs()
        }

        try {
          await this.host.client.saveFileBytes(doc.session.sessionId, bytesBase64)
          const stillClean = this.#revision === revAtStart
          if (stillClean) {
            this.session.markWritten()
            this.host.markDirty(false)
          }
          this.host.showToast(this.host.translate('savedNotice'))
          void this.host.refreshHome().catch(() => {})
          return true
        } catch (err) {
          if (
            isMobileCommandError(err) &&
            (err.code === 'READ_ONLY_URI' || err.code === 'PERMISSION_DENIED')
          ) {
            this.host.setNotice(this.host.translate('readonlyShareNotice'))
            return await writeSaveAs()
          }
          this.host.showToast({
            message: this.host.translate('saveStateFailed'),
            tone: 'error',
          })
          return await writeSaveAs()
        }
      } catch {
        this.host.showToast({
          message: this.host.translate('saveStateFailed'),
          tone: 'error',
        })
        return false
      }
    })()

    return this.#trackWrite(task)
  }

  async writeRecovery(doc: ActiveDocState): Promise<void> {
    if (this.#disposed || this.#recoveryDropped) return
    const active = this.getActiveController()
    if (this.isComposing(active)) return
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    let draft: DraftEdit | null = null
    let draftSheetIndex = -1
    if (active?.editingText) {
      if (hidden) {
        active.commitEdit()
      } else {
        // Timer-triggered recovery while visible must never close the edit box or drop the
        // keyboard; capture the live draft text into an isolated shadow copy instead.
        draft = readDraftEdit(active)
        draftSheetIndex = this.session.indexOf(this.#state.activeSheetKey)
      }
    }
    for (const c of this.#controllers.values()) {
      if (!c.editingText) c.flush()
    }

    const task = (async () => {
      const baseBytes = await this.session.recoveryBytes()
      const bytes =
        draft && draftSheetIndex >= 0
          ? await applyDraftToRecoveryBytes(baseBytes, draftSheetIndex, draft)
          : baseBytes
      if (this.#disposed || this.#recoveryDropped) return
      await this.host.client.recoveryWrite({
        docKey: doc.session.docKey,
        format: 'xmind',
        title: doc.session.name,
        bytesBase64: bytesToBase64(bytes),
      })
    })()

    await this.#trackWrite(task)
  }

  dropRecovery(): void {
    this.#recoveryDropped = true
  }

  async changesKnown(): Promise<void> {
    await this.settleForWrite()
  }

  async settled(): Promise<void> {
    while (this.#inflightWrites.size > 0) {
      await Promise.allSettled([...this.#inflightWrites])
    }
  }

  async exportPdf(doc: ActiveDocState): Promise<EditorPdfExportResult | null> {
    if (this.#disposed) return null
    if (!(await this.#requireSettledForWrite())) return null
    const active = this.getActiveController()
    if (!active) return null
    const snapshot = await captureSheetSnapshot(this.session, active)
    if (!snapshot) return null
    const bytes = await buildPdfFromSnapshot(snapshot)
    return {
      kind: 'bytes',
      bytes,
      fileName: `${exportBaseName(doc.session.name)}.pdf`,
    }
  }

  async shareOriginal(): Promise<void> {
    if (this.#disposed) return
    if (!(await this.#requireSettledForWrite())) return
    try {
      const bytes = await this.session.recoveryBytes()
      const suggestedName = this.#mobileSession.name.toLowerCase().endsWith('.xmind')
        ? this.#mobileSession.name
        : `${exportBaseName(this.#mobileSession.name)}.xmind`
      await this.host.client.shareFile({
        sessionId: this.#mobileSession.sessionId,
        suggestedName,
        mode: this.session.dirty ? 'edited' : 'original',
        bytesBase64: bytesToBase64(bytes),
      })
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
      this.host.showToast({
        message: this.host.translate('mindmapExportFailed'),
        tone: 'error',
      })
    }
  }

  async exportArtifact(
    format: 'png' | 'svg' | 'md' | 'pdf',
    action: 'save' | 'share',
  ): Promise<void> {
    if (this.#disposed || this.#state.exporting) return
    if (!(await this.#requireSettledForWrite())) return
    this.#setState({ exporting: true })
    try {
      const base = exportBaseName(this.#mobileSession.name)
      if (format === 'md') {
        const bytes = buildMarkdownOutlineBytes(this.session)
        const payload = {
          suggestedName: `${base}.md`,
          mime: MINDMAP_EXPORT_MIME.md,
          bytesBase64: bytesToBase64(bytes),
        }
        if (action === 'save') await saveMindmapExport(this.host.client, payload)
        else await shareMindmapExport(this.host.client, payload)
        if (action === 'save') this.host.showToast(this.host.translate('mindmapExportDone'))
        return
      }

      const active = this.getActiveController()
      if (!active) throw new Error('no active mind map sheet')
      const snapshot = await captureSheetSnapshot(this.session, active)
      if (!snapshot) throw new Error('sheet snapshot unavailable')

      if (format === 'pdf') {
        const bytes = await buildPdfFromSnapshot(snapshot)
        await sharePdfBytes(this.host.client, {
          sessionId: this.#mobileSession.sessionId,
          suggestedName: `${base}.pdf`,
          bytes,
        })
        return
      }

      const bytes = format === 'svg' ? buildSvgBytes(snapshot) : await buildPngBytes(snapshot)
      const payload = {
        suggestedName: `${base}.${format}`,
        mime: format === 'svg' ? MINDMAP_EXPORT_MIME.svg : MINDMAP_EXPORT_MIME.png,
        bytesBase64: bytesToBase64(bytes),
      }
      if (action === 'save') {
        await saveMindmapExport(this.host.client, payload)
        this.host.showToast(this.host.translate('mindmapExportDone'))
      } else {
        await shareMindmapExport(this.host.client, payload)
      }
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
      this.host.showToast({
        message: this.host.translate('mindmapExportFailed'),
        tone: 'error',
      })
    } finally {
      if (!this.#disposed) this.#setState({ exporting: false })
    }
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#unsubscribeSession()
    if (this.#state.deleteConfirm) {
      this.#state.deleteConfirm.resolve(false)
    }
    for (const abort of [...this.#settleAbort]) abort()
    this.#settleAbort.clear()
    for (const c of this.#controllers.values()) c.destroy()
    this.#controllers.clear()
    this.#composingControllers.clear()
    this.#listeners.clear()
  }

  toEditorDocument(Workspace: EditorDocument['Workspace']): EditorDocument {
    return {
      Workspace,
      editable: true,
      // Mind maps have no protection that hides content from reading, so the read-only AI is
      // always available.
      aiAvailable: true,
      keepsAiChat: true,
      // Read-only AI: the factory offers no editing or picture tool. Loaded lazily (it pulls the
      // Hangul locale bundle).
      createAiRun: async (ctx) => {
        const [{ createReadOnlyDocSkill }, { createMindmapAiReader }] = await Promise.all([
          import('../../ai/readOnlyDocSkill'),
          import('./mindmapAiReader'),
        ])
        const reader = createMindmapAiReader(this.session, () => this.#state.activeSheetKey)
        return {
          skill: createReadOnlyDocSkill(reader, {
            id: 'mindmap-read-only',
            lang: () => ctx.getLang(),
          }),
        }
      },
      exportPdfScope: 'sheet',
      save: (doc, forceSaveAs) => this.save(doc, forceSaveAs),
      share: async () => {
        this.openShareSheet()
      },
      exportPdf: (doc) => this.exportPdf(doc),
      writeRecovery: (doc) => this.writeRecovery(doc),
      changesKnown: () => this.changesKnown(),
      dropRecovery: () => this.dropRecovery(),
      settled: () => this.settled(),
      dispose: () => this.dispose(),
    }
  }
}
