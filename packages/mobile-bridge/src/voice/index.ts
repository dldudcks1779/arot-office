/**
 * Voice notes on phones: the recorder, the engine that writes notes down, and the
 * files of both. Sound never comes through here, except in small pieces that are
 * asked for. The Rust side is `apps/mobile/src-tauri/src/commands/voice*.rs`.
 */
import {
  invokeMobileCommand,
  isMobileCommandError,
  type MobileDocSession,
  type MobileTransport,
} from '../transport'

// ---- the recorder ---------------------------------------------------------------

export interface VoiceMicrophone {
  readonly id: string
  readonly name: string
}

export type RecorderNotice =
  | { readonly type: 'ask-after-break'; confirmFromMs: number; reason: string; lengthMs: number }
  | { readonly type: 'switched'; device: VoiceMicrophone }
  | {
      readonly type:
        | 'not-recording'
        | 'no-microphone'
        | 'microphone-not-allowed'
        | 'open-app'
        | 'no-sound'
        | 'no-speech'
        | 'paused-long'
        | 'disk-low'
        | 'cannot-write'
    }

export type RecorderNews =
  RecorderNotice | { readonly type: 'finished'; reason: string; complete: boolean }

export interface RecorderStatus {
  readonly state:
    'recording' | 'paused' | 'waiting-microphone' | 'waiting-user' | 'asking' | 'finished'
  readonly saving: boolean
  readonly durationMs: number
  readonly level: number
  readonly noSound: boolean
  /** While it gives no sound: those the person may `pick`. A recorder of 1.0.8 does not say. */
  readonly others?: readonly VoiceMicrophone[]
  /** What was picked. `silent`: it was tried, and gives nothing either. */
  readonly pick?: { readonly device: VoiceMicrophone; readonly silent: boolean } | null
  readonly microphone: VoiceMicrophone | null
  readonly openGap: { atMs: number; reason: string; since: string } | null
  readonly confirmFromMs: number | null
  /** Everything that is still true. */
  readonly notices: readonly RecorderNotice[]
}

export interface RecorderState {
  /** False: this phone, or this build, has no recorder, and nothing below means anything. */
  readonly available: boolean
  readonly session: string | null
  /** Null for a moment after a recording has begun. */
  readonly status: RecorderStatus | null
  /** A recording that stopped without an end. */
  readonly interrupted: string | null
  /** Taken by asking. */
  readonly news: readonly RecorderNews[]
  readonly permission: 'granted' | 'prompt' | 'denied'
  readonly microphones: readonly VoiceMicrophone[]
  /** Only while the meter is on. */
  readonly level: number | null
  readonly lowSpace: boolean
}

export type RecorderRequest =
  | { type: 'pause' | 'resume' | 'finish' }
  /** one of the status' `others` */
  | { type: 'pick'; device: string }
  | { type: 'keep-recording' | 'discard-and-finish'; confirmFromMs: number }

// ---- writing down ---------------------------------------------------------------

export interface HearNote {
  readonly session: string
  readonly redo: boolean
  readonly run: string
  readonly sounds: readonly {
    /** in the app's data */
    file: string
    startMs: number
    durationMs: number
    at?: number
    length?: number
    raw?: boolean
  }[]
  readonly durationMs: number
  readonly gaps: readonly number[]
  readonly language: string
  readonly fromMs: number
  /** Find out which voices are one person: before the words, or that and nothing else. */
  readonly alike?: 'first' | 'only'
}

export type HearEndedWhy =
  | 'done'
  | 'stopped'
  | 'hot'
  | 'memory'
  | 'time'
  | 'no-model'
  | 'model'
  | 'engine'
  | 'sound'
  | 'disk'
  | 'died'
  | 'no-wifi'
  | 'no-network'
  | 'damaged'

export interface HearingState {
  readonly available: boolean
  readonly current: {
    session: string
    redo: boolean
    step: 'voices' | 'words' | 'alike'
    atMs: number
    durationMs: number
  } | null
  readonly waiting: readonly { session: string; redo: boolean }[]
  /** It stands still for a recording, or because an iPhone app is not in front. */
  readonly resting: boolean
  readonly models: { ready: boolean; bytes: number; have: number }
  readonly fetch: { bytes: number; have: number; waiting: 'wifi' | 'network' | null } | null
  /** What has ended since the last question. Taken by asking. */
  readonly ended: readonly { session: string | null; redo: boolean; why: HearEndedWhy }[]
}

// ---- files ----------------------------------------------------------------------

export interface VoiceFolder {
  readonly name: string
  readonly createdMs: number
  readonly note: string | null
  readonly soundBytes: number
  /** Every file in `audio`, as `audio/<name>`. */
  readonly sounds: readonly { file: string; size: number }[]
  readonly finishedMs: number | null
}

export type VoiceFolderFile =
  'note.json' | 'notes.json' | 'draft.json' | 'session.json' | 'heard.json' | 'redo.json'

/** `folder`, `sound` and `text` are refused as `in-use` while somebody is at work there. */
export type VoiceFolderPart = 'folder' | 'sound' | 'text' | 'draft'

/** The copy of a note file that is read in place of the person's document. */
export interface NoteCopy {
  /** names the document, in this app */
  readonly key: string
  readonly name: string
  readonly file: string
  readonly size: number
  /** The document could not be written to its end: all of the note is only in this copy. */
  readonly behind: boolean
}

/** Opening an audio file: `copying` counts bytes, `reading` what was decoded. `whole` 0: unknown. */
export interface ImportState {
  readonly step: 'copying' | 'reading'
  readonly done: number
  readonly whole: number
}

/** Where a sound lies, and the part of it that is wanted, in its own time. */
export interface WantedSound {
  /** in the app's data */
  readonly file: string
  /** its place in a note file */
  readonly at?: number
  readonly length?: number
  readonly fromMs: number
  readonly toMs: number
}

/** At most this many bytes come at once. */
export const VOICE_PIECE_BYTES = 1 << 20

const base64Of = (bytes: Uint8Array): string => {
  let text = ''
  const some = 0x8000
  for (let at = 0; at < bytes.length; at += some) {
    text += String.fromCharCode(...bytes.subarray(at, at + some))
  }
  return btoa(text)
}

const bytesOf = (base64: string): Uint8Array => {
  const text = atob(base64)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

/** Why the recorder or the engine did not do it: their rejections are one word. */
export class VoiceRefusal extends Error {
  constructor(readonly word: string) {
    super(`voice: ${word}`)
    this.name = 'VoiceRefusal'
  }
}

async function ask<T>(
  transport: MobileTransport,
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await transport.invoke<T>(command, args)
  } catch (error) {
    throw new VoiceRefusal(typeof error === 'string' ? error : 'failed')
  }
}

/** The last part of the key a file command was refused with, like `inUse`, `gone` or `diskFull`. */
export const voiceFileTrouble = (error: unknown): string | null =>
  isMobileCommandError(error) && error.messageKey.startsWith('mobile.voice.')
    ? error.messageKey.slice('mobile.voice.'.length)
    : null

export type VoiceBridge = ReturnType<typeof voiceBridge>

export function voiceBridge(transport: MobileTransport) {
  const file = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
    invokeMobileCommand<T>(transport, command, args)
  return {
    // Both say only that there is something new to ask for.
    onRecorder: (heard: () => void): (() => void) => listenTo('ieum:voice-recorder', heard),
    onHearing: (heard: () => void): (() => void) => listenTo('ieum:voice-hearing', heard),

    recorder: () => ask<RecorderState>(transport, 'mobile_voice_state'),
    begin: (what: {
      session: string
      microphone?: string | null
      language?: string
      resume?: boolean
    }) => ask<null>(transport, 'mobile_voice_begin', { what }),
    send: (request: RecorderRequest) => ask<null>(transport, 'mobile_voice_send', { request }),
    recover: (session: string) => ask<unknown>(transport, 'mobile_voice_recover', { session }),
    meter: (on: boolean, microphone: string | null = null) =>
      ask<null>(transport, 'mobile_voice_meter', { on, microphone }),
    openSettings: () => ask<null>(transport, 'mobile_voice_open_settings'),

    hearing: () => ask<HearingState>(transport, 'mobile_voice_hear_state'),
    /** `fetch`: the person's leave to fetch what is missing. `language` is the app's. */
    hear: (note: HearNote | null, fetch: { wifiOnly: boolean } | null, language: string) =>
      ask<null>(transport, 'mobile_voice_hear', { note, fetch, language }),
    stopHearing: (session: string | null) =>
      ask<null>(transport, 'mobile_voice_hear_stop', { session }),
    removeModels: () => ask<null>(transport, 'mobile_voice_models_remove'),
    heard: (session: string, redo: boolean, from: number) =>
      ask<{ text: string; next: number; anew: boolean }>(transport, 'mobile_voice_heard', {
        session,
        redo,
        from,
      }),
    dropHeard: (session: string, redo: boolean) =>
      ask<null>(transport, 'mobile_voice_heard_drop', { session, redo }),
    /** `redo.json` becomes `heard.json`; refused with `in-use` while the engine holds the note. */
    adoptHeard: (session: string) => ask<null>(transport, 'mobile_voice_heard_adopt', { session }),

    folders: () => file<VoiceFolder[]>('mobile_voice_folders'),
    readFolder: (name: string, what: VoiceFolderFile) =>
      file<string | null>('mobile_voice_folder_read', { name, file: what }),
    writeFolder: (name: string, what: 'note.json' | 'notes.json' | 'draft.json', text: string) =>
      file<null>('mobile_voice_folder_write', { name, file: what, text }),
    removeFolder: (name: string, what: VoiceFolderPart) =>
      file<null>('mobile_voice_folder_remove', { name, what }),
    tidy: (keep: readonly string[]) => file<null>('mobile_voice_tidy', { keep }),

    noteNames: () => file<Record<string, string>>('mobile_voice_note_names'),
    openNote: (sessionId: string) => file<NoteCopy>('mobile_voice_note_open', { sessionId }),
    copyNote: (key: string) => file<NoteCopy>('mobile_voice_note_copy', { key }),
    noteExists: (key: string) => file<boolean>('mobile_voice_note_exists', { key }),
    compareNote: (key: string, copy: string) =>
      file<'same' | 'changed' | 'gone'>('mobile_voice_note_compare', { key, file: copy }),
    size: (path: string) => file<number>('mobile_voice_size', { file: path }),
    bytes: async (path: string, at: number, length: number) =>
      bytesOf(await file<string>('mobile_voice_bytes', { file: path, at, length })),
    checksum: (path: string, at: number, length: number) =>
      file<number>('mobile_voice_checksum', { file: path, at, length }),

    build: () => file<string>('mobile_voice_build'),
    addToBuild: (build: string, bytes: Uint8Array) =>
      file<null>('mobile_voice_build_add', { build, bytesBase64: base64Of(bytes) }),
    addPartToBuild: (build: string, path: string, at: number, length: number) =>
      file<number>('mobile_voice_build_add_part', { build, file: path, at, length }),
    /** Asks the person for an audio file and copies it to the folder, which is there. Null: none. */
    importSound: (session: string) =>
      ask<{ name: string; bytes: number } | null>(transport, 'mobile_voice_import', { session }),
    /** Reads it once to its end, and keeps it in a form that can be played and written down. */
    prepareSound: (session: string) =>
      ask<{ file: string; durationMs: number; damaged: boolean }>(
        transport,
        'mobile_voice_import_prepare',
        { session },
      ),
    importState: () => ask<ImportState>(transport, 'mobile_voice_import_state'),
    stopImport: (session: string) => ask<null>(transport, 'mobile_voice_import_stop', { session }),

    /** A piece of a sound as a whole WAV file: every phone can play that. */
    sound: async (wanted: WantedSound): Promise<Uint8Array<ArrayBuffer>> =>
      new Uint8Array(
        await ask<ArrayBuffer | readonly number[]>(transport, 'mobile_voice_sound', { ...wanted }),
      ),

    /** Hands it to another app; the build is used up by it. */
    shareBuild: (build: string, name: string) =>
      file<null>('mobile_voice_build_share', { build, name }),
    /** Null: the person backed out. The copy has no file yet. */
    pickPlace: (name: string) => file<NoteCopy | null>('mobile_voice_note_pick', { name }),
    writeNote: (key: string, build: string) =>
      file<NoteCopy>('mobile_voice_note_write', { key, build }),
    /** Goes on with what was being written when the app died. Gives those it cannot finish. */
    finishNotes: () => file<{ key: string; name: string }[]>('mobile_voice_note_finish'),
    /** The person has saved such a note somewhere else. */
    letGoNote: (key: string) => file<null>('mobile_voice_note_let_go', { key }),
    savedAs: (sessionId: string, key: string) =>
      file<MobileDocSession>('mobile_voice_note_saved_as', { sessionId, key }),
  }
}

function listenTo(event: string, heard: () => void): () => void {
  window.addEventListener(event, heard)
  return () => window.removeEventListener(event, heard)
}
