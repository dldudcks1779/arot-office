/**
 * The two models that hear. They are not in the installer: the app fetches them
 * once, when the person first has something written down and agrees. Each is
 * pinned by the commit it is in and by its hash; what does not hash to it is
 * never used.
 */

export interface SpeechModel {
  file: string
  url: string
  /** Asked when `url` does not answer: a copy of the same file on GitHub. Empty: there is none. */
  mirror: string
  bytes: number
  sha256: string
}

/** Cohere Transcribe 2 Nano (Apache-2.0): what is said. */
export const TRANSCRIBE_MODEL: SpeechModel = {
  file: 'cohere-transcribe-2.0-nano-Q5_K_M.gguf',
  url: 'https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q5_K_M.gguf',
  mirror:
    'https://github.com/pblsketch/ieumoffice-models/releases/download/voice-models-1/cohere-transcribe-2.0-nano-Q5_K_M.gguf',
  bytes: 385788960,
  sha256: 'b4777c482d026ef4f9b9df26692e41abf0a214cf4324ebbee86756e97c16286f',
}

/** Nemotron 3 Diarization (OpenMDW-1.1): who speaks when. */
export const DIARIZE_MODEL: SpeechModel = {
  file: 'Nemotron-3-Diarization-Q8_0.gguf',
  url: 'https://huggingface.co/handy-computer/Nemotron-3-Diarization-gguf/resolve/dfb4385f5adcd8a108821404b787dbf3835b4590/Nemotron-3-Diarization-Q8_0.gguf',
  mirror:
    'https://github.com/pblsketch/ieumoffice-models/releases/download/voice-models-1/Nemotron-3-Diarization-Q8_0.gguf',
  bytes: 108664384,
  sha256: '8bb6dbb3de10c94f2b413e83e0219f6a7c4a86e3a9be3074e2b46e17b9770028',
}

export const SPEECH_MODELS: readonly SpeechModel[] = [TRANSCRIBE_MODEL, DIARIZE_MODEL]

/** The languages the transcription model knows, as the engine reports them. */
export const SPEECH_LANGUAGES = [
  'en',
  'fr',
  'de',
  'it',
  'es',
  'pt',
  'el',
  'nl',
  'pl',
  'zh',
  'ja',
  'ko',
  'vi',
  'ar',
] as const

/**
 * The model's code for a language of the app or a note ('zh-TW' is 'zh'), or
 * null when the model does not know it and for 'auto'.
 */
export function speechLanguage(code: string): string | null {
  const base = code.toLowerCase().split(/[-_]/)[0]
  return SPEECH_LANGUAGES.find((known) => known === base) ?? null
}
