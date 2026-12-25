/**
 * Pictures for the EPUB editor's AI panel: the shared generator
 * (`generateImageTool`, with the statuses of the process-wide subscription
 * service, like every other editor) and the way a picture's bytes get to the
 * open book. A generated picture is named by its address in the app's own
 * store, the only `file://` that is read here; nothing is fetched from the web.
 *
 * The channels are this editor's own (`epub:`); the shared `ai:*` and
 * subscription channels belong to the docs main and are never registered here.
 */
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import {
  abortMediaCalls,
  documentMediaRoots,
  generateImageTool,
  withMediaCallSignal,
} from '@genoffice/ai-search'
import { sharedSubscriptionStatuses } from '@genoffice/ai-provider/subscription'
import { registerAiJob } from '@genoffice/electron-utils/ai-activity'
import { aiRunRefusal } from '@genoffice/electron-utils/ai-run-guard'
import { aiFeaturesOn } from '@genoffice/electron-utils/app-choice'
import { readGeneratedImage } from '@genoffice/electron-utils/generated-images'
import { EPUB_CHANNELS, type EpubAddPictureResult, type EpubGeneratedImage } from '../shared/ipc'
import type { EpubBookSession } from './book-session'
import { AI_OFF_FALLBACK } from './screen-ai-jobs'

export interface EpubImageIpcOptions {
  /** the book file this view has open; null while it has none */
  filePathOf(webContentsId: number): string | null
  /** the view's open book when it may be written to */
  sessionOf(webContentsId: number): Pick<EpubBookSession, 'addPicture'> | null
}

/** Registers the two picture channels. Called once, with the editor's other channels. */
export function registerEpubImageIpc(options: EpubImageIpcOptions): void {
  ipcMain.handle(
    EPUB_CHANNELS.aiGenerateImage,
    async (
      { sender },
      op: { prompt?: unknown; aspectRatio?: unknown; model?: unknown },
    ): Promise<EpubGeneratedImage> => {
      if (!aiFeaturesOn()) {
        const refusal = aiRunRefusal({ senderId: sender.id, provider: '', model: '' })
        return { error: refusal ?? AI_OFF_FALLBACK }
      }
      // the model the user named, as given: the shared tool decides whether the route offers it
      const model = typeof op?.model === 'string' ? op.model.trim() : ''
      const done = registerAiJob({ kind: 'chat', stop: () => abortMediaCalls(sender.id) })
      try {
        // ends with its tab, or when the tab's AI run is stopped
        return await withMediaCallSignal(sender, (signal) =>
          generateImageTool(
            join(app.getPath('userData'), 'ai-settings.json'),
            {
              prompt: String(op?.prompt ?? ''),
              ...(op?.aspectRatio ? { aspectRatio: String(op.aspectRatio) } : {}),
              ...(model ? { model } : {}),
            },
            {
              mediaRoots: documentMediaRoots(options.filePathOf(sender.id), null),
              context: { path: 'screen', statuses: sharedSubscriptionStatuses() },
              signal,
            },
          ),
        )
      } finally {
        done()
      }
    },
  )

  ipcMain.handle(EPUB_CHANNELS.addPicture, ({ sender }, source: unknown): EpubAddPictureResult => {
    const session = options.sessionOf(sender.id)
    if (!session) return { ok: false, error: 'not-open' }
    const { generatedUrl, bytes } = (source ?? {}) as Record<string, unknown>
    if (typeof generatedUrl === 'string') {
      const made = readGeneratedImage(generatedUrl)
      return made
        ? session.addPicture(new Uint8Array(made.bytes))
        : { ok: false, error: 'invalid-request', message: 'the made picture could not be read' }
    }
    return bytes instanceof Uint8Array
      ? session.addPicture(new Uint8Array(bytes))
      : { ok: false, error: 'invalid-request', message: 'no picture was given' }
  })
}
