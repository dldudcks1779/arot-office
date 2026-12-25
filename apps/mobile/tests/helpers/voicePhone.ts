/**
 * A phone in memory for voice notes: the recorder, the engine, the work folders and the documents,
 * with the answers of `src-tauri/src/commands/voice*.rs`. The rest of the app gets what an empty
 * phone says.
 */
import {
  heardLine,
  type HeardRecord,
  type HeardStart,
  type HeardText,
  type HeardVoices,
} from '@genoffice/voice-note'
import type {
  HearEndedWhy,
  HearingState,
  HearNote,
  ImportState,
  RecorderNews,
  RecorderNotice,
  RecorderRequest,
  RecorderState,
  RecorderStatus,
  WantedSound,
} from '@genoffice/mobile-bridge/voice'
import type { MobileAppPrefs, MobileTransport } from '@genoffice/mobile-bridge/transport'

type Bytes = Uint8Array<ArrayBuffer>

const bytesOf = (base64: string): Bytes => new Uint8Array(Buffer.from(base64, 'base64'))
const base64Of = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crcOf(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of bytes) c = TABLE[(c ^ byte) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const refusal = (word: string) => ({
  code: 'INVALID_ARGUMENT',
  messageKey: `mobile.voice.${word}`,
})

export const SAID: readonly HeardRecord[] = [
  {
    kind: 'voices',
    stretches: [
      { voice: 1, startMs: 0, endMs: 5_000 },
      { voice: 2, startMs: 5_000, endMs: 10_000 },
    ],
  } satisfies HeardVoices,
  {
    kind: 'piece',
    startMs: 0,
    endMs: 10_000,
    text: '시작합시다. 좋습니다.',
    words: [
      { text: '시작합시다.', startMs: 0, endMs: 4_900 },
      { text: '좋습니다.', startMs: 5_000, endMs: 9_900 },
    ],
  } satisfies HeardText,
]

/** A whole WAV file of this length, with nothing to hear in it. */
function waveOf(lengthMs: number): ArrayBuffer {
  const rate = 8_000
  const bytes = Math.round((lengthMs * rate) / 1_000) * 2
  const file = new DataView(new ArrayBuffer(44 + bytes))
  const word = (at: number, text: string) =>
    [...text].forEach((letter, i) => file.setUint8(at + i, letter.charCodeAt(0)))
  word(0, 'RIFF')
  file.setUint32(4, 36 + bytes, true)
  word(8, 'WAVEfmt ')
  file.setUint32(16, 16, true)
  file.setUint16(20, 1, true)
  file.setUint16(22, 1, true)
  file.setUint32(24, rate, true)
  file.setUint32(28, rate * 2, true)
  file.setUint16(32, 2, true)
  file.setUint16(34, 16, true)
  word(36, 'data')
  file.setUint32(40, bytes, true)
  return file.buffer
}

const MODEL = { file: 'm.gguf', sha256: 'aa' }

export class VoicePhone {
  platform: 'android' | 'ios' = 'android'
  /** Every file of the app, by its place in the app's data. */
  readonly files = new Map<string, Bytes>()
  /** The person's documents, by key. */
  readonly documents = new Map<string, { name: string; bytes: Bytes | null }>()
  readonly calls: { command: string; args: Record<string, unknown> }[] = []
  readonly shared: { name: string; bytes: Bytes }[] = []
  /** Where the next "save as" goes; null: the person backs out. */
  place: string | null = 'saved'
  /**
   * What happens when a document is written: the app dies with the document cut short, or it stays
   * cut short because not even the old one can be put back.
   */
  writing: 'well' | 'dies' | 'cut-short' = 'well'
  /** `voice/unwritten.json`: documents that were cut short, and all that they were to be. */
  readonly unwritten = new Map<string, Bytes>()
  /** Commands that are refused, with the word they are refused with. */
  readonly refuse = new Map<string, string>()

  // the recorder
  session: string | null = null
  status: RecorderStatus | null = null
  interrupted: string | null = null
  permission: RecorderState['permission'] = 'granted'
  news: RecorderNews[] = []
  level = 0.2
  metering = false
  lowSpace = false

  // opening an audio file
  /** The name of the file that is chosen next; null: the person backs out. */
  picks: string | null = '면담.m4a'
  importing: ImportState = { step: 'copying', done: 0, whole: 0 }
  /** While this is set the picker stays open; calling it closes it. */
  choosing: Promise<void> | null = null
  reading: {
    session: string
    done: (damaged?: boolean) => void
    fail: (word: string) => void
  } | null = null

  // the engine
  hears = true
  models = { ready: true, bytes: 495_000_000, have: 495_000_000 }
  fetch: HearingState['fetch'] = null
  hearing: HearNote | null = null
  resting = false
  step: 'voices' | 'words' = 'voices'
  atMs = 0
  ended: { session: string | null; redo: boolean; why: HearEndedWhy }[] = []
  readonly asked: { note: HearNote | null; fetch: { wifiOnly: boolean } | null }[] = []

  private made = 0
  /** `voice/places.json`: the documents the app has seen. They may be gone, or be empty ones by now. */
  readonly places = new Set<string>()
  /** The copy the app still has of a document that was cut short under its eyes. */
  private readonly cutFrom = new Map<string, string>()

  // ---- what happens on the phone -----------------------------------------------------

  private tell(what: 'recorder' | 'hearing'): void {
    window.dispatchEvent(new Event(`ieum:voice-${what}`))
  }

  /** Time goes by while it records. */
  record(durationMs: number, change: Partial<RecorderStatus> = {}): void {
    if (!this.status) throw new Error('nothing is recorded')
    this.status = { ...this.status, durationMs, level: this.level, ...change }
    this.tell('recorder')
  }

  /** The recorder has ended, whoever asked for it. */
  finish(reason = 'person'): void {
    const { session, status } = this
    if (!session || !status) throw new Error('nothing is recorded')
    this.leave(session, 'finished', status.durationMs, reason)
    this.session = this.status = null
    this.news.push({ type: 'finished', reason, complete: true })
    this.tell('recorder')
  }

  /** The recorder has something to tell. All but a change of microphone stand until they are over. */
  notify(notice: RecorderNotice): void {
    if (!this.status) throw new Error('nothing is recorded')
    this.news.push(notice)
    const others = this.status.notices.filter(({ type }) => type !== notice.type)
    const notices = notice.type === 'switched' ? others : [...others, notice]
    this.record(this.status.durationMs, { notices })
  }

  /** The recorder died and will not come back by itself. */
  breakOff(): void {
    const { session, status } = this
    if (!session || !status) throw new Error('nothing is recorded')
    this.leave(session, 'recording', status.durationMs)
    this.session = this.status = null
    this.interrupted = session
    this.tell('recorder')
  }

  private leave(session: string, state: string, durationMs: number, reason = 'person'): void {
    const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs }]
    this.put(`${session}/session.json`, {
      version: 1,
      state,
      startedAt: '2026-12-21T05:30:00.000Z',
      durationMs,
      audio: durationMs > 0 ? audio : [],
      gaps: [],
      finishReason: reason,
    })
    const sound = new Uint8Array(durationMs > 0 ? 10_000 : 100).map((_, i) => (i * 7) % 251)
    this.files.set(`voice/sessions/${session}/audio/0001.opus`, sound)
  }

  /** What the engine writes, in the order it comes. Ends with `why` unless that is null. */
  hear(records: readonly HeardRecord[], why: HearEndedWhy | null = 'done'): void {
    const note = this.hearing
    if (!note) throw new Error('nothing is written down')
    const file = `voice/sessions/${note.session}/${note.redo ? 'redo' : 'heard'}.json`
    const before = this.files.get(file)
    const models = { transcribe: MODEL, diarize: MODEL }
    const start: HeardStart = {
      kind: 'start',
      version: 1,
      run: note.run,
      fromMs: note.fromMs,
      models,
    }
    const text = [...(before ? [] : [start]), ...records].map(heardLine).join('')
    this.files.set(
      file,
      new Uint8Array(Buffer.concat([before ?? new Uint8Array(0), Buffer.from(text)])),
    )
    if (records.some(({ kind }) => kind === 'voices')) this.step = 'words'
    if (why !== null) this.endHearing(why)
    this.tell('hearing')
  }

  endHearing(why: HearEndedWhy): void {
    const note = this.hearing
    if (!note) return
    this.hearing = null
    this.ended.push({ session: note.session, redo: note.redo, why })
    this.tell('hearing')
  }

  // ---- what lies there ---------------------------------------------------------------

  private put(file: string, value: unknown): void {
    const bytes = new Uint8Array(Buffer.from(JSON.stringify(value)))
    this.files.set(`voice/sessions/${file}`, bytes)
  }
  private text(file: string): string | null {
    const bytes = this.files.get(file)
    return bytes ? Buffer.from(bytes).toString('utf8') : null
  }
  json<T>(file: string): T | null {
    const text = this.text(`voice/sessions/${file}`)
    return text === null ? null : (JSON.parse(text) as T)
  }
  get folders(): string[] {
    const names = [...this.files.keys()].map((path) => /^voice\/sessions\/([^/]+)/.exec(path)?.[1])
    return [...new Set(names)].filter((name) => name !== undefined)
  }
  private soundBytes(name: string): number {
    const sounds = [...this.files].filter(([path]) =>
      path.startsWith(`voice/sessions/${name}/audio/`),
    )
    return sounds.reduce((sum, [, { length }]) => sum + length, 0)
  }
  private drop(start: string): void {
    for (const path of [...this.files.keys()]) if (path.startsWith(start)) this.files.delete(path)
  }
  /** Goes on with a document that was cut short, when its place takes it. */
  private finishNote(key: string): boolean {
    const whole = this.unwritten.get(key)
    if (whole && this.writing === 'well') {
      this.documents.get(key)!.bytes = whole
      this.unwritten.delete(key)
    }
    return !this.unwritten.has(key)
  }
  private copyOf(key: string) {
    if (!this.finishNote(key)) {
      const bytes = this.unwritten.get(key)!
      const file = `voice/open/${++this.made}.voicenote`
      this.files.set(file, bytes)
      const { name } = this.documents.get(key)!
      return { key, name, file, size: bytes.length, behind: true }
    }
    const document = this.documents.get(key)
    if (!document || (!document.bytes && !this.places.has(key))) throw refusal('gone')
    this.places.add(key)
    // One that was just picked is there, and empty.
    const bytes = document.bytes ?? new Uint8Array(0)
    const file = `voice/open/${++this.made}.voicenote`
    this.files.set(file, bytes)
    return { key, name: document.name, file, size: bytes.length, behind: false }
  }

  // ---- the commands ------------------------------------------------------------------

  private answer(command: string, args: Record<string, unknown>): unknown {
    const word = this.refuse.get(command)
    if (word !== undefined) throw /_note_|_build/.test(command) ? refusal(word) : word
    const file = args.file as string
    switch (command) {
      case 'mobile_voice_state': {
        const { session, status, interrupted, news, permission, metering, level, lowSpace } = this
        this.news = []
        const microphones = [{ id: 'phone', name: '휴대폰 마이크' }]
        return {
          available: true,
          session,
          status,
          interrupted,
          news,
          permission,
          microphones,
          level: metering ? level : null,
          lowSpace,
        } satisfies RecorderState
      }
      case 'mobile_voice_begin': {
        const { session, resume } = args.what as { session: string; resume?: boolean }
        if (resume) {
          const { state } = this.json<{ state: string }>(`${session}/session.json`) ?? {}
          if (state === 'finished') throw 'closed'
          this.interrupted = null
        }
        this.session = session
        this.metering = false
        this.status = {
          state: 'recording',
          saving: false,
          durationMs: resume ? 4_000 : 0,
          level: 0,
          noSound: false,
          microphone: { id: 'phone', name: '휴대폰 마이크' },
          openGap: null,
          confirmFromMs: null,
          notices: [],
        }
        return null
      }
      case 'mobile_voice_send': {
        const request = args.request as RecorderRequest
        if (!this.status) throw 'not-recording'
        if (request.type === 'finish') this.finish()
        else if (request.type === 'pause') this.record(this.status.durationMs, { state: 'paused' })
        else if (request.type === 'resume') {
          this.record(this.status.durationMs, { state: 'recording' })
        } else if (request.type === 'pick') {
          // The one in use goes on until this one is heard.
          const device = this.status.others!.find(({ id }) => id === request.device)!
          this.record(this.status.durationMs, { pick: { device, silent: false } })
        } else if (request.type === 'keep-recording') {
          this.record(this.status.durationMs, { confirmFromMs: null, notices: [] })
        } else if (request.type === 'discard-and-finish') {
          this.status = { ...this.status, durationMs: request.confirmFromMs }
          this.finish()
        }
        return null
      }
      case 'mobile_voice_recover': {
        const session = args.session as string
        if (session === this.session) throw 'in-use'
        if (session === this.interrupted) this.interrupted = null
        const found = this.json<Record<string, unknown>>(`${session}/session.json`)
        if (!found) throw 'failed'
        const ended = { ...found, state: 'finished' }
        this.put(`${session}/session.json`, ended)
        return ended
      }
      case 'mobile_voice_meter':
        this.metering = args.on as boolean
        return null

      case 'mobile_voice_hear_state': {
        const { ended, hearing, resting, models, fetch, hears, step, atMs } = this
        this.ended = []
        const waits = hearing !== null && !models.ready
        const of = (note: HearNote) => ({ session: note.session, redo: note.redo })
        return {
          available: hears,
          current:
            hearing && !waits
              ? { ...of(hearing), step, atMs, durationMs: hearing.durationMs }
              : null,
          waiting: hearing && waits ? [of(hearing)] : [],
          resting,
          models,
          fetch,
          ended,
        } satisfies HearingState
      }
      case 'mobile_voice_hear': {
        const note = args.note as HearNote | null
        const fetch = args.fetch as { wifiOnly: boolean } | null
        this.asked.push({ note, fetch })
        if (!this.models.ready && !fetch) throw 'no-model'
        // It reads them itself, so a place that only the app knows is of no use to it.
        if (note?.sounds.some(({ file }) => !this.files.has(file))) throw 'sound'
        if (!this.models.ready) this.fetch = { bytes: 0, have: 0, waiting: null }
        this.hearing = note
        this.step = 'voices'
        this.atMs = 0
        return null
      }
      case 'mobile_voice_hear_stop':
        if (this.hearing && [null, this.hearing.session].includes(args.session as string | null)) {
          this.fetch = null
          this.endHearing('stopped')
        }
        return null
      case 'mobile_voice_models_remove':
        this.models = { ...this.models, ready: false, have: 0 }
        return null
      case 'mobile_voice_heard': {
        const { session, redo, from } = args as { session: string; redo: boolean; from: number }
        const text = this.text(`voice/sessions/${session}/${redo ? 'redo' : 'heard'}.json`) ?? ''
        const bytes = Buffer.from(text)
        const anew = bytes.length < from
        return {
          text: bytes.subarray(anew ? 0 : from).toString('utf8'),
          next: bytes.length,
          anew,
        }
      }
      case 'mobile_voice_heard_drop': {
        const { session, redo } = args as { session: string; redo: boolean }
        if (this.hearing?.session === session) throw 'in-use'
        this.files.delete(`voice/sessions/${session}/${redo ? 'redo' : 'heard'}.json`)
        return null
      }
      case 'mobile_voice_heard_adopt': {
        const { session } = args as { session: string }
        if (this.hearing?.session === session) throw 'in-use'
        const folder = `voice/sessions/${session}`
        const redo = this.files.get(`${folder}/redo.json`)
        if (!redo) throw 'disk'
        this.files.set(`${folder}/heard.json`, redo)
        this.files.delete(`${folder}/redo.json`)
        return null
      }

      case 'mobile_voice_folders':
        return this.folders.map((name) => {
          const session = this.json<{ state: string; durationMs: number }>(`${name}/session.json`)
          return {
            name,
            createdMs: 1,
            note: this.text(`voice/sessions/${name}/note.json`),
            soundBytes: this.soundBytes(name),
            sounds: [...this.files]
              .filter(([path]) => path.startsWith(`voice/sessions/${name}/audio/`))
              .map(([path, { length }]) => ({
                file: path.split('/').slice(3).join('/'),
                size: length,
              }))
              .sort((a, b) => a.file.localeCompare(b.file)),
            finishedMs: session?.state === 'finished' ? session.durationMs : null,
          }
        })
      case 'mobile_voice_folder_read':
        return this.text(`voice/sessions/${args.name as string}/${file}`)
      case 'mobile_voice_folder_write':
        this.put(`${args.name as string}/${file}`, JSON.parse(args.text as string))
        return null
      case 'mobile_voice_folder_remove': {
        const { name, what } = args as { name: string; what: string }
        const dir = `voice/sessions/${name}/`
        if (what === 'draft') this.files.delete(`${dir}draft.json`)
        else if ([this.session, this.hearing?.session].includes(name)) throw refusal('inUse')
        else if (what === 'sound') {
          for (const part of ['audio/', 'session.json', 'notes.json']) this.drop(dir + part)
        } else if (what === 'folder' || this.soundBytes(name) === 0) this.drop(dir)
        return null
      }
      case 'mobile_voice_tidy':
        for (const path of [...this.files.keys()]) {
          const isCopy = path.startsWith('voice/open/')
          if (isCopy && !(args.keep as string[]).includes(path)) this.files.delete(path)
        }
        return null

      case 'mobile_voice_note_names':
        return Object.fromEntries([...this.documents].map(([key, { name }]) => [key, name]))
      case 'mobile_voice_note_open':
        return this.copyOf((args.sessionId as string).replace(/^of-/, ''))
      case 'mobile_voice_note_copy':
        return this.copyOf(args.key as string)
      case 'mobile_voice_note_exists':
        return this.documents.has(args.key as string) && this.places.has(args.key as string)
      case 'mobile_voice_note_compare': {
        const key = args.key as string
        const there = this.unwritten.get(key) ?? this.documents.get(key)?.bytes
        if (!there) return 'gone'
        if (this.cutFrom.get(key) === file) return 'same'
        return Buffer.from(there).equals(Buffer.from(this.files.get(file)!)) ? 'same' : 'changed'
      }
      case 'mobile_voice_size':
        return this.files.get(file)!.length
      case 'mobile_voice_bytes': {
        const { at, length } = args as { at: number; length: number }
        return base64Of(this.files.get(file)!.slice(at, at + length))
      }
      case 'mobile_voice_checksum': {
        const { at, length } = args as { at: number; length: number }
        return crcOf(this.files.get(file)!.slice(at, at + length))
      }
      case 'mobile_voice_import': {
        const session = args.session as string
        if (this.choosing) return this.choosing.then(() => this.answer(command, args))
        if (!this.json(`${session}/note.json`)) throw 'gone'
        if (!this.picks) return null
        this.files.set(`voice/sessions/${session}/audio/picked`, new Uint8Array(6_000).fill(7))
        return { name: this.picks, bytes: 6_000 }
      }
      case 'mobile_voice_import_prepare': {
        const session = args.session as string
        return new Promise((done, fail) => {
          this.reading = {
            session,
            done: (damaged = false) => {
              const dir = `voice/sessions/${session}/audio/`
              this.files.set(`${dir}0001.m4a`, this.files.get(`${dir}picked`)!)
              this.files.delete(`${dir}picked`)
              this.reading = null
              done({ file: 'audio/0001.m4a', durationMs: 10_000, damaged })
            },
            fail: (word) => {
              this.reading = null
              fail(word)
            },
          }
        })
      }
      case 'mobile_voice_import_state':
        return this.importing
      case 'mobile_voice_import_stop':
        this.reading?.fail('stopped')
        return null
      case 'mobile_voice_sound': {
        const { at = 0, length, fromMs, toMs } = args as unknown as WantedSound
        const sound = this.files
          .get(file)
          ?.slice(at, length === undefined ? undefined : at + length)
        if (!sound) throw 'gone'
        if (toMs <= fromMs) throw 'not-a-sound'
        return waveOf(toMs - fromMs)
      }
      case 'mobile_voice_build': {
        const build = `voice/build/${++this.made}.voicenote`
        this.files.set(build, new Uint8Array(0))
        return build
      }
      case 'mobile_voice_build_add':
      case 'mobile_voice_build_add_part': {
        const { build, at, length } = args as { build: string; at: number; length: number }
        const more = command.endsWith('part')
          ? this.files.get(file)!.slice(at, at + length)
          : bytesOf(args.bytesBase64 as string)
        this.files.set(build, new Uint8Array(Buffer.concat([this.files.get(build)!, more])))
        return command.endsWith('part') ? crcOf(more) : null
      }
      case 'mobile_voice_build_share': {
        const { build, name } = args as { build: string; name: string }
        this.shared.push({ name, bytes: this.files.get(build)! })
        this.files.delete(build)
        return null
      }
      case 'mobile_voice_note_pick': {
        if (this.place === null) return null
        const name = args.name as string
        this.documents.set(this.place, { name, bytes: null })
        return { key: this.place, name, file: '', size: 0, behind: false }
      }
      case 'mobile_voice_note_write': {
        const { key, build } = args as { key: string; build: string }
        const { name } = this.documents.get(key)!
        const bytes = this.files.get(build)!
        this.files.delete(build)
        if (this.writing !== 'well' && this.documents.get(key)!.bytes) {
          this.unwritten.set(key, bytes)
          this.documents.set(key, { name, bytes: bytes.slice(0, 5_000) })
          if (this.writing === 'dies') return new Promise(() => {})
          const last = [...this.files.keys()].filter((path) => path.startsWith('voice/open/')).pop()
          this.cutFrom.set(key, last!)
          throw refusal('cutShort')
        }
        this.documents.set(key, { name, bytes })
        this.unwritten.delete(key)
        this.cutFrom.delete(key)
        return this.copyOf(key)
      }
      case 'mobile_voice_note_finish':
        return [...this.unwritten.keys()]
          .filter((key) => !this.finishNote(key))
          .map((key) => ({ key, name: this.documents.get(key)!.name }))
      case 'mobile_voice_note_let_go':
        this.unwritten.delete(args.key as string)
        return null
      case 'mobile_voice_note_saved_as':
        return this.sessionOf(args.key as string)
      default:
        return undefined
    }
  }

  sessionOf(key: string) {
    const name = this.documents.get(key)?.name ?? 'Untitled.voicenote'
    const there = this.documents.has(key)
    return {
      sessionId: there ? `of-${key}` : `untitled-${++this.made}`,
      docKey: key,
      name,
      ext: 'voicenote',
      format: 'voicenote',
      writable: there,
      ephemeral: false,
      ...(there && { uriHint: 'content' }),
    }
  }

  prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: false,
  }

  private rest(command: string): unknown {
    switch (command) {
      case 'mobile_get_app_prefs':
      case 'mobile_set_app_prefs':
        return this.prefs
      case 'mobile_get_ai_settings':
      case 'mobile_set_ai_settings':
        return {
          selectedProvider: 'auto',
          modelByProvider: {},
          configuredProviders: {},
          chatgptVisible: false,
          subscriptionNoticeVersion: 0,
        }
      case 'mobile_chatgpt_status':
        return { state: 'hidden' }
      case 'mobile_app_info':
      case 'mobile_home_app_info':
        return { version: '1.0.0', platform: this.platform, osVersion: '15' }
      case 'mobile_list_recent_docs':
        return [...this.documents].flatMap(([key, { name, bytes }]) =>
          bytes
            ? [{ id: key, docKey: key, name, format: 'voicenote', openedAt: 1, writable: true }]
            : [],
        )
      case 'mobile_recovery_list':
      case 'mobile_hwp_backup_list':
        return []
      case 'mobile_consume_pending_open_intent':
        return null
      case 'mobile_create_untitled_session':
        return this.sessionOf(`new-${this.made}`)
      default:
        return { ok: true }
    }
  }

  readonly transport: MobileTransport = {
    invoke: async <T>(command: string, args: Record<string, unknown> = {}): Promise<T> => {
      this.calls.push({ command, args })
      if (command === 'mobile_open_recent_doc') return this.sessionOf(args.id as string) as T
      const answer = this.answer(command, args)
      return (answer === undefined ? this.rest(command) : answer) as T
    },
    listen: async () => () => {},
  }
}
