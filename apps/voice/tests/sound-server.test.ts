import { draftOf } from '@genoffice/voice-note'
import { writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NoteDoc } from '../src/main/note-doc'
import { SoundServer } from '../src/main/sound-server'
import { Place } from './desk-helpers'

const SOUND = Array.from({ length: 200_000 }, (_, i) => String.fromCharCode(97 + (i % 23))).join('')

let place: Place
let server: SoundServer
let doc: NoteDoc
beforeEach(async () => {
  place = new Place()
  server = new SoundServer(place.tool, place.dir)
  doc = await place.open({ session: await place.recorded({ sound: SOUND.repeat(3) }) })
})
afterEach(() => place.remove())

const ask = (url: string, range?: string, method = 'GET') =>
  server.respond(new Request(url, { method, ...(range && { headers: { Range: range } }) }))

describe('the sound of a note', () => {
  it('comes in the ranges that are asked for, always to their end', async () => {
    const [sound] = server.addresses(doc)
    const size = SOUND.length * 3
    const all = (await ask(sound!.url!))!
    expect(all.status).toBe(200)
    expect(all.headers.get('content-type')).toBe('audio/ogg')
    expect(all.headers.get('accept-ranges')).toBe('bytes')
    expect(await all.text()).toBe(SOUND.repeat(3))

    const open = (await ask(sound!.url!, 'bytes=100-'))!
    expect(open.status).toBe(206)
    expect(open.headers.get('content-length')).toBe(String(size - 100))
    expect(open.headers.get('content-range')).toBe(`bytes 100-${size - 1}/${size}`)
    expect((await open.text()).slice(0, 5)).toBe(SOUND.slice(100, 105))

    expect(await (await ask(sound!.url!, 'bytes=3-6'))!.text()).toBe(SOUND.slice(3, 7))
    expect(await (await ask(sound!.url!, 'bytes=-4'))!.text()).toBe(SOUND.slice(-4))
    expect((await ask(sound!.url!, `bytes=${size}-`))!.status).toBe(416)
    const head = (await ask(sound!.url!, undefined, 'HEAD'))!
    expect([head.headers.get('content-length'), await head.text()]).toEqual([String(size), ''])
  })

  it('has an address that says nothing and leads nowhere else', async () => {
    const { url } = server.addresses(doc)[0]!
    expect(url).toMatch(/^genoffice-app:\/\/voice\/sound\/[0-9a-f-]{36}$/)
    for (const other of ['0', '../../note.json', encodeURIComponent(place.dir)]) {
      expect((await ask(`genoffice-app://voice/sound/${other}`))?.status ?? 404).toBe(404)
    }
    expect(await ask('genoffice-app://voice/index.html')).toBeNull()
    server.forget(doc)
    expect((await ask(url!))!.status).toBe(404)
  })

  it('plays on when the note is saved meanwhile', async () => {
    const before = server.addresses(doc)
    const reader = (await ask(before[0]!.url!))!.body!.getReader()
    const heard = [(await reader.read()).value!]
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    expect(server.addresses(doc)).toEqual(before)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      heard.push(value)
    }
    expect(Buffer.concat(heard).toString()).toBe(SOUND.repeat(3))
  })

  it('gets a header in front when it is an mp3', async () => {
    const session = await place.recorded({
      note: { kind: 'import', audio: [{ file: 'audio/0001.mp3', durationMs: 3_000 }] },
    })
    writeFileSync(place.folders.file(session, 'audio', '0001.mp3'), 'mp3 bytes')
    let made = 0
    place.tool.mp3Head = () => Promise.resolve(Buffer.from(`head${made++} `))
    const { url } = server.addresses(await place.open({ session }))[0]!
    const all = (await ask(url!))!
    expect(all.headers.get('content-type')).toBe('audio/mp4')
    expect(await all.text()).toBe('head0 mp3 bytes')
    expect(await (await ask(url!, 'bytes=4-8'))!.text()).toBe('0 mp3'.slice(0, 5))
  })
})
