/** The bridge of a page, with what each call gets and what the app would say. No recorder is behind it. */
import { vi } from 'vitest'
import { defaultAiSettings, type AiStreamChunk, type AiStreamRequest } from '@genoffice/ai-provider'
import { createNote, heardStart, type HeardRecord, type VoiceNote } from '@genoffice/voice-note'
import type { RecordingStatus } from '@genoffice/voice-recorder'
import type {
  HearingState,
  LiveRecording,
  MeterEvent,
  NoteScreen,
  RecordingScreen,
  SaveResult,
  VoiceApi,
  VoiceMenuCommand,
  VoiceScreen,
} from '../src/shared/ipc'

type Say = (...args: never[]) => void

/** What jsdom does not have of a browser: marks over text, and sound. */
export class FakeHighlight {
  readonly ranges: Range[]
  constructor(...ranges: Range[]) {
    this.ranges = ranges
  }
}
export const marked = new Map<string, FakeHighlight>()
export const markedText = (name: string): string[] =>
  (marked.get(name)?.ranges ?? []).map((range) => range.toString())

/** Plays without a sound: a test says how far it got. */
export class FakeAudio extends EventTarget {
  static last: FakeAudio
  src = ''
  preload = ''
  currentTime = 0
  playbackRate = 1
  defaultPlaybackRate = 1
  paused = true
  constructor() {
    super()
    FakeAudio.last = this
  }
  load() {
    if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  }
  play() {
    this.paused = false
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  removeAttribute() {
    this.src = ''
  }
}

export function fakeBrowser(): void {
  marked.clear()
  Object.assign(globalThis, {
    CSS: { escape: (text: string) => text, highlights: marked },
    Highlight: FakeHighlight,
    Audio: FakeAudio,
  })
  window.matchMedia = (() => ({ matches: false })) as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
}

/** No program and no provider is behind it. */
const SIGNED_IN = {
  'claude-code': { provider: 'claude-code', state: 'ready', meteredAccepted: false },
  codex: { provider: 'codex', state: 'ready', meteredAccepted: false },
}

export class FakePage {
  screen: VoiceScreen = { screen: 'start', nothingRecorded: false }
  private readonly handlers = new Map<string, Set<Say>>()
  /** What the stand-in for an AI says, one answer for each request, and what it was sent. */
  answers: Partial<AiStreamChunk>[][] = []
  readonly asked: AiStreamRequest[] = []

  private readonly on = (name: string) => (handler: Say) => {
    const set = this.handlers.get(name) ?? new Set()
    this.handlers.set(name, set.add(handler))
    return () => void set.delete(handler)
  }
  private say(name: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(name) ?? []) handler(...(args as never[]))
  }

  readonly api = {
    load: vi.fn(() => Promise.resolve(this.screen)),
    onReload: this.on('reload'),
    goToOpenTab: vi.fn(),
    startMeter: vi.fn(() => Promise.resolve()),
    chooseMicrophone: vi.fn(),
    stopMeter: vi.fn(),
    onMeter: this.on('meter'),
    openMicrophoneSettings: vi.fn(),
    freeSpace: vi.fn(() => Promise.resolve(182e9)),
    record: vi.fn<VoiceApi['record']>(() => Promise.resolve({ ok: true, already: false })),
    recordMore: vi.fn<VoiceApi['recordMore']>(() => Promise.resolve({ ok: true, already: false })),
    openSound: vi.fn<VoiceApi['openSound']>(() => Promise.resolve({ ok: true, damaged: false })),
    cancelOpenSound: vi.fn(),
    onOpeningSound: this.on('opening-sound'),
    command: vi.fn<VoiceApi['command']>(() => Promise.resolve(true)),
    onStatus: this.on('status'),
    addItem: vi.fn<VoiceApi['addItem']>((item) => Promise.resolve({ id: 'new', atMs: 0, ...item })),
    editItem: vi.fn(() => Promise.resolve()),
    removeItem: vi.fn(() => Promise.resolve()),
    onItems: this.on('items'),
    keepForLater: vi.fn(() => Promise.resolve()),
    discardRecording: vi.fn(() => Promise.resolve()),
    save: vi.fn<VoiceApi['save']>(() =>
      Promise.resolve<SaveResult>({
        ok: true,
        filePath: 'C:\\회의.voicenote',
        soundMissing: false,
      }),
    ),
    onSaveRequest: this.on('save-request'),
    sendSaveRequestAck: vi.fn(),
    writeDraft: vi.fn<VoiceApi['writeDraft']>(() => Promise.resolve()),
    onDraftNow: this.on('draft-now'),
    sendDraftNowDone: vi.fn(),
    setDirty: vi.fn(),
    onFileRenamed: this.on('renamed'),
    onMenuCommand: this.on('menu'),
    deleteSound: vi.fn<VoiceApi['deleteSound']>(() => Promise.resolve({ ok: true })),
    makeDocument: vi.fn<VoiceApi['makeDocument']>(() =>
      Promise.resolve({ ok: true, fileName: '회의.hwp', soundMissing: false }),
    ),
    makeCopy: vi.fn<VoiceApi['makeCopy']>(() =>
      Promise.resolve({ ok: true, fileName: '회의 2.voicenote', soundMissing: false }),
    ),
    goOnHearing: vi.fn(() => Promise.resolve()),
    stopHearing: vi.fn(() => Promise.resolve()),
    hearAgain: vi.fn(() => Promise.resolve()),
    onHearing: this.on('hearing'),
    onHeard: this.on('heard'),
    ai: {
      getSettings: () => Promise.resolve({ ...defaultAiSettings(), subscriptionNoticeSeen: true }),
      setSettings: () => Promise.resolve(),
      onSettingsChanged: this.on('ai-settings'),
      getPanelPrefs: () => Promise.resolve({}),
      setPanelPrefs: () => Promise.resolve(),
      onPanelPrefsChanged: this.on('ai-prefs'),
      onAiStream: this.on('ai-stream'),
      aiStream: (request: AiStreamRequest) => {
        // As it goes over the bridge: nothing in it may change afterwards.
        this.asked.push(JSON.parse(JSON.stringify(request)) as AiStreamRequest)
        const answer = this.answers.shift() ?? [{ type: 'delta', text: 'ok' }]
        for (const chunk of [...answer, { type: 'done' }]) {
          this.say('ai-stream', { requestId: request.requestId, ...chunk })
        }
        return Promise.resolve()
      },
      aiStreamCancel: () => Promise.resolve(),
    },
    subscription: {
      statuses: () => Promise.resolve(SIGNED_IN),
      recheck: () => Promise.resolve(SIGNED_IN),
      onChanged: this.on('subscription'),
      onUsage: this.on('usage'),
    },
    models: vi.fn<VoiceApi['models']>(() =>
      Promise.resolve({ available: true, languages: ['en', 'ko', 'ja'], missing: [] }),
    ),
    getModels: vi.fn<VoiceApi['getModels']>(() => Promise.resolve({ ok: true })),
    pickModel: vi.fn<VoiceApi['pickModel']>(() => Promise.resolve({ ok: true })),
    cancelModels: vi.fn(),
    onModelsProgress: this.on('models'),
    getLanguage: vi.fn(() => Promise.resolve('ko' as const)),
    onLanguageChanged: this.on('language'),
    getTheme: vi.fn(() => Promise.resolve('light' as const)),
    onThemeChanged: this.on('theme'),
    getAutoSaveDefault: vi.fn(() => Promise.resolve({ on: false, updatedAt: 1 })),
    onAutoSaveDefaultChanged: this.on('auto-save'),
  }

  reload = () => this.say('reload')
  opening = (part: number | null) => this.say('opening-sound', part)
  meter = (event: MeterEvent) => this.say('meter', event)
  status = (next: Omit<LiveRecording, 'items'>) => this.say('status', next)
  items = (items: LiveRecording['items']) => this.say('items', items)
  hearing = (state: HearingState) => this.say('hearing', state)
  /** The result that each of the two files is about, as the app tells it with every record. */
  private readonly runs = { heard: '', redo: '' }
  heard = (record: HeardRecord, again = false) => {
    const file = again ? 'redo' : 'heard'
    if (record.kind === 'start') this.runs[file] = record.run
    this.say('heard', { again, record, run: this.runs[file] })
  }
  models = (done: number) => this.say('models', done)
  askToSave = () => this.say('save-request', 'save')
  draftNow = () => this.say('draft-now')
  menu = (command: VoiceMenuCommand) => this.say('menu', command)
}

export const statusOf = (change: Partial<RecordingStatus> = {}): RecordingStatus => ({
  state: 'recording',
  saving: false,
  durationMs: 65_000,
  level: 0.2,
  noSound: false,
  microphone: { id: 'a', name: '노트북 내장 마이크' },
  openGap: null,
  confirmFromMs: null,
  notices: [],
  power: { awake: true, battery: false, screenKeptOn: false },
  ...change,
})

export const recordingOf = (change: Partial<RecordingScreen> = {}): RecordingScreen => ({
  screen: 'recording',
  session: 's',
  createdAt: '2026-12-20T05:30:00.000Z',
  status: statusOf(),
  trouble: null,
  maySleep: false,
  appendFromMs: 0,
  items: [],
  ...change,
})

export const noteOf = (seconds = 10): VoiceNote =>
  createNote({
    segments: [{ file: 'audio/0001.opus', durationMs: seconds * 1_000, source: 'recorded' }],
    createdAt: '2026-12-20T05:30:00.000Z',
    language: 'ko',
  })

export const noteScreenOf = (change: Partial<NoteScreen> = {}): NoteScreen => ({
  screen: 'note',
  filePath: null,
  title: '녹음 2026-12-20 14.30',
  note: noteOf(),
  restored: false,
  heard: null,
  redo: null,
  hearing: { kind: 'idle' },
  sounds: [],
  readOnly: false,
  issues: null,
  leftOut: false,
  mendedSound: false,
  unsavedSound: 'recording',
  justRecorded: true,
  ...change,
})

const MODELS = {
  transcribe: { file: 't.gguf', sha256: 'a' },
  diarize: { file: 'd.gguf', sha256: 'b' },
}
export const heardBegins = (): HeardRecord => heardStart(0, MODELS)
/** One voice after the other, each for so many seconds. */
export const voicesOf = (...turns: [voice: number, from: number, to: number][]): HeardRecord => ({
  kind: 'voices',
  stretches: turns.map(([voice, from, to]) => ({ voice, startMs: from * 1e3, endMs: to * 1e3 })),
})
export const pieceOf = (from: number, to: number, text: string): HeardRecord => {
  const times = { startMs: from * 1e3, endMs: to * 1e3 }
  return { kind: 'piece', ...times, text, words: [{ text, ...times }] }
}
