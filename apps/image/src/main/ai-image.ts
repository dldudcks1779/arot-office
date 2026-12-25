/** The image model's work on the open picture: the app's one generator, on the route the user chose. */
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { abortMediaCalls, generateImageTool, withMediaCallSignal } from '@genoffice/ai-search'
import { sharedSubscriptionStatuses } from '@genoffice/ai-provider/subscription'
import { registerAiJob } from '@genoffice/electron-utils/ai-activity'
import { aiRunRefusal } from '@genoffice/electron-utils/ai-run-guard'
import { aiFeaturesOn } from '@genoffice/electron-utils/app-choice'
import { fetchImageBytes } from '@genoffice/electron-utils/fetch-image-bytes'
import { AI_CHANNELS, type GenerateImageRequest, type GenerateImageResult } from '../shared/ai-api'

export function registerGenerateImageIpc(): void {
  ipcMain.handle(
    AI_CHANNELS.generateImage,
    async ({ sender }, request: GenerateImageRequest): Promise<GenerateImageResult> => {
      if (!aiFeaturesOn()) {
        const refusal = aiRunRefusal({ senderId: sender.id, provider: '', model: '' })
        return { ok: false, error: refusal ?? 'AI features are turned off in Settings.' }
      }
      // the page only sends the open picture itself: no address, no path
      const reference = String(request?.reference ?? '')
      if (!/^data:image\/(jpeg|png);base64,/.test(reference)) {
        return { ok: false, error: 'the picture to work from is missing' }
      }
      const done = registerAiJob({ kind: 'chat', stop: () => abortMediaCalls(sender.id) })
      try {
        const made = await withMediaCallSignal(sender, (signal) =>
          generateImageTool(
            join(app.getPath('userData'), 'ai-settings.json'),
            {
              prompt: String(request.prompt ?? ''),
              aspectRatio: String(request.aspectRatio ?? ''),
              transparentBackground: request.transparent === true,
              referenceImageUrls: [reference],
            },
            { context: { path: 'screen', statuses: sharedSubscriptionStatuses() }, signal },
          ),
        )
        const picture = made.url ? await fetchImageBytes(made.url) : null
        if (!picture) return { ok: false, error: made.error ?? 'the picture could not be read' }
        return {
          ok: true,
          bytes: new Uint8Array(Buffer.from(picture.base64, 'base64')),
          ...(made.note ? { note: made.note } : {}),
        }
      } finally {
        done()
      }
    },
  )
}
