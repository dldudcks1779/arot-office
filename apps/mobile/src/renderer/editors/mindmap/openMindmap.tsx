/**
 * Lazy-loaded open pipeline for `.xmind` files in mobile v2 track V1.
 *
 * Uses `@genoffice/xmind-engine` via PC's `open.ts` so the five open outcomes (`ok`,
 * `legacy-format`, `encrypted`, `unreadable`, `rejected`) match desktop behavior exactly.
 */
import { MobileCommandError } from '@genoffice/mobile-bridge/transport'
import {
  newMap,
  openCopiedMap,
  openMapBytes,
  type OpenNotices,
} from '../../../../../mindmap/src/renderer/document/open'
import type { DocumentSession } from '../../../../../mindmap/src/renderer/document/session'
import { translateMobile } from '../../i18n'
import type { EditorOpened, EditorOpenRequest } from '../editorKind'
import { base64ToBytes } from './bytes'
import { MindmapDocumentController } from './document'
import { MindmapWorkspace } from './MindmapWorkspace'
import { openFailureMessageKey } from './strings'

export async function openMindmapDocument(request: EditorOpenRequest): Promise<EditorOpened> {
  const lang = request.lang ?? 'ko'
  let session: DocumentSession
  let notices: OpenNotices = { preserved: 0, unknownTheme: false }
  let recovered = false

  if (request.recoveryBytesBase64) {
    const bytes = base64ToBytes(request.recoveryBytesBase64)
    const opened = await openCopiedMap({ bytes })
    if (opened.status !== 'ok') {
      const msgKey = openFailureMessageKey(opened.status)
      throw new MobileCommandError({
        code: opened.status === 'encrypted' ? 'PASSWORD_PROTECTED' : 'CORRUPT_CONTAINER',
        messageKey: `mobile.mindmap.${opened.status}`,
        detail: translateMobile(lang, msgKey),
      })
    }
    session = opened.session
    notices = opened.notices
    recovered = true
  } else if (request.isUntitled) {
    session = await newMap({
      sheetTitle: translateMobile(lang, 'mindmapSheetDefaultName', { n: 1 }),
      rootTitle: translateMobile(lang, 'mindmapCentralTopic'),
    })
  } else {
    const { bytesBase64 } = await request.client.readFileBytes(request.session.sessionId)
    const bytes = base64ToBytes(bytesBase64)
    if (bytes.byteLength === 0) {
      session = await newMap({
        sheetTitle: translateMobile(lang, 'mindmapSheetDefaultName', { n: 1 }),
        rootTitle: translateMobile(lang, 'mindmapCentralTopic'),
      })
    } else {
      const opened = await openMapBytes(bytes)
      if (opened.status !== 'ok') {
        const msgKey = openFailureMessageKey(opened.status)
        throw new MobileCommandError({
          code: opened.status === 'encrypted' ? 'PASSWORD_PROTECTED' : 'CORRUPT_CONTAINER',
          messageKey: `mobile.mindmap.${opened.status}`,
          detail: translateMobile(lang, msgKey),
        })
      }
      session = opened.session
      notices = opened.notices
    }
  }

  return {
    noticeKey: null,
    start(host) {
      const controller = new MindmapDocumentController(host, {
        session,
        notices,
        mobileSession: request.session,
        recovered,
      })
      const Workspace = (props: Parameters<typeof MindmapWorkspace>[0]['workspaceProps']) => (
        <MindmapWorkspace
          doc={controller}
          workspaceProps={props}
          initialLocation={request.initialLocation}
        />
      )
      return controller.toEditorDocument(Workspace)
    },
  }
}
