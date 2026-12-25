const CHUNK_SIZE = 0x6000 * 3

/** Encodes raw bytes to standard base64 in chunks without blowing the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return ''
  const parts: string[] = []
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE)
    let binary = ''
    for (let j = 0; j < slice.length; j += 0x2000) {
      binary += String.fromCharCode(...slice.subarray(j, j + 0x2000))
    }
    parts.push(btoa(binary))
  }
  return parts.join('')
}

/** Decodes standard base64 to raw bytes. */
export function base64ToBytes(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0)
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}
