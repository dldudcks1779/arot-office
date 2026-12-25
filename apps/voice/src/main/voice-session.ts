/**
 * The session of every voice note tab. The microphone belongs to the recorder,
 * which is a program of its own, so the page gets neither it nor the camera; and
 * the page loads nothing from outside the app.
 */
import { uiFontResponse } from '@genoffice/electron-utils/ui-font-response'
import { uiFontsDir } from '@genoffice/electron-utils/ui-fonts-dir'
import { RENDERER_SCHEME, resolveRendererFile } from '@genoffice/electron-utils/renderer-scheme'
import { pathToFileURL } from 'node:url'
import { app, net, session, type Session } from 'electron'

/** Kept on the disk for what the page remembers about itself, such as the width of a panel. */
const PARTITION = 'persist:ieum-voice'

/** Whatever Chromium may ask for in the name of a voice note tab. */
export const isAllowedVoicePermission = (permission: string): boolean =>
  permission === 'clipboard-sanitized-write'

/** The page's own files and sound, and what it makes itself. `devOrigin`: where a development run serves it. */
export function isAllowedVoiceRequest(url: string, devOrigin: string | null): boolean {
  let asked: URL
  try {
    asked = new URL(url)
  } catch {
    return false
  }
  if ([`${RENDERER_SCHEME}:`, 'data:', 'blob:', 'devtools:'].includes(asked.protocol)) return true
  if (devOrigin === null) return false
  return asked.host === new URL(devOrigin).host
}

let made: Session | null = null

export function voiceSession(
  rendererDir: string,
  sound: (request: Request) => Promise<Response | null>,
): Session {
  if (made) return made
  const ses = session.fromPartition(PARTITION)
  const fonts = uiFontsDir({
    isPackaged: app.isPackaged,
    getAppPath: () => app.getAppPath(),
    resourcesPath: process.resourcesPath ?? '',
  })
  const roots = new Map([['voice', rendererDir]])
  ses.protocol.handle(RENDERER_SCHEME, async (request) => {
    const special = (await uiFontResponse(request.url, fonts)) ?? (await sound(request))
    if (special) return special
    const file = resolveRendererFile(roots, request.url)
    if (!file) return new Response(null, { status: 404 })
    return net
      .fetch(pathToFileURL(file).toString())
      .catch(() => new Response(null, { status: 404 }))
  })
  const devUrl = process.env.VOICE_RENDERER_URL ?? null
  ses.webRequest.onBeforeRequest((details, callback) =>
    callback({ cancel: !isAllowedVoiceRequest(details.url, devUrl) }),
  )
  ses.setSpellCheckerEnabled(false)
  ses.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(isAllowedVoicePermission(permission)),
  )
  ses.setPermissionCheckHandler((_contents, permission) => isAllowedVoicePermission(permission))
  return (made = ses)
}
