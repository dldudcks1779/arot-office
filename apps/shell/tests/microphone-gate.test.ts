import { EventEmitter } from 'node:events'
import type { App, Session } from 'electron'
import { describe, expect, it } from 'vitest'
import { refuseMicrophone, refuseMicrophoneEverywhere } from '../src/main/microphone-gate'

type Ask = (
  contents: null,
  permission: string,
  answer: (ok: boolean) => void,
  details: object,
) => void
type Check = (contents: null, permission: string, origin: string, details: object) => boolean

function fakeSession() {
  const set: { ask?: Ask; check?: Check } = {}
  const ses = {
    setPermissionRequestHandler: (handler: Ask) => void (set.ask = handler),
    setPermissionCheckHandler: (handler: Check) => void (set.check = handler),
  }
  const asks = (permission: string, details: object = {}): boolean => {
    let said: boolean | undefined
    set.ask!(null, permission, (ok) => void (said = ok), details)
    return said!
  }
  const checks = (permission: string, details: object = {}): boolean =>
    set.check!(null, permission, 'genoffice://docs', details)
  return { ses: ses as unknown as Session, asks, checks }
}

describe('the microphone in a session that does not say', () => {
  it('is refused to any page, with or without the kind of media named', () => {
    const { ses, asks, checks } = fakeSession()
    refuseMicrophone(ses)
    expect(asks('media', { mediaTypes: ['audio'] })).toBe(false)
    expect(asks('media', { mediaTypes: ['audio', 'video'] })).toBe(false)
    expect(asks('media', {})).toBe(false)
    expect(checks('media', { mediaType: 'audio' })).toBe(false)
    expect(checks('media', { mediaType: 'unknown' })).toBe(false)
  })

  it('leaves the rest as Electron would: a picture of the screen, the clipboard, full screen', () => {
    const { ses, asks, checks } = fakeSession()
    refuseMicrophone(ses)
    expect(asks('media', { mediaTypes: ['video'] })).toBe(true)
    expect(asks('display-capture')).toBe(true)
    expect(asks('clipboard-sanitized-write')).toBe(true)
    expect(asks('fullscreen')).toBe(true)
    expect(checks('media', { mediaType: 'video' })).toBe(true)
  })

  it('is refused in every session as it is made, the default one too', () => {
    const app = new EventEmitter()
    refuseMicrophoneEverywhere(app as unknown as App)
    const { ses, asks } = fakeSession()
    app.emit('session-created', ses)
    expect(asks('media', { mediaTypes: ['audio'] })).toBe(false)
  })
})
