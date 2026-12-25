/** Channels and shapes between the main process part of voice notes and its page. All names start with `voice:`. */
import type { Lang } from '@genoffice/i18n'
import type { SpeechErrorCode } from '@genoffice/speech'
import type {
  Heard,
  HeardRecord,
  NoteHearing,
  NoteItem,
  NoteText,
  OpenedNote,
  SendChoice,
  VoiceNote,
} from '@genoffice/voice-note'
import type { VoiceAiApi, VoiceSubscriptionApi } from './ai-api'
import type { Microphone, PowerStatus, RecordingStatus } from '@genoffice/voice-recorder'

export const VOICE_CHANNELS = {
  load: 'voice:load',
  reload: 'voice:reload',
  goToOpenTab: 'voice:go-to-open-tab',

  meterStart: 'voice:meter-start',
  meterChoose: 'voice:meter-choose',
  meterStop: 'voice:meter-stop',
  meter: 'voice:meter',
  microphoneSettings: 'voice:microphone-settings',
  freeSpace: 'voice:free-space',

  record: 'voice:record',
  recordMore: 'voice:record-more',
  openSound: 'voice:open-sound',
  openSoundCancel: 'voice:open-sound-cancel',
  openingSound: 'voice:opening-sound',
  command: 'voice:command',
  status: 'voice:status',
  addItem: 'voice:add-item',
  editItem: 'voice:edit-item',
  removeItem: 'voice:remove-item',
  items: 'voice:items',

  keepForLater: 'voice:keep-for-later',
  discardRecording: 'voice:discard-recording',
  save: 'voice:save',
  menuCommand: 'voice:menu-command',
  saveRequest: 'voice:save-request',
  saveRequestAck: 'voice:save-request-ack',
  draft: 'voice:draft',
  draftNow: 'voice:draft-now',
  draftNowDone: 'voice:draft-now-done',
  dirtyChanged: 'voice:dirty-changed',
  fileRenamed: 'voice:file-renamed',
  deleteSound: 'voice:delete-sound',
  makeDocument: 'voice:make-document',
  makeCopy: 'voice:make-copy',

  hearGoOn: 'voice:hear-go-on',
  hearStop: 'voice:hear-stop',
  hearAgain: 'voice:hear-again',
  hearing: 'voice:hearing',
  heard: 'voice:heard',

  models: 'voice:models',
  modelsGet: 'voice:models-get',
  modelsPick: 'voice:models-pick',
  modelsCancel: 'voice:models-cancel',
  modelsProgress: 'voice:models-progress',
} as const

export const APP_CHANNELS = {
  getLanguage: 'app:get-language',
  languageChanged: 'app:language-changed',
  getTheme: 'app:get-theme',
  themeChanged: 'app:theme-changed',
  getAutoSaveDefault: 'app:get-auto-save-default',
  autoSaveDefaultChanged: 'app:auto-save-default-changed',
} as const

export type UiTheme = 'light' | 'dark' | 'system'

export interface AutoSaveDefault {
  on: boolean
  updatedAt: number
}

// ---- what a tab shows ---------------------------------------------------------

export type VoiceScreen =
  | {
      screen: 'start'
      /** The recording that just ended held no sound, and nothing was kept. */
      nothingRecorded: boolean
    }
  | RecordingScreen
  | NoteScreen
  /** The same note is open in another tab: see `goToOpenTab`. */
  | { screen: 'open-elsewhere' }
  /** `error` is a sentence in the person's language. */
  | { screen: 'failed'; error: string }

export interface LiveRecording {
  session: string
  /** ISO 8601 */
  createdAt: string
  status: RecordingStatus
  /**
   * `lost`: the recorder died and could not be started again. Nothing is
   * recorded until `retry`; `finish` keeps what there is.
   */
  trouble: 'restarting' | 'silent' | 'lost' | null
  /** The system does not agree to stay awake, so the recording may stop. */
  maySleep: boolean
  /** The length of the note this is added to. The times of `status` and `items` come after it. */
  appendFromMs: number
  items: readonly NoteItem[]
}

export interface RecordingScreen extends LiveRecording {
  screen: 'recording'
}

/** A sound of the note as an `<audio>` can play it. */
export interface PlayableSound {
  file: string
  startMs: number
  durationMs: number
  /** null: it cannot be read */
  url: string | null
}

export type HearingState = NoteHearing<SpeechErrorCode>

export interface NoteScreen {
  screen: 'note'
  filePath: string | null
  /** the name of the file, or the one a first save suggests */
  title: string
  note: VoiceNote
  /** `note` holds changes that are not saved: begin its history with `saved` false. */
  restored: boolean
  /** What the engine heard so far, to which every `heard` record is added. */
  heard: Heard | null
  /**
   * "Transcribe again", complete or not. When it is complete, take it in with
   * `withRedo` as one edit and send the draft with `tookRedo` at once: until then the
   * app keeps it as one that nobody has seen, whatever is undone or not saved.
   */
  redo: Heard | null
  hearing: HearingState
  sounds: readonly PlayableSound[]
  readOnly: boolean
  issues: OpenedNote['issues'] | null
  /**
   * A recording that was added cannot be read, and is left out here. It is still in
   * the list of unsaved recordings.
   */
  leftOut: boolean
  /** The head of a sound file was written anew; a moment of it may be missing. */
  mendedSound: boolean
  /** Sound that is in no file yet: a new recording, or one added to a note that was there before. */
  unsavedSound: 'recording' | 'append' | null
  /** A recording just ended: ask what becomes of it. */
  justRecorded: boolean
}

export type { NoteText }

// ---- requests -------------------------------------------------------------------

export type StartResult =
  /** `already`: another recording is running, and it is shown instead */
  | { ok: true; already: boolean }
  | {
      ok: false
      why: 'not-allowed' | 'no-recorder' | 'disk' | 'not-possible' | 'failed'
    }

/** Each is a sentence of its own for the person. */
export type OpenSoundFailure =
  /** the sound of old phones and of calls, which is not opened */
  | 'amr'
  /** no sound, or a kind that is not opened */
  | 'unsupported'
  /** nothing can be read from it: as a phone leaves a file whose recording was cut off */
  | 'damaged'
  /** it is a sound file without any sound in it */
  | 'empty'
  /** more than a day */
  | 'too-long'
  /** the disk has no room for it */
  | 'disk'
  /** the file is not there, or its drive does not answer */
  | 'gone'
  /** this computer cannot decode AAC */
  | 'no-decoder'
  /** a part of the app is missing: it has to be installed again */
  | 'no-tool'
  /** this tab shows a note already, or is opening a file */
  | 'not-possible'
  | 'failed'

export type OpenSoundResult =
  /**
   * The note is there, and the tab loads it (`onReload`). `damaged`: a part of the
   * file could not be read, and is silence or missing in the note.
   */
  { ok: true; damaged: boolean } | { ok: false; why: 'canceled' | OpenSoundFailure }

export type RecordingCommand =
  | { type: 'pause' }
  | { type: 'resume' }
  /** one of the status' `others` */
  | { type: 'pick'; device: string }
  | { type: 'finish' }
  | { type: 'keep-recording'; confirmFromMs: number }
  | { type: 'discard-and-finish'; confirmFromMs: number }
  /** after `trouble: 'lost'` */
  | { type: 'retry' }

export interface NewItem {
  kind: NoteItem['kind']
  text: string
  /** Left out: this very moment. */
  atMs?: number
  /** One that the page goes on editing before the answer is there. */
  id?: string
  /** among those of the same time, as `placeItem` has it */
  after?: string | null
}

export type MeterEvent =
  | { type: 'microphones'; microphones: Microphone[] }
  | { type: 'opened'; microphone: Microphone }
  /** `recording`: another tab records, and the recorder has the microphone to itself. */
  | { type: 'failed'; why: 'failed' | 'not-allowed' | 'recording' }
  | { type: 'level'; level: number }
  | { type: 'computer'; power: PowerStatus; diskLow: boolean }
  | { type: 'ended' }

export interface EditedNote extends NoteText {
  /** It has the result of "transcribe again" in it. */
  tookRedo?: boolean
}

export type SaveMode = 'save' | 'save-as'
export type VoiceMenuCommand = 'undo' | 'redo' | 'find'

export interface SaveRequest {
  mode: SaveMode
  /** The app saves by itself: nothing is asked, and it may be refused. */
  auto?: boolean
  note: EditedNote
}

export type SaveResult =
  /** `soundMissing`: older sound is gone, because its file was changed or deleted by somebody else */
  | { ok: true; filePath: string; soundMissing: boolean }
  | { ok: false; why: 'canceled' }
  /** only for `auto`: there is no file yet, sound waits for a person's save, or the file was changed elsewhere */
  | { ok: false; why: 'ask-person' }
  | { ok: false; why: 'failed'; error: string }

/** `srt` is a file of subtitles. `hwp` stands for either of the two kinds of HWP documents. */
export type DocumentKind = 'hwp' | 'docx' | 'xlsx' | 'csv' | 'md' | 'txt' | 'srt'

export interface DocumentToMake {
  kind: DocumentKind
  title: string
  /** The file itself. For `hwp` it is a Word document, which the app turns into one. */
  bytes: Uint8Array
  /**
   * An AI makes it: it gets a free name in the folder for new documents, and nothing
   * is asked. `error` is then a sentence in English for the AI.
   */
  byAi?: boolean
}

/** The document was opened in a tab of its own, or is shown in its folder. */
export type MakeResult =
  /** `soundMissing`: some of the sound of the note could not be read, and is not in the copy */
  | { ok: true; fileName: string; soundMissing: boolean }
  | { ok: false; why: 'canceled' }
  | { ok: false; why: 'failed'; error: string }

export interface ModelsState {
  /** There is an engine for this computer. */
  available: boolean
  /** the languages the engine can write down, as ISO 639-1 codes */
  languages: readonly string[]
  missing: { file: string; bytes: number }[]
}

export type ModelsResult = { ok: true } | { ok: false; code: SpeechErrorCode | 'canceled' }

// ---- the bridge -----------------------------------------------------------------

type Stop = () => void

/**
 * What the page can do. A promise that rejects means a defect or a note that is
 * no longer there; what a person can meet comes back as a result.
 */
export interface VoiceApi {
  /** What to show. Call it at the start and again on every `onReload`. */
  load(): Promise<VoiceScreen>
  onReload(handler: () => void): Stop
  goToOpenTab(): void

  /** Only while the start screen is visible. Rejected as `not-allowed` in an event. */
  startMeter(microphone: string | null): Promise<void>
  chooseMicrophone(microphone: string | null): void
  stopMeter(): void
  onMeter(handler: (event: MeterEvent) => void): Stop
  openMicrophoneSettings(): void
  /** Bytes left where recordings lie, or null when the system does not say. */
  freeSpace(): Promise<number | null>

  record(order: { microphone: string | null; language: string }): Promise<StartResult>
  /** [Continue recording]: changes that are not saved come along. */
  recordMore(order: { microphone: string | null; unsaved: EditedNote | null }): Promise<StartResult>
  /**
   * [Open an audio file]: asks for the file, and makes a new note of it. Only in a
   * tab that shows the start. An hour takes from five seconds to a minute.
   */
  openSound(order: { language: string }): Promise<OpenSoundResult>
  /** Ends it as 'canceled'; nothing is left of it. */
  cancelOpenSound(): void
  /**
   * The file was picked and is being read: from 0 to 1, or null when nobody can say
   * how much is left.
   */
  onOpeningSound(handler: (part: number | null) => void): Stop
  /** False: it was not taken, because the question is out of date or the recorder is gone. */
  command(command: RecordingCommand): Promise<boolean>
  onStatus(handler: (recording: Omit<LiveRecording, 'items'>) => void): Stop
  addItem(item: NewItem): Promise<NoteItem>
  editItem(id: string, text: string): Promise<void>
  removeItem(id: string): Promise<void>
  onItems(handler: (items: readonly NoteItem[]) => void): Stop

  /** [Later], or the question was closed. */
  keepForLater(): Promise<void>
  /** [Discard], after the person was asked twice. */
  discardRecording(): Promise<void>
  save(request: SaveRequest): Promise<SaveResult>
  /** From the menu, or because the tab is closing: save, then acknowledge. */
  onSaveRequest(handler: (mode: SaveMode) => void): Stop
  sendSaveRequestAck(ok: boolean): void
  /** Keeps changes that are not saved for after a crash. At most every two seconds or so. */
  writeDraft(note: EditedNote): Promise<void>
  /** The computer is shutting down: send the draft now if there are changes, then say so. */
  onDraftNow(handler: () => void): Stop
  sendDraftNowDone(): void
  /** Say it again after a save during which the person went on typing. */
  setDirty(dirty: boolean): void
  onFileRenamed(handler: (filePath: string) => void): Stop
  onMenuCommand(handler: (command: VoiceMenuCommand) => void): Stop
  /** [Delete the sound and keep the text], after the person was asked. */
  deleteSound(): Promise<{ ok: true } | { ok: false; error: string }>
  makeDocument(document: DocumentToMake): Promise<MakeResult>
  /** A copy of the note to give to somebody else. The note itself stays as it is. */
  makeCopy(copy: { note: EditedNote; choice: SendChoice }): Promise<MakeResult>

  goOnHearing(): Promise<void>
  stopHearing(): Promise<void>
  hearAgain(language: string): Promise<void>
  onHearing(handler: (state: HearingState) => void): Stop
  /** `run`: the result the record is a part of, which may not be the one that is shown. */
  onHeard(handler: (heard: { again: boolean; record: HeardRecord; run: string }) => void): Stop

  models(): Promise<ModelsState>
  getModels(): Promise<ModelsResult>
  /** [Pick a file…], for computers without the internet. */
  pickModel(): Promise<ModelsResult>
  cancelModels(): void
  onModelsProgress(handler: (done: number) => void): Stop

  ai: VoiceAiApi
  subscription: VoiceSubscriptionApi

  getLanguage(): Promise<Lang>
  onLanguageChanged(handler: (lang: Lang) => void): Stop
  getTheme(): Promise<UiTheme>
  onThemeChanged(handler: (theme: UiTheme) => void): Stop
  getAutoSaveDefault(): Promise<AutoSaveDefault>
  onAutoSaveDefaultChanged(handler: (value: AutoSaveDefault) => void): Stop
}
