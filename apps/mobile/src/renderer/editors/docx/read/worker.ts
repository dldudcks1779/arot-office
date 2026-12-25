import { DocxReadError, parseDocxForRead } from './parse'

self.onmessage = async ({ data }: MessageEvent<Uint8Array>) => {
  try {
    self.postMessage({ parsed: await parseDocxForRead(data) })
  } catch (error) {
    self.postMessage({ error: error instanceof DocxReadError ? error.key : 'docxReadDamaged' })
  }
}
