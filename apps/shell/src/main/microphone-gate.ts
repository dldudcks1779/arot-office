/**
 * No page opens the microphone unless its own session says it may. On a PC
 * the voice note's recorder, a program of its own, is what records; a page
 * asks only in an editor that sets its own answer (the video editor's
 * narration). Electron grants every request by default, and a Mac app that
 * may record would then let any document ask the system for the microphone.
 *
 * Every session gets this answer when it is made. An editor that sets its own
 * afterwards replaces it, which `session-created` allows: it is said before
 * `fromPartition` returns. Every other permission keeps Electron's default.
 */
import type { App, PermissionCheckHandlerHandlerDetails, Session } from 'electron'

/** Whether a page asks for sound from a microphone, or does not say for what. */
export function asksForMicrophone(permission: string, media: readonly string[]): boolean {
  return permission === 'media' && (media.length === 0 || media.includes('audio'))
}

export function refuseMicrophone(ses: Session): void {
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const { mediaTypes = [] } = details as { mediaTypes?: readonly string[] }
    callback(!asksForMicrophone(permission, mediaTypes))
  })
  ses.setPermissionCheckHandler(
    (_contents, permission, _origin, { mediaType }: PermissionCheckHandlerHandlerDetails) =>
      !asksForMicrophone(permission, mediaType && mediaType !== 'unknown' ? [mediaType] : []),
  )
}

/** Before the app is ready, so that the default session is one of them. */
export function refuseMicrophoneEverywhere(app: App): void {
  app.on('session-created', refuseMicrophone)
}
