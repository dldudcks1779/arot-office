import type { EditorOpened, EditorOpenRequest } from '../editorKind'
import { createVoiceAiRun, selectedInNote, voiceAiStart } from './ai/voiceAi'
import { VoiceDocument } from './document'
import { setVoiceLanguage, voiceService } from './host/service'
import { VoiceWorkspace } from './VoiceWorkspace'

/** Opening shows the screen at once: what it shows is looked up behind it. */
export async function openVoiceNote(request: EditorOpenRequest): Promise<EditorOpened> {
  const { session, client, isUntitled, lang } = request
  if (lang) setVoiceLanguage(lang)
  const service = voiceService(client.transport)
  // Taken now, so that a switch the person calls off does not leave it for the next note.
  const { next } = service
  service.next = null
  return {
    noticeKey: null,
    start(host) {
      const doc = new VoiceDocument(service, host, session, isUntitled)
      void doc.begin(async () =>
        isUntitled ? next : { path: await service.files.open(session.sessionId) },
      )
      return {
        opensInView: true,
        Workspace: (props) => <VoiceWorkspace doc={doc} {...props} />,
        save: (_active, forceSaveAs) => doc.save(forceSaveAs),
        share: () => Promise.resolve(doc.askToShare()),
        aiStart: voiceAiStart(doc),
        keepsAiChat: true,
        readAiSelection: selectedInNote,
        createAiRun: (ctx) => Promise.resolve(createVoiceAiRun(doc, ctx)),
        dropRecovery: () => doc.dropChanges(),
        dispose: () => doc.dispose(),
      }
    },
  }
}
