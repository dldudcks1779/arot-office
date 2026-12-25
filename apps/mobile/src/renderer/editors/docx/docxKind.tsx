import { selectedTextIn } from '../shared/selectedText'
import { lazy, Suspense } from 'react'
import { isMobileCommandError, MobileCommandError } from '@genoffice/mobile-bridge/transport'
import { base64ToBytes } from '@genoffice/mobile-bridge/html'
import { bytesToBase64 } from '@genoffice/mobile-bridge/pdf-tools'
import { DocSkeleton } from '../../ds'
import './read/flow.css'
import { EditorShell } from '../../shell/EditorShell'
import type { EditorDocument, EditorKind } from '../editorKind'
import { pickImageFile } from '../pickPicture'
import type { ComponentType } from 'react'
import type {
  DocxEditability,
  DocxEditorHandle,
  DocxSaveApi,
  DocxToolbarProps,
  MountDocxEditor,
} from './contract'
import { parseDocxOffThread } from './read/parseOffThread'
import { DOCX_READ_MAX_BYTES } from './read/limits'

export interface DocxParts {
  mount: MountDocxEditor | null
  save: DocxSaveApi | null
  buildRecovery: typeof import('./save').buildDocxRecoveryBytes | null
  Toolbar: ComponentType<DocxToolbarProps> | null
}

async function loadParts(): Promise<DocxParts> {
  const [editor, save, ui] = await Promise.all([
    import('./editor'),
    import('./save'),
    import('./ui'),
  ])
  return {
    mount: editor.mountDocxEditor,
    save: save.docxSave,
    buildRecovery: save.buildDocxRecoveryBytes,
    Toolbar: ui.DocxToolbar,
  }
}

const ReadWorkspace = lazy(() => import('./read/Workspace'))
async function pickImage() {
  const file = await pickImageFile()
  return file
    ? { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, name: file.name }
    : null
}

export function createDocxEditorKind(
  options: {
    loadParts?: () => Promise<DocxParts>
    parse?: typeof parseDocxOffThread
  } = {},
): EditorKind {
  return {
    id: 'docx',
    formats: ['docx'],
    openExtensions: ['docx'],
    createFormats: ['docx'],
    labelKey: 'docxReadKindLabel',
    editable: true,
    hasAi: true,
    aiEditing: 'readOnly',
    recoveryFormat: () => 'docx',
    async open({ session, client, recoveryBytesBase64, isUntitled, lang = 'en', initialLocation }) {
      const openedAt = Date.now()
      const [parts, data] = await Promise.all([
        (options.loadParts ?? loadParts)(),
        recoveryBytesBase64 ??
          client.readFileBytes(session.sessionId).then((res) => res.bytesBase64),
      ])
      if (data.length > Math.ceil(DOCX_READ_MAX_BYTES / 3) * 4) {
        throw new MobileCommandError({
          code: 'INVALID_ARGUMENT',
          messageKey: 'mobile.docx.tooLarge',
        })
      }
      let bytes: Uint8Array | null = base64ToBytes(data)
      if (bytes.byteLength > DOCX_READ_MAX_BYTES) {
        throw new MobileCommandError({
          code: 'INVALID_ARGUMENT',
          messageKey: 'mobile.docx.tooLarge',
        })
      }
      if (isUntitled && recoveryBytesBase64 === undefined && bytes.byteLength === 0) {
        const [{ buildBlankDocx, paperSizeForLocale }, { defaultEastAsiaFontFor }] =
          await Promise.all([
            import('@genoffice/docx-engine'),
            import('../../../../../docs/src/renderer/font-list'),
          ])
        bytes = await buildBlankDocx({
          eastAsiaFont: defaultEastAsiaFontFor(lang),
          paperSize: paperSizeForLocale(navigator.language),
        })
      }
      const saveApi = parts.mount && parts.Toolbar ? parts.save : null
      const mayEdit = Boolean(saveApi)

      return {
        noticeKey: isUntitled ? null : 'docxReadLayout',
        discard() {
          bytes = null
        },
        start(host): EditorDocument {
          const openedBytes = bytes!
          bytes = null
          let original = mayEdit ? openedBytes : null
          let persisted = original
          let pageDocKey = session.docKey
          const parse = (options.parse ?? parseDocxOffThread)(
            saveApi ? openedBytes.slice() : openedBytes,
          )
          let handle: DocxEditorHandle | null = null
          let stopChange: (() => void) | undefined
          let mount: Promise<DocxEditorHandle | null> | null = null
          let container: HTMLElement | undefined
          let disposed = false
          let revision = 0
          let saving = false
          let decision: DocxEditability | null = null
          let unreadable = false
          const editability = parse.result.then(async (loaded): Promise<DocxEditability | null> => {
            if (loaded && !('parsed' in loaded)) unreadable = true
            if (disposed || !loaded || !('parsed' in loaded)) return null
            decision = saveApi
              ? await saveApi.checkEditable(openedBytes, loaded.parsed)
              : { editable: false, reason: 'unsupported' }
            return decision
          })

          const getEditor = (editorOptions: Parameters<MountDocxEditor>[0]) => {
            if (!parts.mount || disposed || !decision?.editable) return Promise.resolve(null)
            if (mount) return mount
            container = editorOptions.container
            mount = parts
              .mount(editorOptions)
              .then((created) => {
                if (disposed) {
                  created.destroy()
                  return null
                }
                handle = created
                stopChange = created.onChange(() => {
                  revision++
                  host.markDirty(created.isDirty())
                  host.contentChanged()
                })
                return created
              })
              .catch((error: unknown) => {
                mount = null
                throw error
              })
            return mount
          }

          const build = async (): Promise<Uint8Array> => {
            if (!handle?.isDirty()) return persisted!
            const input = handle.getSaveInput()
            const output = await saveApi!.buildBytes(input, original!)
            await saveApi!.verify(output, input)
            return output
          }

          /** The document with edits not saved yet, for the pages; null when the saved file has them all. */
          const unsavedPageBytes = async (): Promise<Uint8Array | null> =>
            original && !saving && !disposed && handle?.isDirty() ? build() : null

          return {
            get editable() {
              return mayEdit && decision?.editable !== false
            },
            // Hidden only when the file cannot be read; edit protection and tracked changes
            // make the document read-only but keep the read-only AI.
            get aiAvailable() {
              return !unreadable && decision?.reason !== 'encrypted'
            },
            keepsAiChat: true,
            readAiSelection() {
              const stage = document.querySelector('.mobile-editor-stage')
              const text = stage ? selectedTextIn(stage) : ''
              return text ? { text } : null
            },
            async createAiRun(ctx) {
              const loaded = await parse.result
              if (disposed || !loaded || !('parsed' in loaded)) {
                throw new Error('The Word document could not be read')
              }
              const parsed = loaded.parsed
              const [
                { createReadOnlyDocSkill },
                { createDocxAiReader, docxEditorText, docxParsedText },
              ] = await Promise.all([import('../../ai/readOnlyDocSkill'), import('./docxAiText')])
              let fromFile: string | null = null
              let cached: { handle: DocxEditorHandle; revision: number; text: string } | null = null
              // The flow editor's document once it is mounted (it carries unsaved edits),
              // otherwise the parsed file the reader view shows.
              const text = () => {
                if (handle) {
                  if (cached?.handle === handle && cached.revision === revision) return cached.text
                  // getSaveInput() records the document a running save will mark as saved:
                  // never call it while a save is under way, or text typed meanwhile (an
                  // unfinished Korean composition does not bump `revision`) would be marked saved.
                  if (saving)
                    return cached?.handle === handle
                      ? cached.text
                      : (fromFile ??= docxParsedText(parsed))
                  const doc = (handle.getSaveInput() as { doc?: unknown }).doc
                  if (doc && typeof doc === 'object' && 'type' in doc) {
                    const current = docxEditorText(doc as Parameters<typeof docxEditorText>[0])
                    cached = { handle, revision, text: current }
                    return current
                  }
                }
                fromFile ??= docxParsedText(parsed)
                return fromFile
              }
              const skill = createReadOnlyDocSkill(createDocxAiReader(text), {
                id: 'docx-read-only',
                lang: () => ctx.getLang(),
              })
              return { skill }
            },
            Workspace(props) {
              return (
                <Suspense
                  fallback={
                    <EditorShell
                      {...props.frame}
                      mode="view"
                      canEdit={false}
                      quickActions={[]}
                      viewTools={[]}
                      onFitToWidth={() => {}}
                    >
                      <div className="m-docx-workspace">
                        <DocSkeleton
                          active
                          since={openedAt}
                          label={host.translate('checkRunning')}
                        />
                      </div>
                    </EditorShell>
                  }
                >
                  <ReadWorkspace
                    {...props}
                    openedAt={openedAt}
                    docKey={pageDocKey}
                    savedPageBytes={persisted !== original ? persisted : null}
                    unsavedPageBytes={unsavedPageBytes}
                    result={parse.result}
                    original={original}
                    getEditor={getEditor}
                    editorContainer={container}
                    Toolbar={mayEdit ? parts.Toolbar : null}
                    pickImage={pickImage}
                    editability={editability}
                    initialLocation={initialLocation}
                  />
                </Suspense>
              )
            },
            async share(doc) {
              try {
                const edited =
                  (doc.dirty || doc.isUntitled) && original
                    ? bytesToBase64(await build())
                    : undefined
                await client.shareFile({
                  sessionId: doc.session.sessionId,
                  suggestedName: doc.session.name,
                  ...(edited ? { mode: 'edited', bytesBase64: edited } : { mode: 'original' }),
                })
              } catch (error) {
                if (!(isMobileCommandError(error) && error.code === 'USER_CANCELLED')) throw error
              }
            },
            ...(mayEdit
              ? {
                  async save(doc, forceSaveAs) {
                    if (!decision?.editable || !original || saving) return false
                    saving = true
                    const started = revision
                    try {
                      const saved = await build()
                      const bytesBase64 = bytesToBase64(saved)
                      let target = doc.session
                      if (
                        forceSaveAs ||
                        doc.isUntitled ||
                        !doc.session.writable ||
                        doc.session.ephemeral
                      ) {
                        target = await client.saveAsFileBytes({
                          sessionId: doc.session.sessionId,
                          suggestedName: doc.session.name,
                          format: 'docx',
                          bytesBase64,
                        })
                      } else {
                        await client.saveFileBytes(doc.session.sessionId, bytesBase64)
                      }
                      persisted = saved
                      pageDocKey = target.docKey
                      const changed = started !== revision
                      if (!changed) handle?.markSaved()
                      host.updateSession({ session: target, dirty: changed, isUntitled: false })
                      return true
                    } catch (error) {
                      if (isMobileCommandError(error) && error.code === 'USER_CANCELLED')
                        return false
                      throw error
                    } finally {
                      saving = false
                    }
                  },
                }
              : {}),
            async writeRecovery(doc) {
              if (
                !original ||
                !parts.buildRecovery ||
                !handle?.isDirty() ||
                saving ||
                disposed ||
                !doc.dirty
              )
                return
              const started = revision
              const saved = await parts.buildRecovery(handle.getSaveInput(), original)
              if (disposed || saving || revision !== started || !handle?.isDirty()) return
              await client.recoveryWrite({
                docKey: doc.session.docKey,
                format: 'docx',
                title: doc.session.name,
                bytesBase64: bytesToBase64(saved),
              })
            },
            dispose() {
              disposed = true
              parse.dispose()
              stopChange?.()
              handle?.destroy()
              handle = null
              original = null
              persisted = null
            },
          }
        },
      }
    },
  }
}

export const docxEditorKind = createDocxEditorKind()
